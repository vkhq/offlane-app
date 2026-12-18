// The file panel a quicklink's form opens by itself, when the list of what
// this Mac still needs sent the person to find the quicklink's folder: it
// names the quicklink, its button says Choose, and it starts in the home
// folder. Any other panel is opened as it always is.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  FOLDER_ASKED_MS,
  folderAsked,
  panelOptions,
  quicklinkFolderMessage,
  quicklinkFolderPanel,
} from '../../../shared/launcher/folderAsked';

const HOME = '/Users/someone';
/** A panel's options, as main opens one with. */
type Panel = {
  properties: string[];
  message?: string;
  buttonLabel?: string;
  defaultPath?: string;
};
/** The options the launcher always opens a file or folder panel with. */
const ALWAYS: Panel = { properties: ['openFile', 'openDirectory'] };

/** A clock that moves only when told. */
function clock() {
  let at = 1_000;
  return { now: () => at, pass: (ms: number) => void (at += ms) };
}

describe('the panel for a quicklink’s folder', () => {
  test('says what it is for, says Choose, and starts at home', () => {
    assert.equal(
      quicklinkFolderMessage('Projects'),
      'Choose where ‘Projects’ is on this Mac.',
    );
    assert.deepEqual(quicklinkFolderPanel('Projects', HOME), {
      message: 'Choose where ‘Projects’ is on this Mac.',
      buttonLabel: 'Choose',
      defaultPath: HOME,
    });
  });

  test('is opened with those words where a quicklink was asked for', () => {
    const asked = folderAsked();
    asked.ask('Projects');
    const take = () => {
      const name = asked.take();
      return name === null ? null : quicklinkFolderPanel(name, HOME);
    };
    assert.deepEqual(panelOptions('file-or-folder', ALWAYS, take), {
      properties: ['openFile', 'openDirectory'],
      message: 'Choose where ‘Projects’ is on this Mac.',
      buttonLabel: 'Choose',
      defaultPath: HOME,
    });
    // Once: the next panel, opened by hand, is as it always is.
    assert.equal(panelOptions('file-or-folder', ALWAYS, take), ALWAYS);
  });

  test('another kind of panel neither says it nor uses it up', () => {
    const asked = folderAsked();
    asked.ask('Projects');
    const take = () => {
      const name = asked.take();
      return name === null ? null : quicklinkFolderPanel(name, HOME);
    };
    const files: Panel = { properties: ['openFile', 'multiSelections'] };
    assert.equal(panelOptions('files', files, take), files);
    assert.equal(panelOptions('snippets-file', files, take), files);
    assert.equal(
      panelOptions('file-or-folder', ALWAYS, take).message,
      quicklinkFolderMessage('Projects'),
    );
    // Nothing asked: as it always is.
    assert.equal(panelOptions('file-or-folder', ALWAYS, undefined), ALWAYS);
  });

  test('is forgotten once it isn’t asked for soon', () => {
    const time = clock();
    const asked = folderAsked(time.now);
    asked.ask('Projects');
    time.pass(FOLDER_ASKED_MS);
    assert.equal(asked.take(), 'Projects');
    asked.ask('Projects');
    time.pass(FOLDER_ASKED_MS + 1);
    assert.equal(asked.take(), null);
    // The newest asked for is the one kept.
    asked.ask('Old');
    asked.ask('New');
    assert.equal(asked.take(), 'New');
    assert.equal(asked.take(), null);
  });
});
