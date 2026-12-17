// SPDX-License-Identifier: GPL-3.0-or-later
// Files opened with Offlane: held in the app's own panel as before; while
// the app has stood down for the native launcher, handed to the core to
// show there; and the main window opened whenever no launcher took them,
// the core said none showed, or it couldn't be asked. A start of the app
// because files were opened opens the window only that way.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  handOpenedFiles,
  type TakeDeps,
  type StartWaiting,
  takeFiles,
  windowAtStart,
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

/** What a start of the app was for: none of it unless said. */
const START: StartWaiting = {
  background: false,
  files: false,
  link: false,
  reopen: false,
  page: false,
  launcher: false,
};

/** Starts the app as main does: the window opens at once if it is to, and
 *  the files waiting are then handed over; how many windows opened. */
async function started(
  waiting: Partial<StartWaiting>,
  take: ((files: string[]) => Promise<boolean>) | null,
) {
  const start = { ...START, ...waiting };
  let windows = windowAtStart(start) ? 1 : 0;
  if (start.files) {
    await handOpenedFiles(FILES, take, () => {
      windows += 1;
    });
  }
  return windows;
}

describe('a start of the app because files were opened', () => {
  const nativeTakes = (shown: boolean) => {
    const { link } = fakeLink(async () => shown);
    return (files: string[]) =>
      takeFiles(files, { panel: null, standing: true, link });
  };

  test('files the native launcher took: no window', async () => {
    assert.equal(await started({ files: true }, nativeTakes(true)), 0);
  });

  test('files the app’s own panel took: no window', async () => {
    const { link } = fakeLink(async () => true);
    const take = (files: string[]) =>
      takeFiles(files, { panel: fakePanel(), standing: false, link });
    assert.equal(await started({ files: true }, take), 0);
  });

  test('files no launcher took: the window opens', async () => {
    assert.equal(await started({ files: true }, nativeTakes(false)), 1);
    assert.equal(await started({ files: true }, null), 1);
  });

  test('the core couldn’t be asked: the window opens', async () => {
    const { link } = fakeLink(async () => {
      throw new Error('Not connected');
    });
    const take = (files: string[]) =>
      takeFiles(files, { panel: null, standing: true, link });
    assert.equal(await started({ files: true }, take), 1);
  });

  test('no files: the window opens, as it always did', async () => {
    assert.equal(await started({}, nativeTakes(true)), 1);
  });

  test('files and a link, Offlane opened again or a page: the window opens', () => {
    assert.equal(windowAtStart({ ...START, files: true, link: true }), true);
    assert.equal(windowAtStart({ ...START, files: true, reopen: true }), true);
    assert.equal(windowAtStart({ ...START, files: true, page: true }), true);
  });

  test('only a link to the launcher: the window stays shut', () => {
    assert.equal(windowAtStart({ ...START, launcher: true }), false);
  });

  test('a link to the launcher and anything else: as without it', () => {
    assert.equal(windowAtStart({ ...START, launcher: true, link: true }), true);
    assert.equal(
      windowAtStart({ ...START, launcher: true, reopen: true }),
      true,
    );
    assert.equal(windowAtStart({ ...START, launcher: true, page: true }), true);
    assert.equal(
      windowAtStart({ ...START, launcher: true, files: true }),
      false,
    );
  });

  test('in the background: not at once, files or not', () => {
    assert.equal(windowAtStart({ ...START, background: true }), false);
    assert.equal(
      windowAtStart({ ...START, background: true, files: true }),
      false,
    );
  });
});
