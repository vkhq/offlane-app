// SPDX-License-Identifier: GPL-3.0-or-later
// The lint check that keeps the pointing-hand cursor to what opens a web
// page: the lines it lets through, the lines it stops, and how it fails as
// a program, and the base rule each window's page stylesheet needs for
// in-app links. Its files are written to a temporary folder. The pointer's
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
  hasLinkArrow,
  missingLinkArrows,
  PAGES,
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

/** The rule as the formatter lays it out, with what may be around it. */
const RULE = [
  "  a:any-link:not([href^='http:']):not([href^='https:']):not([href^='mailto:']) {",
  '    cursor: default;',
  '  }',
].join('\n');

const IN_BASE = `@import 'tailwindcss';\n\n@layer base {\n${RULE}\n}\n`;

describe('hasLinkArrow', () => {
  test('finds the rule in the base layer, however it is laid out', () => {
    assert.equal(hasLinkArrow(IN_BASE), true);
    assert.equal(
      hasLinkArrow(
        [
          '@layer base {',
          '  body { @apply bg-canvas; }',
          '  /* In-app links. */',
          '  a:any-link:not([href^="http:"]):not([href^="https:"]):not(',
          '      [href^="mailto:"]',
          '    ) {',
          '    color: inherit;',
          '    cursor: default',
          '  }',
          '}',
        ].join('\n'),
      ),
      true,
    );
  });

  test('stops a stylesheet without the rule', () => {
    assert.equal(
      hasLinkArrow("@import 'tailwindcss';\nbody { cursor: default; }\n"),
      false,
    );
  });

  test('stops the rule outside the base layer', () => {
    assert.equal(hasLinkArrow(RULE), false);
    assert.equal(hasLinkArrow(`@layer components {\n${RULE}\n}\n`), false);
    assert.equal(
      hasLinkArrow(`@layer base {\n@media print {\n${RULE}\n}\n}\n`),
      false,
    );
  });

  test('stops a rule that is commented out', () => {
    assert.equal(hasLinkArrow(`@layer base {\n/*\n${RULE}\n*/\n}\n`), false);
  });

  test('stops a rule that leaves out a kind of web link', () => {
    assert.equal(
      hasLinkArrow(IN_BASE.replace(":not([href^='mailto:'])", '')),
      false,
    );
  });

  test('stops a rule whose last cursor is something else', () => {
    assert.equal(
      hasLinkArrow(
        IN_BASE.replace(
          'cursor: default;',
          'cursor: default;\n    cursor: auto;',
        ),
      ),
      false,
    );
  });

  test("doesn't take a declaration before a nested rule as its selector", () => {
    assert.equal(
      hasLinkArrow(`@layer base {\n  color: red;\n${RULE}\n}\n`),
      true,
    );
  });
});

describe('missingLinkArrows', () => {
  /** An app folder with each listed page and its stylesheet. */
  function app(name: string, stylesheet = IN_BASE) {
    const root = path.join(folder, name);
    for (const each of PAGES) {
      mkdirSync(path.dirname(path.join(root, each.page)), { recursive: true });
      writeFileSync(path.join(root, each.page), '<!doctype html>\n');
      writeFileSync(path.join(root, each.stylesheet), stylesheet);
    }
    return root;
  }

  test('lists every window of the app', () => {
    assert.deepEqual(
      PAGES.map(({ page }) => page),
      [
        'src/renderer/index.html',
        'src/renderer/launcher/index.html',
        'src/renderer/pad/index.html',
      ],
    );
  });

  test('is empty when every stylesheet has the rule', () => {
    assert.deepEqual(missingLinkArrows(app('links-fine')), []);
  });

  test('names a stylesheet without the rule, and one that is missing', () => {
    const root = app('links-missing');
    writeFileSync(path.join(root, PAGES[1].stylesheet), 'body {}\n');
    rmSync(path.join(root, PAGES[2].stylesheet));
    assert.deepEqual(missingLinkArrows(root), [
      `${PAGES[1].stylesheet}: lacks the rule for in-app links`,
      `${PAGES[2].stylesheet}: not found`,
    ]);
  });

  test("names a window's page the check doesn't list", () => {
    const root = app('links-unlisted');
    mkdirSync(path.join(root, 'src', 'renderer', 'notes'));
    writeFileSync(
      path.join(root, 'src', 'renderer', 'notes', 'index.html'),
      '<!doctype html>\n',
    );
    assert.deepEqual(missingLinkArrows(root), [
      `${path.join('src', 'renderer', 'notes', 'index.html')}: not listed in the check`,
    ]);
  });

  test('fails the program run from an app whose stylesheet lacks the rule', () => {
    const root = app('links-program');
    writeFileSync(path.join(root, PAGES[2].stylesheet), 'body {}\n');
    const run = spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /pad\.css: lacks the rule for in-app links/);
  });

  test('passes the program run from an app whose stylesheets have the rule', () => {
    const run = spawnSync(process.execPath, [script], {
      cwd: app('links-program-fine'),
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
  });
});
