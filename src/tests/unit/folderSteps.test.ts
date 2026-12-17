// SPDX-License-Identifier: GPL-3.0-or-later
// Asking for the Offlane folder: a new install is asked before its
// toolkits, an install set up before is asked once on Home, and not
// knowing how the folder stands never asks for one. Then the password
// step, and the two typings of a new password.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FOLDER_STATES } from 'offlane-core/shared/folder/saving';
import {
  CARD_KEY,
  type CardFacts,
  type CloseFacts,
  closeButton,
  type CardStorage,
  createCardAnswer,
  firstStep,
  folderCardShows,
  passwordStep,
  changeLabel,
  dialogKey,
  type DialogKeyEvent,
  firstFocus,
  folderIntro,
  resultsStay,
  tabTarget,
} from '../../renderer/settings/folder/steps';
import { newPasswordProblem } from '../../shared/offlaneFolder';

describe('a new install’s first steps', () => {
  test('wait until it is known whether the toolkits were chosen', () => {
    assert.equal(firstStep(null, 'none'), 'wait');
    assert.equal(firstStep(null, null), 'wait');
  });

  test('ask for the folder before the toolkits', () => {
    assert.equal(firstStep(false, 'none'), 'folder');
  });

  test('wait for the folder’s state, then ask', () => {
    assert.equal(firstStep(false, null), 'wait');
  });

  test('go on to the toolkits when a folder is chosen already', () => {
    // Chosen, then quit before the toolkits: never asked twice.
    for (const state of FOLDER_STATES.filter((one) => one !== 'none')) {
      assert.equal(firstStep(false, state), 'toolkits', state);
    }
  });

  test('go on to the toolkits when the folder can’t be known', () => {
    // The core away: Home asks once it can, never held up here.
    assert.equal(firstStep(false, 'unknown'), 'toolkits');
  });

  test('an install set up before is past them, folder or not', () => {
    for (const state of [...FOLDER_STATES, 'unknown', null] as const) {
      assert.equal(firstStep(true, state), 'done', String(state));
    }
  });
});

describe('the password step', () => {
  test('a folder with no password asks for one', () => {
    assert.equal(passwordStep({ private: 'no-password' }), 'password');
  });

  test('a folder made before, with a password, asks for it here', () => {
    assert.equal(passwordStep({ private: 'locked' }), 'unlock');
  });

  test('a folder whose key this Mac has asks nothing', () => {
    assert.equal(passwordStep({ private: 'saved' }), null);
  });
});

describe('a new password', () => {
  test('is the core’s rules, typed the same twice', () => {
    assert.equal(newPasswordProblem('long enough', 'long enough'), null);
    assert.equal(
      newPasswordProblem('short', 'short'),
      'Use at least 8 characters.',
    );
    assert.equal(
      newPasswordProblem('x'.repeat(1001), 'x'.repeat(1001)),
      'Use a shorter password.',
    );
    assert.equal(
      newPasswordProblem('long enough', 'long enougH'),
      'The two passwords aren’t the same.',
    );
  });
});

/** Someone the card is for; each test changes one thing. */
const facts = (over: Partial<CardFacts> = {}): CardFacts => ({
  onboarded: true,
  folder: 'none',
  answered: false,
  asking: false,
  ...over,
});

/** A page's storage, in memory. */
const memory = (kept = new Map<string, string>()) => ({
  kept,
  storage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  } satisfies CardStorage,
});

describe('Home’s card', () => {
  test('is for an install set up before, with no folder', () => {
    assert.equal(folderCardShows(facts()), true);
  });

  test('never for a new install, which its first steps ask', () => {
    assert.equal(folderCardShows(facts({ onboarded: false })), false);
    assert.equal(folderCardShows(facts({ onboarded: null })), false);
  });

  test('never once a folder is chosen, or while that isn’t known', () => {
    for (const folder of [
      ...FOLDER_STATES.filter((one) => one !== 'none'),
      'unknown',
      null,
    ] as const) {
      assert.equal(folderCardShows(facts({ folder })), false, String(folder));
    }
  });

  test('never again once answered, nor beside another question', () => {
    assert.equal(folderCardShows(facts({ answered: true })), false);
    assert.equal(folderCardShows(facts({ asking: true })), false);
  });

  test('its answer is kept, and only that', () => {
    const { kept, storage } = memory();
    const answer = createCardAnswer(() => storage);
    let told = 0;
    const stop = answer.subscribe(() => {
      told += 1;
    });
    assert.equal(answer.get(), false);
    answer.answer();
    answer.answer();
    assert.equal(answer.get(), true);
    assert.equal(told, 1);
    assert.deepEqual([...kept], [[CARD_KEY, 'answered']]);
    stop();
    // The next launch reads it.
    assert.equal(createCardAnswer(() => storage).get(), true);
  });

  test('storage that fails shows the card again, never less', () => {
    const broken: CardStorage = {
      getItem: () => {
        throw new Error('No storage');
      },
      setItem: () => {
        throw new Error('No storage');
      },
      removeItem: () => {
        throw new Error('No storage');
      },
    };
    const answer = createCardAnswer(() => broken);
    assert.equal(answer.get(), false);
    answer.answer();
    // Still answered for this launch.
    assert.equal(answer.get(), true);
    // And shown again when asked, though nothing could be dropped.
    answer.forget();
    assert.equal(answer.get(), false);
  });

  test('its answer, dropped, shows it again, now and next launch', () => {
    const { kept, storage } = memory();
    const answer = createCardAnswer(() => storage);
    answer.answer();
    let told = 0;
    answer.subscribe(() => {
      told += 1;
    });
    answer.forget();
    assert.equal(answer.get(), false);
    assert.equal(told, 1);
    // Nothing of it is left behind.
    assert.equal(kept.size, 0);
    assert.equal(createCardAnswer(() => storage).get(), false);
    assert.equal(folderCardShows(facts({ answered: answer.get() })), true);
    // Dropped again, nobody is told twice; answered again, it is kept.
    answer.forget();
    assert.equal(told, 1);
    answer.answer();
    assert.equal(answer.get(), true);
    assert.deepEqual([...kept], [[CARD_KEY, 'answered']]);
  });

  test('an answer kept by another window is dropped too', () => {
    // This window read no answer, but another Home answered since.
    const { kept, storage } = memory();
    const answer = createCardAnswer(() => storage);
    kept.set(CARD_KEY, 'answered');
    answer.forget();
    assert.equal(kept.size, 0);
  });
});

describe('the first screen’s way out', () => {
  const close = (over: Partial<CloseFacts> = {}) =>
    closeButton({
      cancellable: false,
      failed: false,
      busy: false,
      using: false,
      ...over,
    });

  test('a first start has none until something fails', () => {
    assert.equal(close(), 'none');
    assert.equal(close({ busy: true }), 'none');
    assert.equal(close({ failed: true }), 'on');
    assert.equal(close({ failed: true, busy: true }), 'off');
  });

  test('from Home it closes while a folder is judged', () => {
    assert.equal(close({ cancellable: true }), 'on');
    assert.equal(close({ cancellable: true, busy: true }), 'on');
  });

  test('never while Use This Folder is under way', () => {
    // Closed then, the folder would be in use a moment later with its
    // password skipped, and Home would still ask for one.
    assert.equal(close({ cancellable: true, busy: true, using: true }), 'off');
    assert.equal(close({ failed: true, busy: true, using: true }), 'off');
  });
});

describe('the folder screen from Settings or Home', () => {
  test('doesn’t promise results to the folder, which stay where they are', () => {
    assert.match(folderIntro(true), /^Your settings and everything you make/);
    assert.doesNotMatch(folderIntro(true), /results/i);
    // A first start's results do go to the folder.
    assert.match(folderIntro(false), /^Your results, settings/);
  });

  test('names the Settings page that holds the save folder', () => {
    assert.equal(
      resultsStay('Preferences › Downloads'),
      'Results are still saved where they are now. You can change that in Settings › Preferences › Downloads.',
    );
  });

  test('focus starts on Cancel or Change…, never on Use This Folder', () => {
    assert.equal(firstFocus(true), 'cancel');
    assert.equal(firstFocus(false), 'change');
  });

  test('Change… says what it does and the folder shown', () => {
    assert.equal(changeLabel('~/Offlane'), 'Change folder, now ~/Offlane');
    assert.equal(changeLabel(null), 'Change Folder…');
  });
});

/** A key as the dialog hears it, noting what was done with it. */
function key(name: string, shiftKey = false) {
  const done = { prevented: false, stopped: false };
  const event: DialogKeyEvent = {
    key: name,
    shiftKey,
    preventDefault: () => {
      done.prevented = true;
    },
    stopImmediatePropagation: () => {
      done.stopped = true;
    },
  };
  return { event, done };
}

/** Three controls, noting which was given the focus. */
function controls() {
  const focused: number[] = [];
  const list = [0, 1, 2].map((at) => ({ focus: () => void focused.push(at) }));
  return { list, focused };
}

describe('keys in the folder dialog', () => {
  test('Tab from the last control goes round to the first', () => {
    const { list, focused } = controls();
    const { event, done } = key('Tab');
    dialogKey(event, list, 2, undefined);
    assert.deepEqual(focused, [0]);
    assert.equal(done.prevented, true);
  });

  test('Shift-Tab from the first goes round to the last', () => {
    const { list, focused } = controls();
    const { event, done } = key('Tab', true);
    dialogKey(event, list, 0, undefined);
    assert.deepEqual(focused, [2]);
    assert.equal(done.prevented, true);
  });

  test('Tab between controls is left to the browser', () => {
    const { list, focused } = controls();
    const { event, done } = key('Tab');
    dialogKey(event, list, 1, undefined);
    assert.deepEqual(focused, []);
    assert.equal(done.prevented, false);
  });

  test('focus outside the dialog is brought back into it', () => {
    const forward = controls();
    dialogKey(key('Tab').event, forward.list, -1, undefined);
    assert.deepEqual(forward.focused, [0]);
    const back = controls();
    dialogKey(key('Tab', true).event, back.list, -1, undefined);
    assert.deepEqual(back.focused, [2]);
  });

  test('with nothing to focus, Tab still doesn’t leave', () => {
    const { event, done } = key('Tab');
    dialogKey(event, [], -1, undefined);
    assert.equal(done.prevented, true);
  });

  test('Escape closes only the dialog: nothing behind it hears it', () => {
    let closed = 0;
    const { event, done } = key('Escape');
    dialogKey(event, controls().list, 0, () => {
      closed += 1;
    });
    assert.equal(closed, 1);
    assert.equal(done.stopped, true);
    assert.equal(done.prevented, true);
  });

  test('Escape while the dialog can’t close does nothing, and still stops there', () => {
    const { event, done } = key('Escape');
    dialogKey(event, controls().list, 0, undefined);
    assert.equal(done.stopped, true);
  });

  test('other keys are left alone', () => {
    const { list, focused } = controls();
    const { event, done } = key('Enter');
    dialogKey(event, list, 1, undefined);
    assert.deepEqual(focused, []);
    assert.deepEqual(done, { prevented: false, stopped: false });
  });
});

describe('Tab’s target', () => {
  test('wraps at both ends, and only there', () => {
    assert.equal(tabTarget(3, 2, false), 0);
    assert.equal(tabTarget(3, 0, true), 2);
    assert.equal(tabTarget(3, 0, false), null);
    assert.equal(tabTarget(3, 2, true), null);
    assert.equal(tabTarget(1, 0, false), 0);
    assert.equal(tabTarget(0, -1, false), null);
  });
});
