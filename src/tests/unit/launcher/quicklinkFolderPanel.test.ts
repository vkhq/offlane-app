// The file panel a quicklink's form opens, by itself or by its own folder
// button, when the list of what this Mac still needs sent the person to
// find the quicklink's folder: it names the quicklink, its button says
// Choose, and it starts in the home folder. Any other panel is opened as
// it always is.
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

  /** The quicklink's name, as main keeps it, made into the panel's
   *  options as main makes them. */
  function kept(time = clock()) {
    const asked = folderAsked(time.now);
    const take = () => {
      const name = asked.take();
      return name === null ? null : quicklinkFolderPanel(name, HOME);
    };
    /** A panel opened by a press of a form's button, answered once it
     *  closes; its options. */
    const pressed = (viewId: unknown, tool: unknown = 'file') => {
      asked.pressed(viewId, tool);
      const options = panelOptions('file-or-folder', ALWAYS, take);
      asked.answered();
      return options;
    };
    return { asked, take, pressed, time };
  }

  test('is opened with those words where a quicklink was asked for', () => {
    const { asked, pressed } = kept();
    asked.ask('Projects');
    assert.deepEqual(pressed('view-1'), {
      properties: ['openFile', 'openDirectory'],
      message: 'Choose where ‘Projects’ is on this Mac.',
      buttonLabel: 'Choose',
      defaultPath: HOME,
    });
  });

  test('says it each time the form’s own folder button opens it', () => {
    const { asked, take, pressed } = kept();
    asked.ask('Projects');
    // As the form shows, then twice by hand.
    for (let time = 0; time < 3; time += 1) {
      assert.equal(
        pressed('view-1').message,
        quicklinkFolderMessage('Projects'),
      );
    }
    // A panel opened but not by the form's button is as it always is.
    assert.equal(panelOptions('file-or-folder', ALWAYS, take), ALWAYS);
    // Nor by another form's, or another of its buttons.
    assert.equal(pressed('view-2'), ALWAYS);
    assert.equal(pressed('view-1', 'aside'), ALWAYS);
    // The form's own is still its.
    assert.equal(pressed('view-1').buttonLabel, 'Choose');
  });

  test('a press the core refused, or answered, readies nothing for later', () => {
    const { asked, take } = kept();
    asked.ask('Projects');
    asked.pressed('view-1', 'file');
    asked.answered();
    assert.equal(take(), null);
    // Taken once, by the panel the press opened.
    asked.pressed('view-1', 'file');
    assert.equal(take()?.buttonLabel, 'Choose');
    assert.equal(take(), null);
  });

  test('a view named oddly by the page is no form’s', () => {
    const { asked, pressed } = kept();
    asked.ask('Projects');
    assert.equal(pressed(''), ALWAYS);
    assert.equal(pressed(7), ALWAYS);
    assert.equal(pressed('x'.repeat(101)), ALWAYS);
    // None of those was the form, which is still to be pressed.
    assert.equal(pressed('view-1').buttonLabel, 'Choose');
  });

  test('another kind of panel neither says it nor uses it up', () => {
    const { asked, take } = kept();
    asked.ask('Projects');
    asked.pressed('view-1', 'file');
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

  test('a form pressed long after it was asked for is another', () => {
    const late = kept();
    late.asked.ask('Projects');
    late.time.pass(FOLDER_ASKED_MS + 1);
    assert.equal(late.pressed('view-1'), ALWAYS);
    // Not kept for a form pressed later either.
    assert.equal(late.pressed('view-1'), ALWAYS);
    const soon = kept();
    soon.asked.ask('Projects');
    soon.time.pass(FOLDER_ASKED_MS);
    assert.equal(soon.pressed('view-1').buttonLabel, 'Choose');
    // Once it is the form's, it stays its, however long it is open.
    soon.time.pass(10 * FOLDER_ASKED_MS);
    assert.equal(soon.pressed('view-1').buttonLabel, 'Choose');
  });

  test('the newest asked for is the one kept', () => {
    const { asked, pressed } = kept();
    asked.ask('Old');
    asked.ask('New');
    assert.equal(pressed('view-1').message, quicklinkFolderMessage('New'));
  });

  test('is forgotten with the form: where it wasn’t shown, or the panel hid', () => {
    const gone = kept();
    gone.asked.ask('Projects');
    gone.asked.forget();
    assert.equal(gone.pressed('view-1'), ALWAYS);

    const hid = kept();
    hid.asked.ask('Projects');
    // Hidden before the form showed: it is still to be shown.
    hid.asked.hidden();
    assert.equal(hid.pressed('view-1').buttonLabel, 'Choose');
    // Hidden with the form shown: the form went.
    hid.asked.hidden();
    assert.equal(hid.pressed('view-1'), ALWAYS);
  });
});
