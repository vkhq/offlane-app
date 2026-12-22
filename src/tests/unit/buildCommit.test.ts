// SPDX-License-Identifier: GPL-3.0-or-later
// The commit an Offlane was built from: written into the app by a build
// that knows it, read from there by main, and said after the version in
// Settings › About. A build that knows none writes nothing, and an app
// without the file, as a development run, says its version alone.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { buildCommitOf, writeBuildCommit } from '../../build/buildCommit';
import { readBuildCommit } from '../../main/buildCommit';
import { APP_IPC, channelOf } from '../../main/ipc/pages';
import {
  BUILD_FILE,
  buildFileText,
  shortCommitIn,
  shortCommitOf,
  versionWords,
} from '../../shared/buildCommit';

const COMMIT = '83491142c0ffee00000000000000000000abcdef';
const source = (file: string) =>
  readFileSync(path.join(import.meta.dirname, '../../..', file), 'utf8');

// The temporary folder is reached through a link on macOS.
const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'build-commit-')));
after(() => rmSync(folder, { recursive: true, force: true }));

describe('the commit a build knows', () => {
  test('is GitHub’s, whole', () => {
    assert.equal(buildCommitOf({ GITHUB_SHA: COMMIT }), COMMIT);
    assert.equal(
      buildCommitOf({ GITHUB_SHA: ` ${COMMIT.toUpperCase()}\n` }),
      COMMIT,
    );
  });

  test('is none where the environment names none, or no commit', () => {
    assert.equal(buildCommitOf({}), null);
    assert.equal(buildCommitOf({ GITHUB_SHA: '' }), null);
    assert.equal(buildCommitOf({ GITHUB_SHA: '8349114' }), null);
    assert.equal(buildCommitOf({ GITHUB_SHA: `${COMMIT}0` }), null);
    assert.equal(buildCommitOf({ GITHUB_SHA: 'main' }), null);
    assert.equal(buildCommitOf({ GITHUB_SHA: `${COMMIT.slice(1)}"` }), null);
  });
});

describe('writing it into the app', () => {
  test('writes the file main reads, in Resources', async () => {
    const file = await writeBuildCommit({ GITHUB_SHA: COMMIT }, folder);
    assert.equal(file, path.join(folder, BUILD_FILE));
    assert.equal(
      readFileSync(path.join(folder, BUILD_FILE), 'utf8'),
      `{"v":1,"commit":"${COMMIT}"}\n`,
    );
    assert.equal(
      readBuildCommit({ isPackaged: true, resourcesPath: folder }),
      '83491142',
    );
  });

  test('a build that knows none writes nothing, and leaves none behind', async () => {
    await writeBuildCommit({ GITHUB_SHA: COMMIT }, folder);
    assert.equal(await writeBuildCommit({}, folder), null);
    assert.equal(
      readBuildCommit({ isPackaged: true, resourcesPath: folder }),
      '',
    );
    assert.throws(() => readFileSync(path.join(folder, BUILD_FILE)));
  });

  test('packaging writes it before the app is signed, from the environment', () => {
    const forge = source('forge.config.mts');
    const hook = forge.slice(forge.indexOf('packageAfterPrune: async'));
    assert.match(
      hook,
      /await writeBuildCommit\(process\.env, path\.resolve\(buildPath, '\.\.'\)\);/,
    );
  });
});

describe('reading it in the app', () => {
  const reads = (text: string) =>
    readBuildCommit({
      isPackaged: true,
      resourcesPath: '/Applications/Offlane.app/Contents/Resources',
      read: (file) => {
        assert.equal(
          file,
          '/Applications/Offlane.app/Contents/Resources/build.json',
        );
        return text;
      },
    });

  test('gives the commit shortened', () => {
    assert.equal(reads(buildFileText(COMMIT)), '83491142');
  });

  test('a development run has none, and reads no file', () => {
    assert.equal(
      readBuildCommit({
        isPackaged: false,
        resourcesPath: folder,
        read: () => assert.fail('read'),
      }),
      '',
    );
  });

  test('an app whose build wrote none has none', () => {
    assert.equal(
      readBuildCommit({
        isPackaged: true,
        resourcesPath: folder,
        read: () => {
          throw new Error('ENOENT');
        },
      }),
      '',
    );
  });

  test('anything that isn’t what the build writes is no commit', () => {
    for (const text of [
      '',
      'not json',
      'null',
      '"83491142"',
      '[]',
      `{"commit":"${COMMIT}"}`,
      `{"v":2,"commit":"${COMMIT}"}`,
      '{"v":1,"commit":"<b>83491142</b>"}',
      '{"v":1,"commit":"8349114"}',
      `{"v":1,"commit":"${COMMIT.toUpperCase()}"}`,
      '{"v":1,"commit":83491142}',
    ]) {
      assert.equal(shortCommitIn(text), '', text);
      assert.equal(reads(text), '', text);
    }
    assert.equal(reads(buildFileText(COMMIT) + ' '.repeat(2000)), '');
  });

  test('never asks a server', () => {
    for (const file of [
      'src/main/buildCommit.ts',
      'src/shared/buildCommit.ts',
      'src/build/buildCommit.ts',
    ]) {
      assert.doesNotMatch(source(file), /fetch\(|https?:|node:https?|net\b/);
    }
  });
});

describe('what the page is given', () => {
  test('is asked of main on a channel of the main window’s own', () => {
    assert.deepEqual(channelOf(APP_IPC.commit), { page: 'main', method: null });
    const main = source('src/main/index.ts');
    const handler = main.slice(main.indexOf('pageIpc.handle(APP_IPC.commit'));
    assert.match(handler.slice(0, handler.indexOf('\n});')), /ok: true/);
    // The preload takes main's answer out of its envelope, and hands on
    // a short commit or nothing.
    const preload = source('src/preload/index.ts');
    const asks = preload.slice(preload.indexOf('commit: async ()'));
    const body = asks.slice(0, asks.indexOf('\n  },'));
    assert.ok(body.includes(`'${APP_IPC.commit}'`));
    assert.match(body, /answer\.ok \? shortCommitOf\(answer\.value\) : ''/);
  });

  test('is a short commit or nothing', () => {
    assert.equal(shortCommitOf('83491142'), '83491142');
    for (const value of ['', '8349114', '834911420', 'zzzzzzzz', 8, null]) {
      assert.equal(shortCommitOf(value), '');
    }
    assert.equal(shortCommitOf('<i>3491142'), '');
  });
});

describe('the version as About says it', () => {
  test('has the commit after it, where there is one', () => {
    assert.equal(versionWords('1.14.0', '83491142'), '1.14.0 (83491142)');
  });

  test('is the version alone in a development run', () => {
    assert.equal(versionWords('1.14.0', ''), '1.14.0');
  });

  test('is empty until the version is known', () => {
    assert.equal(versionWords('', '83491142'), '');
    assert.equal(versionWords('', ''), '');
  });

  test('About shows it, selectable', () => {
    const modal = source('src/renderer/components/SettingsModal.tsx');
    const about = modal.slice(modal.indexOf('function AboutOfflane()'));
    const row = about.slice(
      about.indexOf('<Row label="Version">'),
      about.indexOf('label="Build"'),
    );
    assert.match(row, /\{versionWords\(version, commit\)\}/);
    assert.match(row, /className="[^"]*\bselect-text\b[^"]*"/);
    assert.match(about, /const commit = useBuildCommit\(\);/);
  });
});
