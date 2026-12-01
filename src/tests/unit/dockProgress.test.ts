import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  DockProgress,
  type DockWindow,
  dockValue,
  underWay,
} from '../../main/dockProgress';

describe('the Dock’s bar', () => {
  test('the mean of what is under way; one that can’t tell counts as not begun', () => {
    assert.equal(dockValue([]), -1);
    assert.equal(dockValue([{ progress: 50 }]), 0.5);
    assert.equal(dockValue([{ progress: 50 }, { progress: null }]), 0.25);
    assert.equal(dockValue([{ progress: null }]), 0);
    assert.equal(dockValue([{ progress: 150 }, { progress: -5 }]), 0.5);
  });

  test('tool jobs and downloads under way; not those done, paused or failed', () => {
    assert.deepEqual(
      underWay(
        [
          { status: 'running', progress: 40 },
          { status: 'queued', progress: null },
          { status: 'done', progress: 100 },
          { status: 'cancelled', progress: null },
        ],
        [
          { status: 'downloading', progress: { percent: 20 } },
          { status: 'queued' },
          { status: 'paused', progress: { percent: 70 } },
          { status: 'completed', progress: { percent: 100 } },
        ],
      ),
      [
        { progress: 40 },
        { progress: null },
        { progress: 20 },
        { progress: null },
      ],
    );
  });

  /** A window that notes what it was set to, and a clock moved by hand. */
  function dock(window: Partial<DockWindow> | null = {}) {
    const set: number[] = [];
    const state = { destroyed: false };
    const timers: { at: number; fn: () => void }[] = [];
    const time = { now: 0 };
    const progress = new DockProgress(
      () =>
        window && {
          setProgressBar: (value) => set.push(value),
          isDestroyed: () => state.destroyed,
          ...window,
        },
      {
        now: () => time.now,
        set: (fn, ms) => {
          const timer = { at: time.now + ms, fn };
          timers.push(timer);
          return timer;
        },
        clear: (timer) => {
          const at = timers.indexOf(timer as (typeof timers)[0]);
          if (at !== -1) timers.splice(at, 1);
        },
      },
    );
    const tick = (ms: number) => {
      time.now += ms;
      for (const timer of timers.filter(({ at }) => at <= time.now)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.fn();
      }
    };
    return { progress, set, state, tick };
  }

  test('at most twice a second; cleared at once after the last', () => {
    const { progress, set, tick } = dock();
    for (let at = 0; at <= 100; at += 10) {
      progress.update([{ progress: at }]);
      tick(100);
    }
    // A second of progress, told every 100 ms: set at once, then as it
    // stood each half second.
    assert.deepEqual(set, [0, 0.4, 0.9]);
    // The last ended: cleared at once, and what was waiting is dropped.
    progress.update([]);
    assert.deepEqual(set, [0, 0.4, 0.9, -1]);
    tick(1000);
    progress.update([]);
    assert.equal(set.length, 4);
  });

  test('never on a destroyed window; set again when it shows', () => {
    const { progress, set, state } = dock();
    progress.update([{ progress: 30 }]);
    progress.windowShown();
    assert.deepEqual(set, [0.3, 0.3]);
    state.destroyed = true;
    progress.update([]);
    progress.windowClosing();
    assert.deepEqual(set, [0.3, 0.3]);
  });

  test('cleared as the window closes, whatever is under way', () => {
    const { progress, set, tick } = dock();
    progress.update([{ progress: 30 }]);
    progress.windowClosing();
    assert.deepEqual(set, [0.3, -1]);
    // Kept open after all: the next step of progress shows again.
    tick(1000);
    progress.update([{ progress: 40 }]);
    assert.deepEqual(set, [0.3, -1, 0.4]);
  });

  test('a window that reopens is cleared, though nothing changed', () => {
    const { progress, set } = dock();
    progress.update([]);
    progress.windowShown();
    assert.deepEqual(set, [-1, -1]);
  });

  test('no main window: nothing', () => {
    const { progress, set } = dock(null);
    progress.update([{ progress: 30 }]);
    progress.windowShown();
    assert.deepEqual(set, []);
  });
});
