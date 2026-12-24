// SPDX-License-Identifier: GPL-3.0-or-later
// Closing the main window, and quitting, wait for what its page has yet to
// save to History, and never for long.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { PageSaves, followPage } from '../../main/pageSaves';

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

test('the page is asked to save once, as it is first waited for', () => {
  let asked = 0;
  const saves = new PageSaves(() => asked++);
  saves.hold(closing(), () => {});
  assert.equal(asked, 0);
  saves.set(true);
  saves.hold(closing(), () => {});
  saves.hold(closing(), () => {});
  assert.equal(asked, 1);
  saves.set(false);
});

test('a page that never answers is waited for only so long, once', async () => {
  const saves = new PageSaves(undefined, 20);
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

test('a page that only changes its own address is still waited for', () => {
  const saves = new PageSaves();
  const contents = new EventEmitter();
  followPage(contents, saves);
  // The first change starts a session, whose id goes into the address:
  // Chromium says it starts loading, and stops, though the page stays.
  saves.set(true);
  contents.emit('did-start-loading');
  contents.emit('did-navigate-in-page');
  contents.emit('did-stop-loading');
  assert.equal(
    saves.hold(closing(), () => {}),
    true,
  );
});

for (const gone of ['did-navigate', 'render-process-gone']) {
  test(`a page that is gone (${gone}) isn’t waited for`, () => {
    const saves = new PageSaves();
    const contents = new EventEmitter();
    followPage(contents, saves);
    saves.set(true);
    contents.emit(gone);
    assert.equal(
      saves.hold(closing(), () => assert.fail('asked again')),
      false,
    );
  });
}
