// SPDX-License-Identifier: GPL-3.0-or-later
// The Dock icon goes with the main window, but never from under a launcher
// in use: macOS takes the keyboard from the app with it, and the launcher
// would close.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dockDoes } from '../../main/dockIcon';

/** The app as macOS treats it: its icon going takes the keyboard, which
 *  hides an open launcher. */
function mac() {
  const state = { window: true, putAway: false, icon: true, launcher: false };
  const update = () => {
    const does = dockDoes({
      window: state.window,
      putAway: state.putAway,
      reachable: true,
      launcherInUse: state.launcher,
    });
    if (does === 'show') state.icon = true;
    if (does !== 'hide' || !state.icon) return;
    state.icon = false;
    state.launcher = false;
  };
  return { state, update };
}

test('a launcher opened as the window waits to close stays open', () => {
  const { state, update } = mac();
  // ⌘Q, with the page still saving: the window is held.
  state.putAway = true;
  update();
  state.launcher = true;
  // Saved: the window closes.
  state.window = false;
  update();
  assert.equal(state.launcher, true);
  // Put away, it takes the Dock icon with it.
  state.launcher = false;
  update();
  assert.equal(state.icon, false);
});

test('with nothing to save, the icon goes at once', () => {
  const { state, update } = mac();
  state.putAway = true;
  state.window = false;
  update();
  assert.equal(state.icon, false);
  // A launcher opened after that isn't touched.
  state.launcher = true;
  update();
  assert.equal(state.launcher, true);
});

test('the icon stays while there is a window, or no other way in', () => {
  const none = {
    window: false,
    putAway: false,
    reachable: false,
    launcherInUse: false,
  };
  assert.equal(dockDoes({ ...none, window: true, putAway: true }), 'show');
  assert.equal(dockDoes(none), 'show');
  assert.equal(dockDoes({ ...none, reachable: true }), 'hide');
});
