import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ACCESS_LOST_NOTE,
  type FileIndexStatus,
  MAX_INDEX_FOLDERS,
} from 'offlane-core/shared/launcher/fileIndex';
import {
  addedFolders,
  FAILED_LINE,
  fileIndexLine,
  fileSearchButtons,
  folderToRemove,
  FULL_DISK_OFF,
  FULL_DISK_ON,
  FULL_DISK_UNKNOWN,
  fullDiskLine,
  MAX_FOLDER_LENGTH,
  NOT_ASKED_LINE,
  sizeText,
} from '../../../shared/launcher/fileSearch';

/** An index that is up to date, with Full Disk Access, as the core says. */
const ready: FileIndexStatus = {
  state: 'ready',
  files: 92_735,
  bytes: 26_000_000,
  unreadable: 0,
  folders: ['/Users/someone'],
  asked: true,
  firstLook: false,
  fullDiskAccess: true,
  accessLost: false,
};

/** One never asked for: nothing made, nothing read. */
const notAsked: FileIndexStatus = {
  ...ready,
  state: 'off',
  files: 0,
  bytes: 0,
  asked: false,
  fullDiskAccess: null,
};

describe('the File Search status line', () => {
  test('never asked for: off, and how to start it', () => {
    assert.equal(fileIndexLine(notAsked), NOT_ASKED_LINE);
    assert.equal(
      NOT_ASKED_LINE,
      'Off. Type f and a space in the launcher to search your files.',
    );
  });

  test('during the first look: how many so far', () => {
    assert.equal(
      fileIndexLine({
        ...ready,
        state: 'looking',
        firstLook: true,
        files: 34_000,
      }),
      'Listing your files… 34,000 so far',
    );
  });

  test('up to date: how many, and the space they take', () => {
    assert.equal(
      fileIndexLine(ready),
      '92,735 files and folders listed · 26 MB',
    );
    assert.equal(
      fileIndexLine({ ...ready, files: 1, bytes: 4096 }),
      '1 file or folder listed · 4 KB',
    );
  });

  test('looking again after the first look: the count, and that it looks', () => {
    assert.equal(
      fileIndexLine({ ...ready, state: 'looking' }),
      '92,735 files and folders listed · 26 MB · Looking again…',
    );
  });

  test('failed: the core’s reason, or a plain one without', () => {
    assert.equal(
      fileIndexLine({ ...ready, state: 'failed', message: 'Disk is locked' }),
      'Disk is locked',
    );
    assert.equal(fileIndexLine({ ...ready, state: 'failed' }), FAILED_LINE);
  });

  test('a failure is said even during the first look', () => {
    assert.equal(
      fileIndexLine({
        ...ready,
        state: 'failed',
        firstLook: true,
        message: 'Disk is locked',
      }),
      'Disk is locked',
    );
  });

  test('held back for disk space: says so, with what is listed', () => {
    assert.equal(
      fileIndexLine({ ...ready, state: 'waiting', firstLook: true }),
      'Waiting for free disk space. 92,735 files and folders listed · 26 MB',
    );
  });

  test('asked for but not running: what it kept', () => {
    assert.equal(
      fileIndexLine({ ...ready, state: 'off', firstLook: true }),
      '92,735 files and folders listed · 26 MB',
    );
  });
});

describe('a size on disk', () => {
  test('in thousands, as Finder writes them', () => {
    assert.equal(sizeText(0), 'under 1 KB');
    assert.equal(sizeText(999), 'under 1 KB');
    assert.equal(sizeText(1000), '1 KB');
    assert.equal(sizeText(20_400_000), '20 MB');
    assert.equal(sizeText(1_250_000_000), '1.3 GB');
  });

  test('one that isn’t a number says nothing wrong', () => {
    assert.equal(sizeText(Number.NaN), 'under 1 KB');
  });
});

describe('the Full Disk Access row', () => {
  test('on: says so, with nothing to open', () => {
    assert.deepEqual(fullDiskLine(ready), {
      text: FULL_DISK_ON,
      wrong: false,
      open: false,
    });
    assert.equal(FULL_DISK_ON, 'Full Disk Access: On');
  });

  test('off: some folders aren’t listed, and the pane to turn it on', () => {
    assert.deepEqual(fullDiskLine({ ...ready, fullDiskAccess: false }), {
      text: FULL_DISK_OFF,
      wrong: false,
      open: true,
    });
    assert.equal(
      FULL_DISK_OFF,
      'Full Disk Access: Off. Some folders aren’t listed.',
    );
  });

  test('taken away: the launcher’s own note, said as wrong', () => {
    assert.deepEqual(
      fullDiskLine({ ...ready, fullDiskAccess: false, accessLost: true }),
      { text: `${ACCESS_LOST_NOTE}.`, wrong: true, open: true },
    );
  });

  test('not yet checked: says so, and still offers the pane', () => {
    assert.deepEqual(fullDiskLine({ ...ready, fullDiskAccess: null }), {
      text: FULL_DISK_UNKNOWN,
      wrong: false,
      open: true,
    });
  });
});

describe('which File Search buttons can be pressed', () => {
  test('never asked for: neither Look Again nor Delete', () => {
    const buttons = fileSearchButtons(notAsked);
    assert.equal(buttons.lookAgain, false);
    assert.equal(buttons.deleteIndex, false);
  });

  test('up to date: both', () => {
    const buttons = fileSearchButtons(ready);
    assert.equal(buttons.lookAgain, true);
    assert.equal(buttons.deleteIndex, true);
  });

  test('while a look, a start or a conversion is under way: Delete, not Look Again', () => {
    for (const state of ['looking', 'starting', 'converting'] as const) {
      const buttons = fileSearchButtons({ ...ready, state });
      assert.equal(buttons.lookAgain, false, state);
      assert.equal(buttons.deleteIndex, true, state);
    }
  });

  test('kept but not running: it can be deleted, not looked through', () => {
    const buttons = fileSearchButtons({ ...ready, state: 'off' });
    assert.equal(buttons.lookAgain, false);
    assert.equal(buttons.deleteIndex, true);
  });

  test('failed, or waiting for disk space: either can be pressed', () => {
    for (const state of ['failed', 'waiting'] as const) {
      const buttons = fileSearchButtons({ ...ready, state });
      assert.equal(buttons.lookAgain, true, state);
      assert.equal(buttons.deleteIndex, true, state);
    }
  });

  test('Add Folder… until the most folders the core keeps are added', () => {
    const added = Array.from(
      { length: MAX_INDEX_FOLDERS },
      (_, i) => `/Volumes/Disk/${i}`,
    );
    assert.equal(fileSearchButtons(ready).addFolder, true);
    assert.equal(
      fileSearchButtons({
        ...ready,
        folders: ['/Users/someone', ...added.slice(1)],
      }).addFolder,
      true,
    );
    assert.equal(
      fileSearchButtons({ ...ready, folders: ['/Users/someone', ...added] })
        .addFolder,
      false,
    );
  });
});

describe('the folders looked in', () => {
  test('the home folder, first, is never offered to take off', () => {
    assert.deepEqual(addedFolders(ready), []);
    assert.deepEqual(
      addedFolders({
        ...ready,
        folders: ['/Users/someone', '/Volumes/Work', '/Volumes/Photos'],
      }),
      ['/Volumes/Work', '/Volumes/Photos'],
    );
  });

  test('one sent to be taken off is text, not empty, not too long', () => {
    assert.equal(folderToRemove('/Volumes/Work'), '/Volumes/Work');
    for (const folder of [
      undefined,
      null,
      7,
      {},
      ['/Volumes/Work'],
      '',
      '/'.repeat(MAX_FOLDER_LENGTH + 1),
    ]) {
      assert.equal(folderToRemove(folder), null, JSON.stringify(folder));
    }
  });
});
