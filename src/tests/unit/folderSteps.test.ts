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
