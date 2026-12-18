// SPDX-License-Identifier: GPL-3.0-or-later
// Asking for the Offlane folder: a new install is asked before its
// toolkits, an install set up before is asked once on Home, and not
// knowing how the folder stands never asks for one. Then the password
// step, and the two typings of a new password.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { FOLDER_STATES } from 'offlane-core/shared/folder/saving';
import {
  CARD_KEY,
  CARD_WORDS,
  cardWords,
  USED_KEY,
  createFolderUsed,
  type CardFacts,
  type CloseFacts,
  closeButton,
  type CardStorage,
  createCardAnswer,
  firstStep,
  folderCardShows,
  openedLock,
  passwordStep,
  changeLabel,
  bringFocusIn,
  clickFromPointer,
  heldKey,
  pressGuard,
  dialogKeys,
  FIRST_FOCUS,
  firstFocus,
  moreBelow,
  folderIntro,
  resultsStay,
} from '../../renderer/settings/folder/steps';
import { type FocusRoot, MODAL, TABBABLE } from '../../renderer/focusTrap';
import {
  FOLDER_RESULTS,
  FOLDER_SEARCH,
} from '../../renderer/settings/searchGroups';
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

  test('a folder opened with its password typed asks nothing more', () => {
    // The core answers a folder it was only just given before it has read
    // it, as having no password: it has one all the same.
    const typed = openedLock(true, true);
    assert.deepEqual(typed, { hasPassword: true, typed: true });
    assert.equal(passwordStep({ private: 'no-password' }, typed), null);
    assert.equal(passwordStep({ private: 'saved' }, typed), null);
    // Read, and still locked: the password is asked for again.
    assert.equal(passwordStep({ private: 'locked' }, typed), 'unlock');
  });

  test('a folder opened with a password, its field left empty, isn’t asked for it again at once', () => {
    // Settings › Offlane Folder shows it locked, with its Unlock button.
    const later = openedLock(true, false);
    assert.equal(passwordStep({ private: 'no-password' }, later), null);
    assert.equal(passwordStep({ private: 'locked' }, later), null);
    assert.equal(passwordStep({ private: 'saved' }, later), null);
  });

  test('a folder whose password isn’t checked yet is offered one, unless it is known to have one', () => {
    // As the core answers a folder it was only just given.
    assert.equal(passwordStep({ private: 'unknown' }), 'password');
    // Opened with its password typed: nothing more.
    assert.equal(
      passwordStep({ private: 'unknown' }, openedLock(true, true)),
      null,
    );
    // Known to have one that wasn't typed: not asked for again at once.
    assert.equal(
      passwordStep({ private: 'unknown' }, openedLock(true, false)),
      null,
    );
  });

  test('what a folder holds that couldn’t be read: a password typed says it has one', () => {
    assert.deepEqual(openedLock(undefined, true), {
      hasPassword: true,
      typed: true,
    });
    // Nothing typed: not known, so the folder says; but the field was
    // offered and left empty, so a folder that turns out locked isn't
    // asked for again at once.
    const empty = openedLock(undefined, false);
    assert.deepEqual(empty, { hasPassword: false, typed: false });
    assert.equal(passwordStep({ private: 'locked' }, empty), null);
    assert.equal(passwordStep({ private: 'unknown' }, empty), 'password');
    assert.equal(passwordStep({ private: 'no-password' }, empty), 'password');
    assert.equal(passwordStep({ private: 'saved' }, empty), null);
  });

  test('a folder opened without a password is offered one, as a new one is', () => {
    assert.equal(openedLock(false, false), null);
    assert.equal(
      passwordStep({ private: 'no-password' }, openedLock(false, false)),
      'password',
    );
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

  test('says what a folder is for once one was in use', () => {
    assert.equal(cardWords(false), CARD_WORDS.first);
    assert.equal(
      cardWords(true),
      'Choose a folder to save your settings and everything you make, so you can copy it to another Mac.',
    );
    // Not as news, which it was only the first time.
    assert.doesNotMatch(cardWords(true), /can now/);
  });

  test('Not Now on Home sends the focus to the search field', () => {
    // Home can't be drawn here (it bundles every tool), so its source is
    // read: the card's Not Now hands the focus to the field.
    const home = readFileSync(
      path.join(import.meta.dirname, '../../renderer/components/HomePage.tsx'),
      'utf8',
    );
    assert.match(
      home,
      /<FolderCard afterNotNow=\{\(\) => searchField\.current\?\.focus\(\)\} \/>/,
    );
  });
});

describe('a folder in use before', () => {
  test('is noted once, kept across launches, and only that', () => {
    const { kept, storage } = memory();
    const used = createFolderUsed(() => storage);
    let told = 0;
    used.subscribe(() => {
      told += 1;
    });
    assert.equal(used.get(), false);
    used.note();
    used.note();
    assert.equal(used.get(), true);
    assert.equal(told, 1);
    assert.deepEqual([...kept], [[USED_KEY, 'used']]);
    assert.equal(createFolderUsed(() => storage).get(), true);
  });

  test('is apart from the card’s answer, which may be dropped', () => {
    const { kept, storage } = memory();
    const used = createFolderUsed(() => storage);
    const answer = createCardAnswer(() => storage);
    used.note();
    answer.answer();
    answer.forget();
    assert.equal(used.get(), true);
    assert.deepEqual([...kept], [[USED_KEY, 'used']]);
  });

  test('storage that fails reads as never used, and holds for the launch', () => {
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
    const used = createFolderUsed(() => broken);
    assert.equal(used.get(), false);
    used.note();
    assert.equal(used.get(), true);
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

  test('never while macOS’s folder dialog is over the window', () => {
    // A press or an Escape meant for the dialog as it closes would close
    // the screens, and the folder picked would open nothing.
    assert.equal(close({ cancellable: true, busy: true, asking: true }), 'off');
    assert.equal(close({ failed: true, asking: true }), 'off');
    assert.equal(close({ asking: true }), 'none');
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

  test('names the Settings page that holds where results are kept', () => {
    assert.equal(
      resultsStay(`${FOLDER_SEARCH.name} › ${FOLDER_RESULTS.name}`),
      'Results keep their current place, outside this folder, until you change it in Settings › Offlane Folder › Results.',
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
  const event = {
    key: name,
    shiftKey,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    preventDefault: () => {
      done.prevented = true;
    },
    stopImmediatePropagation: () => {
      done.stopped = true;
    },
  };
  return { event, done };
}

/** A dialog with three drawn controls, noting which was given the focus. */
function dialog() {
  const focused: number[] = [];
  const list = [0, 1, 2].map((at) => ({
    focus: () => void focused.push(at),
    getClientRects: () => ({ length: 1 }),
  }));
  const root: FocusRoot = {
    querySelectorAll: (selector: string) => {
      if (selector === MODAL) return [];
      assert.equal(selector, TABBABLE);
      return list;
    },
  };
  return { root, list, focused };
}

describe('keys in the folder dialog', () => {
  test('Tab from the last control goes round to the first', () => {
    const { root, list, focused } = dialog();
    const { event, done } = key('Tab');
    dialogKeys(event, root, list[2], undefined);
    assert.deepEqual(focused, [0]);
    assert.equal(done.prevented, true);
  });

  test('Shift-Tab from the first goes round to the last', () => {
    const { root, list, focused } = dialog();
    const { event, done } = key('Tab', true);
    dialogKeys(event, root, list[0], undefined);
    assert.deepEqual(focused, [2]);
    assert.equal(done.prevented, true);
  });

  test('Tab between controls is left to the browser', () => {
    const { root, list, focused } = dialog();
    const { event, done } = key('Tab');
    dialogKeys(event, root, list[1], undefined);
    assert.deepEqual(focused, []);
    assert.equal(done.prevented, false);
  });

  test('focus outside the dialog is brought back into it', () => {
    const forward = dialog();
    dialogKeys(key('Tab').event, forward.root, null, undefined);
    assert.deepEqual(forward.focused, [0]);
    const back = dialog();
    dialogKeys(key('Tab', true).event, back.root, null, undefined);
    assert.deepEqual(back.focused, [2]);
  });

  test('Escape closes only the dialog: nothing behind it hears it', () => {
    let closed = 0;
    const { root, list, focused } = dialog();
    const { event, done } = key('Escape');
    dialogKeys(event, root, list[0], () => {
      closed += 1;
    });
    assert.equal(closed, 1);
    assert.equal(done.stopped, true);
    assert.equal(done.prevented, true);
    assert.deepEqual(focused, []);
  });

  test('Escape while the dialog can’t close does nothing, and still stops there', () => {
    const { root, list } = dialog();
    const { event, done } = key('Escape');
    dialogKeys(event, root, list[0], undefined);
    assert.equal(done.stopped, true);
  });

  test('Tab is the dialog’s alone: the window behind never hears it', () => {
    const { root, list } = dialog();
    const { event, done } = key('Tab');
    dialogKeys(event, root, list[1], undefined);
    assert.equal(done.stopped, true);
    const round = key('Tab');
    dialogKeys(round.event, root, list[2], undefined);
    assert.equal(round.done.stopped, true);
  });

  test('Return held down presses nothing, nor reaches the window', () => {
    const { root, list, focused } = dialog();
    const { event, done } = key('Enter');
    dialogKeys({ ...event, repeat: true }, root, list[1], undefined);
    assert.deepEqual(done, { prevented: true, stopped: true });
    assert.deepEqual(focused, []);
    // Pressed once, it is the person's.
    const once = key('Enter');
    assert.equal(heldKey({ ...once.event, repeat: false }), false);
    assert.deepEqual(once.done, { prevented: false, stopped: false });
    // Space held types in a field, and other keys held are left alone.
    for (const name of [' ', 'a']) {
      const other = key(name);
      assert.equal(heldKey({ ...other.event, repeat: true }), false, name);
      assert.deepEqual(other.done, { prevented: false, stopped: false });
    }
  });

  test('other keys are left alone', () => {
    const { root, list, focused } = dialog();
    const { event, done } = key('Enter');
    dialogKeys(event, root, list[1], undefined);
    assert.deepEqual(focused, []);
    assert.deepEqual(done, { prevented: false, stopped: false });
  });
});

/** A dialog with a named first control and three others, some hidden. */
function box(first: boolean, drawn = [true, true, true]) {
  const focused: string[] = [];
  const control = (name: string, shown: boolean) => ({
    name,
    focus: () => void focused.push(name),
    getClientRects: () => ({ length: shown ? 1 : 0 }),
  });
  const list = drawn.map((shown, at) => control(`control ${at}`, shown));
  const named = control('password', true);
  const inside = new Set<unknown>([...list, named]);
  const root = {
    contains: (node: unknown) => inside.has(node),
    querySelectorAll: (selector: string) => {
      if (selector === FIRST_FOCUS) return first ? [named] : [];
      assert.equal(selector, TABBABLE);
      return first ? [...list, named] : list;
    },
  };
  return { root, list, named, focused };
}

describe('focus brought into a folder dialog', () => {
  test('starts on the control the dialog names', () => {
    const { root, focused } = box(true);
    assert.equal(bringFocusIn(root, null), true);
    assert.deepEqual(focused, ['password']);
  });

  test('else on the first drawn control Tab reaches', () => {
    const { root, focused } = box(false, [false, true, true]);
    assert.equal(bringFocusIn(root, { outside: true }), true);
    assert.deepEqual(focused, ['control 1']);
  });

  test('is left where it is when it is in the dialog already', () => {
    const { root, list, focused } = box(true);
    assert.equal(bringFocusIn(root, list[2]), false);
    assert.deepEqual(focused, []);
  });

  test('a dialog with nothing to focus moves nothing', () => {
    const { root, focused } = box(false, [false, false, false]);
    assert.equal(bringFocusIn(root, undefined), false);
    assert.deepEqual(focused, []);
  });
});

describe('the edge of a folder dialog’s scrolling part', () => {
  test('shows while more is below', () => {
    assert.equal(
      moreBelow({ scrollTop: 0, clientHeight: 300, scrollHeight: 340 }),
      true,
    );
    assert.equal(
      moreBelow({ scrollTop: 30, clientHeight: 300, scrollHeight: 340 }),
      true,
    );
  });

  test('goes at the end, or when all of it fits', () => {
    assert.equal(
      moreBelow({ scrollTop: 40, clientHeight: 300, scrollHeight: 340 }),
      false,
    );
    assert.equal(
      moreBelow({ scrollTop: 0, clientHeight: 300, scrollHeight: 280 }),
      false,
    );
  });

  test('a pixel’s rounding is no more', () => {
    assert.equal(
      moreBelow({ scrollTop: 39.5, clientHeight: 300, scrollHeight: 340 }),
      false,
    );
  });
});

describe('which clicks a folder screen’s buttons take', () => {
  const back = { name: 'Back' };
  const open = { name: 'Open Folder' };

  test('a pointer’s, only where its press began on that button', () => {
    const guard = pressGuard();
    guard.shown();
    guard.down(back);
    assert.equal(guard.counts(back, true), true);
    // Each press counts once.
    assert.equal(guard.counts(back, true), false);
    guard.down(open);
    assert.equal(guard.counts(back, true), false);
  });

  test('none begun before the screen was shown, or while it was covered', () => {
    const guard = pressGuard();
    guard.down(back);
    guard.shown();
    assert.equal(guard.counts(back, true), false);
    guard.down(back);
    guard.hidden();
    guard.shown();
    assert.equal(guard.counts(back, true), false);
    guard.hidden();
    guard.down(back);
    guard.shown();
    assert.equal(guard.counts(back, true), false);
  });

  test('the keyboard’s and VoiceOver’s while shown, never while covered', () => {
    const guard = pressGuard();
    assert.equal(guard.counts(back, false), false);
    guard.shown();
    assert.equal(guard.counts(back, false), true);
    guard.hidden();
    assert.equal(guard.counts(back, false), false);
  });

  test('a click names its pointer, or none for the keyboard', () => {
    assert.equal(clickFromPointer({ detail: 1, pointerType: 'mouse' }), true);
    assert.equal(clickFromPointer({ detail: 1, pointerType: 'pen' }), true);
    // VoiceOver's click counts one, but names no pointer.
    assert.equal(clickFromPointer({ detail: 1, pointerType: '' }), false);
    assert.equal(clickFromPointer({ detail: 0, pointerType: '' }), false);
    // Where no pointer is named, the keyboard's counts no clicks.
    assert.equal(clickFromPointer({ detail: 0 }), false);
    assert.equal(clickFromPointer({ detail: 2 }), true);
  });
});
