// SPDX-License-Identifier: GPL-3.0-or-later
// The commit hook, when it can't fetch gitleaks: it stops the commit with
// its one message and removes only what it made itself. Nothing here goes to
// the network: the hook is given no hash tool, so it stops before fetching.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const HOOK = path.resolve(import.meta.dirname, '../../../.githooks/pre-commit');
const MESSAGE = "Secrets check couldn't run: don't skip it; report it.\n";

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'pre-commit-')));
after(() => rmSync(root, { recursive: true, force: true }));

/** A folder holding only the programs the hook needs before it fetches. */
function binWithoutHashTool(): string {
  const bin = path.join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const name of ['uname', 'rm', 'rmdir', 'cut', 'mkdir', 'mktemp']) {
    const found = ['/bin', '/usr/bin']
      .map((dir) => path.join(dir, name))
      .find((file) => existsSync(file));
    if (found && !existsSync(path.join(bin, name))) {
      symlinkSync(found, path.join(bin, name));
    }
  }
  return bin;
}

describe('the commit hook without a hash tool', () => {
  test('stops the commit and leaves files named like its own alone', () => {
    const home = path.join(root, 'home');
    mkdirSync(home);
    const file = path.join(root, 'keep.txt');
    const folder = path.join(root, 'keep');
    writeFileSync(file, 'kept');
    mkdirSync(folder);
    writeFileSync(path.join(folder, 'inside.txt'), 'kept');

    const run = spawnSync('/bin/sh', [HOOK], {
      encoding: 'utf8',
      env: {
        HOME: home,
        PATH: binWithoutHashTool(),
        tmp: file,
        unpack: folder,
        dir: folder,
      },
    });

    assert.equal(run.status, 1);
    assert.equal(run.stderr, MESSAGE);
    assert.ok(existsSync(file));
    assert.ok(existsSync(path.join(folder, 'inside.txt')));
    assert.ok(!existsSync(path.join(home, '.cache')));
  });
});
