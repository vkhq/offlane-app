// SPDX-License-Identifier: GPL-3.0-or-later
// Closing the main window, and quitting, wait for what its page has yet to
// save to History, and never for long.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PageSaves } from '../../main/pageSaves';

const turn = () => new Promise((resolve) => setImmediate(resolve));

/** A window closing, or the app quitting: whether it was held. */
function closing() {
  const event = {
    held: false,
    preventDefault: () => {
      event.held = true;
    },
  };
  return event;
}

test('with nothing to save, nothing is held', async () => {
  const saves = new PageSaves();
  const event = closing();
  assert.equal(
    saves.hold(event, () => assert.fail('asked again')),
    false,
  );
  assert.equal(event.held, false);
  await saves.settled();
});

test('held until the page has saved, then asked for again, and let go', async () => {
  const saves = new PageSaves();
  saves.set(true);
  const event = closing();
  let again = 0;
  assert.equal(
    saves.hold(event, () => again++),
    true,
  );
  assert.equal(event.held, true);
  await turn();
  assert.equal(again, 0);
  saves.set(false);
  await turn();
  assert.equal(again, 1);
  assert.equal(
    saves.hold(closing(), () => again++),
    false,
  );
});

test('a quit asked for as the window waits to close isn’t lost', async () => {
  const saves = new PageSaves();
  saves.set(true);
  const asked: string[] = [];
  void saves.settled().then(() => asked.push('core'));
  saves.hold(closing(), () => asked.push('close'));
  saves.hold(closing(), () => asked.push('quit'));
  saves.set(false);
  await turn();
  assert.deepEqual(asked, ['core', 'close', 'quit']);
});

test('a page that never answers is waited for only so long, once', async () => {
  const saves = new PageSaves(20);
  saves.set(true);
  await saves.settled();
  assert.equal(
    saves.hold(closing(), () => {}),
    false,
  );
  // Heard from again, it is waited for again.
  saves.set(true);
  assert.equal(
    saves.hold(closing(), () => {}),
    true,
  );
});
