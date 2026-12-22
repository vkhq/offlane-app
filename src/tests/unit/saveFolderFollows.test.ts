// SPDX-License-Identifier: GPL-3.0-or-later
// Preferences' Download Folder line follows the save folder: main tells
// the main window's page the folder, as words, each time the app changes
// it, from Preferences' dialog or from the Offlane Folder pane, and the
// line is set from those words as they come.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { chooseDownloadDir, setDownloadDir } from '../../main/downloadDir';
import { APP_IPC, PAGE_EVENTS, channelOf } from '../../main/ipc/pages';
import {
  chooseSaveFolder,
  withSaveFolder,
} from '../../renderer/settings/saveFolder';

const HOME = '/Users/someone';
const source = (file: string) =>
  readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8');

/** A core that keeps the folder it is given, or refuses it. */
function core(refuse = false) {
  const calls: { method: string; params?: unknown }[] = [];
  const told: string[] = [];
  return {
    calls,
    told,
    deps: {
      call: async (method: string, params?: unknown) => {
        calls.push({ method, params });
        if (method === 'settings.get') {
          return { downloadDir: path.join(HOME, 'Downloads') };
        }
        if (refuse) throw new Error('That folder can’t be used.');
        return { ...(params as object), maxConcurrent: 3 };
      },
      home: HOME,
      changed: (words: string) => void told.push(words),
    },
  };
}

describe('changing the save folder', () => {
  test('tells the page the new folder as words, once the core has taken it', async () => {
    const { deps, calls, told } = core();
    const dir = path.join(HOME, 'Results');
    assert.equal(await setDownloadDir(deps, dir), '~/Results');
    assert.deepEqual(calls, [
      { method: 'settings.update', params: { downloadDir: dir } },
    ]);
    assert.deepEqual(told, ['~/Results']);
  });

  test('tells a folder outside the home folder by its name, never where it is', async () => {
    const { deps, told } = core();
    await setDownloadDir(deps, '/Volumes/Backup/Results');
    assert.deepEqual(told, ['Results']);
  });

  test('tells the folder the core says it kept', async () => {
    const told: string[] = [];
    const words = await setDownloadDir(
      {
        call: async () => ({ downloadDir: path.join(HOME, 'Kept') }),
        home: HOME,
        changed: (said) => void told.push(said),
      },
      path.join(HOME, 'Asked'),
    );
    assert.equal(words, '~/Kept');
    assert.deepEqual(told, ['~/Kept']);
  });

  test('tells nothing of a folder the core refused', async () => {
    const { deps, told } = core(true);
    await assert.rejects(setDownloadDir(deps, path.join(HOME, 'Results')));
    assert.deepEqual(told, []);
  });

  test('the folder dialog tells the page what was chosen, and nothing when closed', async () => {
    const chosen = core();
    const answer = await chooseDownloadDir({
      ...chosen.deps,
      choose: async () => path.join(HOME, 'Results'),
    });
    assert.equal(answer, '~/Results');
    assert.deepEqual(chosen.told, ['~/Results']);

    const closed = core();
    assert.equal(
      await chooseDownloadDir({ ...closed.deps, choose: async () => null }),
      null,
    );
    assert.deepEqual(closed.told, []);
    assert.deepEqual(
      closed.calls.map(({ method }) => method),
      ['settings.get'],
    );
  });

  test('every change the app makes goes the one way that tells the page', () => {
    // The Offlane Folder pane changes the save folder too: through the
    // same function, never by a call of its own that would tell nobody.
    const folder = source('main/offlaneFolder.ts');
    assert.doesNotMatch(folder, /'settings\.update'/);
    assert.equal(folder.match(/await setDownloadDir\(/g)?.length, 2);
    assert.equal(folder.match(/changed: deps\.saveFolderChanged,/g)?.length, 2);
    const ipc = source('main/ipc.ts');
    const handler = ipc.slice(ipc.indexOf('handleFrom(IPC.chooseDownloadDir'));
    assert.match(
      handler.slice(0, handler.indexOf('\n  );')),
      /changed: deps\.saveFolderChanged,/,
    );
    // Both are given the one teller, which sends the main window the words.
    const main = source('main/index.ts');
    assert.equal(main.match(/^ {2}saveFolderChanged,$/gm)?.length, 2);
    assert.match(
      main,
      /mainWindow\.webContents\.send\(APP_IPC\.saveFolderChanged, words\)/,
    );
  });
});

describe('the channel the page is told on', () => {
  test('is main’s to send, to the main window’s page only', () => {
    assert.equal(PAGE_EVENTS[APP_IPC.saveFolderChanged], 'main');
    assert.equal(channelOf(APP_IPC.saveFolderChanged), undefined);
  });

  test('is the one the preload listens on, handing on words only', () => {
    const preload = source('preload/index.ts');
    const listens = preload.slice(preload.indexOf('onSaveFolder:'));
    const body = listens.slice(0, listens.indexOf('\n  },'));
    assert.match(body, /if \(typeof words === 'string'\) cb\(words\);/);
    assert.equal(
      body.match(new RegExp(`'${APP_IPC.saveFolderChanged}'`, 'g'))?.length,
      2,
    );
  });
});

describe('Preferences’ Download Folder line', () => {
  const settings = { downloadDir: '~/Downloads', maxConcurrent: 3 };

  test('is set from the words told, the rest of the settings kept', () => {
    assert.deepEqual(withSaveFolder(settings, '~/Results'), {
      downloadDir: '~/Results',
      maxConcurrent: 3,
    });
    assert.equal(settings.downloadDir, '~/Downloads');
  });

  test('stays as it is for the folder already shown, or before the settings came', () => {
    assert.equal(withSaveFolder(settings, '~/Downloads'), settings);
    assert.equal(withSaveFolder(null, '~/Results'), null);
  });

  test('changes as soon as the dialog answers, with nothing asked again', async () => {
    let shown = settings;
    const asked: string[] = [];
    await chooseSaveFolder(
      async () => {
        asked.push('choose');
        return '~/Results';
      },
      (words) => {
        shown = withSaveFolder(shown, words) ?? shown;
      },
    );
    assert.equal(shown.downloadDir, '~/Results');
    assert.deepEqual(asked, ['choose']);
  });

  test('stays when the dialog was closed', async () => {
    const shown: string[] = [];
    await chooseSaveFolder(
      async () => null,
      (words) => void shown.push(words),
    );
    assert.deepEqual(shown, []);
  });

  test('Preferences follows the folder while it is open, and shows the dialog’s answer', () => {
    const modal = source('renderer/components/SettingsModal.tsx');
    const preferences = modal.slice(
      modal.indexOf('function Preferences()'),
      modal.indexOf('<Section title={DOWNLOADS.name}'),
    );
    assert.match(
      preferences,
      /useEffect\(\(\) => window\.app\.onSaveFolder\(showSaveFolder\), \[\]\);/,
    );
    assert.match(
      preferences,
      /chooseSaveFolder\(\s*window\.downloader\.chooseDownloadDir,\s*showSaveFolder,\s*\)/,
    );
    // The line is never left waiting on the settings being asked for again.
    const choose = preferences.slice(preferences.indexOf('const chooseFolder'));
    assert.doesNotMatch(choose, /getSettings/);
  });
});
