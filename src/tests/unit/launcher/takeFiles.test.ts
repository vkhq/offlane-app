// SPDX-License-Identifier: GPL-3.0-or-later
// Files opened with Offlane: held in the app's own panel as before; while
// the app has stood down for the native launcher, handed to the core to
// show there; and the main window opened whenever no launcher took them,
// the core said none showed, or it couldn't be asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  handOpenedFiles,
  type TakeDeps,
  takeFiles,
} from '../../../main/launcher/screen/takeFiles';

const FILES = ['/Users/someone/a.pdf', '/Users/someone/b.mov'];

/** A link that keeps what it is asked, and answers a show as told. */
function fakeLink(shown: () => Promise<boolean>) {
  const asked: unknown[][] = [];
  const link: TakeDeps['link'] = {
    holdFiles: async (paths, via) => {
      asked.push(['holdFiles', paths, via]);
      return null;
    },
    showHolding: (paths) => {
      asked.push(['showHolding', paths]);
      return shown();
    },
    say: (note) => void asked.push(['say', note]),
  };
  return { link, asked };
}

/** The app's own panel, which keeps whether it was shown. */
function fakePanel(visible = false) {
  const panel = {
    shows: 0,
    isVisible: () => visible,
    show: () => {
      panel.shows += 1;
    },
  };
  return panel;
}

/** Hands the files over as the app does, and says whether the window
 *  opened. */
async function opened(take: (files: string[]) => Promise<boolean>) {
  let windows = 0;
  await handOpenedFiles(FILES, take, () => {
    windows += 1;
  });
  return windows;
}

describe('files opened while the native launcher is in use', () => {
  test('shown there: held, and no window', async () => {
    const { link, asked } = fakeLink(async () => true);
    const windows = await opened((files) =>
      takeFiles(files, { panel: null, standing: true, link }),
    );
    assert.equal(windows, 0);
    assert.deepEqual(asked, [['showHolding', FILES]]);
  });

  test('not shown (the native launcher isn’t running): the window opens', async () => {
    const { link, asked } = fakeLink(async () => false);
    const windows = await opened((files) =>
      takeFiles(files, { panel: null, standing: true, link }),
    );
    assert.equal(windows, 1);
    assert.deepEqual(asked, [['showHolding', FILES]]);
  });

  test('the core couldn’t be asked: the window opens', async () => {
    const { link } = fakeLink(async () => {
      throw new Error('Not connected');
    });
    const windows = await opened((files) =>
      takeFiles(files, { panel: null, standing: true, link }),
    );
    assert.equal(windows, 1);
  });

  test('the window waits for the core’s answer', async () => {
    let answer: (shown: boolean) => void = () => {};
    const { link } = fakeLink(
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    let windows = 0;
    const handed = handOpenedFiles(
      FILES,
      (files) => takeFiles(files, { panel: null, standing: true, link }),
      () => {
        windows += 1;
      },
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(windows, 0);
    answer(false);
    await handed;
    assert.equal(windows, 1);
  });
});

describe('files opened with the app’s own launcher, or none', () => {
  test('the panel shows and holds them, as before', async () => {
    const { link, asked } = fakeLink(async () => true);
    const panel = fakePanel();
    const windows = await opened((files) =>
      takeFiles(files, { panel, standing: false, link }),
    );
    assert.equal(windows, 0);
    assert.equal(panel.shows, 1);
    assert.deepEqual(asked, [['holdFiles', FILES, 'dock']]);
  });

  test('a panel showing already isn’t shown again', async () => {
    const { link } = fakeLink(async () => true);
    const panel = fakePanel(true);
    await takeFiles(FILES, { panel, standing: false, link });
    assert.equal(panel.shows, 0);
  });

  test('files it couldn’t hold are said in the panel, not by a window', async () => {
    const { link, asked } = fakeLink(async () => true);
    link.holdFiles = async () => {
      throw new Error('Too many files');
    };
    const windows = await opened((files) =>
      takeFiles(files, { panel: fakePanel(), standing: false, link }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(windows, 0);
    assert.deepEqual(asked, [['say', 'Too many files']]);
  });

  test('with the launcher off, the window opens and the core isn’t asked', async () => {
    const { link, asked } = fakeLink(async () => true);
    const windows = await opened((files) =>
      takeFiles(files, { panel: null, standing: false, link }),
    );
    assert.equal(windows, 1);
    assert.deepEqual(asked, []);
  });

  test('with no launcher at all, the window opens', async () => {
    let windows = 0;
    await handOpenedFiles(FILES, null, () => {
      windows += 1;
    });
    assert.equal(windows, 1);
  });
});
