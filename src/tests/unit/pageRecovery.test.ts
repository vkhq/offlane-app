// SPDX-License-Identifier: GPL-3.0-or-later
// A window whose page's process has ended has its page loaded again: soon,
// then later and later while it keeps ending, or at once when asked for.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';

import {
  endPageRecovery,
  recoverPage,
  RECOVERED_AFTER_MS,
  RECOVERY_WAITS_MS,
} from '../../main/pageRecovery';

/** A window that counts its page's loads, and can lose its process. */
function fakeWindow() {
  let destroyed = false;
  let loads = 0;
  const webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => destroyed,
    reload: () => void (loads += 1),
  });
  const window = Object.assign(new EventEmitter(), {
    webContents,
    isDestroyed: () => destroyed,
  });
  return {
    window: window as unknown as Parameters<typeof recoverPage>[0],
    loads: () => loads,
    lose: (reason = 'oom') =>
      webContents.emit('render-process-gone', {}, { reason, exitCode: 9 }),
    close: () => {
      destroyed = true;
      window.emit('closed');
    },
  };
}

describe('a page whose process has ended', () => {
  let now = 0;
  const pass = (ms: number) => {
    now += ms;
    mock.timers.tick(ms);
  };
  const options = (gone?: () => void) => ({
    label: 'test',
    clock: () => now,
    log: () => {},
    ...(gone && { gone }),
  });

  beforeEach(() => {
    now = 1_000_000;
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  afterEach(() => {
    endPageRecovery(false);
    mock.timers.reset();
  });

  test('is loaded again soon, its window told first', () => {
    const fake = fakeWindow();
    const seen: number[] = [];
    recoverPage(
      fake.window,
      options(() => seen.push(fake.loads())),
    );
    fake.lose();
    assert.deepEqual(seen, [0]);
    assert.equal(fake.loads(), 0);
    pass(RECOVERY_WAITS_MS[0]);
    assert.equal(fake.loads(), 1);
  });

  test('is waited for longer each time it ends again, and never given up', () => {
    const fake = fakeWindow();
    recoverPage(fake.window, options());
    const waits = [...RECOVERY_WAITS_MS, RECOVERY_WAITS_MS.at(-1)!];
    for (const [at, wait] of waits.entries()) {
      fake.lose('crashed');
      pass(wait - 1);
      assert.equal(fake.loads(), at);
      pass(1);
      assert.equal(fake.loads(), at + 1);
    }
  });

  test('starts over once it has run well for a while', () => {
    const fake = fakeWindow();
    recoverPage(fake.window, options());
    fake.lose();
    pass(RECOVERY_WAITS_MS[0]);
    fake.lose();
    pass(RECOVERY_WAITS_MS[1]);
    assert.equal(fake.loads(), 2);
    pass(RECOVERED_AFTER_MS);
    fake.lose();
    pass(RECOVERY_WAITS_MS[0]);
    assert.equal(fake.loads(), 3);
  });

  test('is loaded at once when its window is asked for, and only once', () => {
    const fake = fakeWindow();
    const recovery = recoverPage(fake.window, options());
    assert.equal(recovery.now(), false);
    fake.lose();
    assert.equal(recovery.now(), true);
    assert.equal(fake.loads(), 1);
    assert.equal(recovery.now(), false);
    pass(RECOVERY_WAITS_MS[0]);
    assert.equal(fake.loads(), 1);
  });

  test('is left alone where it ended as it should, or its window closed', () => {
    const fake = fakeWindow();
    let told = 0;
    recoverPage(
      fake.window,
      options(() => (told += 1)),
    );
    fake.lose('clean-exit');
    pass(RECOVERY_WAITS_MS[0]);
    assert.equal(told, 0);
    fake.lose();
    fake.close();
    pass(RECOVERED_AFTER_MS);
    fake.lose();
    assert.equal(fake.loads(), 0);
    assert.equal(told, 1);
  });

  test('is left alone once the app is quitting, even while it waited', () => {
    const before = fakeWindow();
    const after = fakeWindow();
    recoverPage(before.window, options());
    const recovery = recoverPage(after.window, options());
    before.lose('killed');
    endPageRecovery();
    after.lose('killed');
    assert.equal(recovery.now(), false);
    pass(RECOVERED_AFTER_MS);
    assert.equal(before.loads(), 0);
    assert.equal(after.loads(), 0);
  });
});
