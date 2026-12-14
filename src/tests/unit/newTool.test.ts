// SPDX-License-Identifier: GPL-3.0-or-later
// The script that starts a new tool's page: it writes the page for a tool
// the installed core has, and never writes over a page that is there. It
// runs in a temporary folder with a stand-in for the installed core.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const root = path.resolve(__dirname, '..', '..', '..');
const script = path.join(root, 'scripts', 'new-tool.mjs');

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A folder whose installed core has the tool `files/tidy-up`. */
const app = () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'new-tool-')));
  dirs.push(dir);
  const tool = path.join(dir, 'node_modules', 'offlane-core', 'tools');
  mkdirSync(path.join(tool, 'files', 'tidy-up'), { recursive: true });
  writeFileSync(
    path.join(tool, 'files', 'tidy-up', 'manifest.ts'),
    "export const manifest = { name: 'Tidy Up' };\n",
  );
  writeFileSync(
    path.join(tool, 'files', 'tidy-up', 'options.ts'),
    'export const options = [];\n',
  );
  return dir;
};

const newTool = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });

const PAGE = path.join('src', 'tools', 'files', 'tidy-up', 'page.tsx');

describe('npm run new-tool', () => {
  test("writes the page of a tool the core has, with the tool's name", () => {
    const dir = app();
    const run = newTool(dir, 'files', 'tidy-up');
    assert.equal(run.status, 0, run.stderr);
    const page = readFileSync(path.join(dir, PAGE), 'utf8');
    assert.match(page, /from 'offlane-core\/tools\/files\/tidy-up\/options'/);
    assert.match(page, /action: 'Tidy Up'/);
  });

  test('leaves a page that is there as it is, and says so', () => {
    const dir = app();
    mkdirSync(path.dirname(path.join(dir, PAGE)), { recursive: true });
    writeFileSync(path.join(dir, PAGE), 'Written by hand.\n');
    const run = newTool(dir, 'files', 'tidy-up');
    assert.equal(run.status, 1);
    assert.match(run.stderr, /page\.tsx already exists\./);
    assert.equal(
      readFileSync(path.join(dir, PAGE), 'utf8'),
      'Written by hand.\n',
    );
  });

  test('refuses a tool the core does not have', () => {
    const run = newTool(app(), 'files', 'nothing');
    assert.equal(run.status, 1);
    assert.match(run.stderr, /has no tool files\/nothing/);
  });
});
