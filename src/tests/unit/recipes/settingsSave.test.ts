// SPDX-License-Identifier: GPL-3.0-or-later
// Where Settings saves results, as the Recipes page follows it to name the
// Download Folder: asked at once, asked again as the core says the
// launcher's settings changed and as the person comes back, with only the
// latest answer counting.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  followSettingsSave,
  type SettingsSave,
  settingsSaveOf,
} from '../../../renderer/recipes/settingsSave';

/** A promise's callbacks, and those after them, run. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

/** The launcher's settings as main answers for them: not at all until it
 *  has started the launcher, as in the built app. */
class FakeSettings {
  ready = false;
  saveResults: unknown = 'folder';
  asked = 0;
  get = async () => {
    this.asked += 1;
    if (!this.ready) {
      throw new Error("No handler registered for 'launcher-settings:get'");
    }
    return { saveResults: this.saveResults, hotkeyOk: true };
  };
}

/** Listeners, as the core's word and the page's coming back reach them. */
class Signal {
  readonly listeners = new Set<() => void>();
  on = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  fire() {
    for (const listener of this.listeners) listener();
  }
}

let settings: FakeSettings;
let changed: Signal;
let back: Signal;
let told: SettingsSave[];

const follow = () =>
  followSettingsSave(
    { get: settings.get, onChanged: changed.on, onBack: back.on },
    (save) => told.push(save),
  );

beforeEach(() => {
  settings = new FakeSettings();
  changed = new Signal();
  back = new Signal();
  told = [];
});

describe('where Settings saves results', () => {
  test('is asked for at once', async () => {
    settings.ready = true;
    follow();
    await settle();
    assert.deepEqual(told, ['folder']);
  });

  test('is known once the launcher starts, though the page asked before', async () => {
    // The page is drawn before main can answer: not known yet.
    follow();
    await settle();
    assert.deepEqual(told, [null]);
    // The launcher starts and the core tells its settings.
    settings.ready = true;
    changed.fire();
    await settle();
    assert.equal(told.at(-1), 'folder');
  });

  test('is known as the editor opens, though the core told the page nothing', async () => {
    // The native launcher is in use, so the core tells it, not the page,
    // that the settings changed; and the window was never left.
    const stop = follow();
    await settle();
    settings.ready = true;
    await settle();
    assert.deepEqual(told, [null]);
    // The editor opens: the page follows afresh, and asks at once.
    stop();
    follow();
    await settle();
    assert.deepEqual(told, [null, 'folder']);
  });

  test('follows a change made while the page is open', async () => {
    settings.ready = true;
    follow();
    await settle();
    settings.saveResults = 'beside';
    changed.fire();
    await settle();
    assert.equal(told.at(-1), 'beside');
    // Back from Settings, which closed over the page.
    settings.saveResults = 'folder';
    back.fire();
    await settle();
    assert.equal(told.at(-1), 'folder');
  });

  test('an earlier answer that comes late says nothing', async () => {
    settings.ready = true;
    const answers: ((state: object) => void)[] = [];
    followSettingsSave(
      {
        get: () => new Promise((resolve) => answers.push(resolve)),
        onBack: back.on,
      },
      (save) => told.push(save),
    );
    back.fire();
    answers[1]({ saveResults: 'beside' });
    answers[0]({ saveResults: 'folder' });
    await settle();
    assert.deepEqual(told, ['beside']);
  });

  test('says nothing, and stops listening, once stopped', async () => {
    settings.ready = true;
    const stop = follow();
    stop();
    await settle();
    assert.deepEqual(told, []);
    assert.equal(changed.listeners.size, 0);
    assert.equal(back.listeners.size, 0);
  });

  test('is not known without a launcher, or for an answer that isn’t one', async () => {
    followSettingsSave({ onBack: back.on }, (save) => told.push(save));
    assert.deepEqual(told, [null]);
    for (const state of [null, 'folder', {}, { saveResults: 'Folder' }]) {
      assert.equal(settingsSaveOf(state), null);
    }
    assert.equal(settingsSaveOf({ saveResults: 'beside' }), 'beside');
  });
});
