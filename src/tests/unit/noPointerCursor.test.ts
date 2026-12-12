// SPDX-License-Identifier: GPL-3.0-or-later
// The lint check that keeps the pointing-hand cursor to what opens a web
// page: the lines it lets through, the lines it stops, and how it fails as
// a program. Its files are written to a temporary folder. The pointer's
// class is put together from parts here, so this file doesn't fail the
// check it tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  findPointers,
  pointerLines,
} from '../../../scripts/ci/no-pointer-cursor.mjs';

const root = path.resolve(__dirname, '..', '..', '..');
const script = path.join(root, 'scripts', 'ci', 'no-pointer-cursor.mjs');

const POINTER = ['cursor', 'pointer'].join('-');
const STYLE = ['cursor', 'pointer'].join(': ');

const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'pointer-')));
after(() => rmSync(folder, { recursive: true, force: true }));

describe('pointerLines', () => {
  test('lets through a file without the pointer', () => {
    assert.deepEqual(
      pointerLines(
        '<button className="cursor-default rounded-md">Run</button>\n',
      ),
      [],
    );
  });

  test('stops the class, with or without a variant, on the lines it is on', () => {
    const text = [
      `<button className="h-7 ${POINTER} rounded-md">Run</button>`,
      'const plain = "rounded-md";',
      `const picked = "enabled:${POINTER} rounded-md";`,
    ].join('\n');
    assert.deepEqual(pointerLines(text), [1, 3]);
  });

  test('stops the style in CSS, in an arbitrary class and in a style object', () => {
    const text = [
      `.row { ${STYLE}; }`,
      `<div className="[${['cursor', 'pointer'].join(':')}]" />`,
      `<div style={{ cursor: '${'poin' + 'ter'}' }} />`,
    ].join('\n');
    assert.deepEqual(pointerLines(text), [1, 2, 3]);
  });

  test('lets the pointer through when a comment says it opens a web page', () => {
    const text = [
      'const a = (',
      '  // The licence opens a web page, so it shows the pointing hand.',
      `  <button className="${POINTER}" />`,
      ');',
      `const b = "${POINTER}"; // Opens a web page.`,
      '/* This link',
      ' * opens a web page in the browser. */',
      `const c = "${POINTER}";`,
    ].join('\n');
    assert.deepEqual(pointerLines(text), []);
  });

  test('stops the pointer when the comment is about something else', () => {
    const text = [
      '// Runs the tool.',
      `const a = "${POINTER}";`,
      '// This button opens a web page.',
      'const between = "rounded-md";',
      `const b = "${POINTER}";`,
    ].join('\n');
    assert.deepEqual(pointerLines(text), [2, 5]);
  });
});

describe('the check as a program', () => {
  const passes = path.join(folder, 'passes');
  const fails = path.join(folder, 'fails');
  mkdirSync(path.join(passes, 'nested'), { recursive: true });
  mkdirSync(path.join(fails, 'nested'), { recursive: true });
  writeFileSync(
    path.join(passes, 'nested', 'Card.tsx'),
    [
      '<button className="rounded-md">Run</button>;',
      '// The website opens a web page in the browser.',
      `<a className="${POINTER}" href="https://example.com" />;`,
    ].join('\n'),
  );
  writeFileSync(
    path.join(fails, 'Fine.tsx'),
    '<div className="rounded-md" />;\n',
  );
  writeFileSync(
    path.join(fails, 'nested', 'Card.tsx'),
    `\n<button className="${POINTER} rounded-md">Run</button>;\n`,
  );
  writeFileSync(
    path.join(fails, 'nested', 'row.css'),
    `.row {\n  ${STYLE};\n}\n`,
  );
  // A file it doesn't read: not a source file.
  writeFileSync(path.join(fails, 'notes.txt'), `${POINTER}\n`);

  test('finds each line, by file and line number', () => {
    assert.deepEqual(findPointers([passes]), []);
    assert.deepEqual(findPointers([fails]), [
      `${path.join(fails, 'nested', 'Card.tsx')}:2`,
      `${path.join(fails, 'nested', 'row.css')}:2`,
    ]);
  });

  test('exits 0 on a folder it passes', () => {
    const run = spawnSync(process.execPath, [script, passes], {
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, '');
  });

  test('exits 1 on a folder it fails, naming each place', () => {
    const run = spawnSync(process.execPath, [script, fails], {
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Card\.tsx:2/);
    assert.match(run.stderr, /row\.css:2/);
    assert.doesNotMatch(run.stderr, /notes\.txt/);
  });

  test('passes on the app as it is', () => {
    const run = spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
  });
});
