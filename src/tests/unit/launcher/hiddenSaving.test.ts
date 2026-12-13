// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  experimentOn,
  experimentsOf,
  EXPERIMENTS,
} from '../../../main/experiments';
import {
  hiddenSaving,
  idleRelease,
  PILL_IDLE_MS,
  THROTTLE_AFTER_MS,
  type Timers,
} from '../../../main/launcher/screen/hiddenSaving';

/** A clock that moves only when told, with the timers waiting on it. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const waiting = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set: (run, ms) => {
      const id = next++;
      waiting.set(id, { at: now + ms, run });
      return id;
    },
    clear: (handle) => {
      waiting.delete(handle as number);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, timer] of waiting) {
      if (timer.at > now) continue;
      waiting.delete(id);
      timer.run();
    }
  };
  return { timers, advance, pending: () => waiting.size };
}

/** A hidden window's savings with what it did written down. */
function saving(options: { throttle: boolean; bare: boolean }) {
  const clock = fakeClock();
  const did: string[] = [];
  const control = hiddenSaving({
    ...options,
    setThrottling: (on) => did.push(on ? 'throttle' : 'unthrottle'),
    setMaterial: (on) => did.push(on ? 'material' : 'bare'),
    timers: clock.timers,
  });
  return { control, did, clock };
}

describe('which experiments are on', () => {
  test('a development build turns on what the variable names', () => {
    const { on, unknown } = experimentsOf(
      ' Throttle-Hidden , bare-hidden,,pill-on-demand ',
      false,
    );
    assert.deepEqual([...on].sort(), [...EXPERIMENTS].sort());
    assert.deepEqual(unknown, []);
  });

  test('each can be turned on alone', () => {
    for (const name of EXPERIMENTS) {
      assert.deepEqual([...experimentsOf(name, false).on], [name]);
    }
  });

  test('a packaged build ignores the variable', () => {
    const { on, unknown } = experimentsOf(EXPERIMENTS.join(','), true);
    assert.equal(on.size, 0);
    assert.deepEqual(unknown, []);
  });

  test('unset or empty, nothing is on', () => {
    assert.equal(experimentsOf(undefined, false).on.size, 0);
    assert.equal(experimentsOf('', false).on.size, 0);
    assert.equal(experimentsOf(' , ', false).on.size, 0);
  });

  test('unknown names are kept apart, and names match whole', () => {
    const { on, unknown } = experimentsOf('throttle,bare-hidden-x', false);
    assert.equal(on.size, 0);
    assert.deepEqual(unknown, ['throttle', 'bare-hidden-x']);
  });

  test('a value too long to be meant is not read', () => {
    const long = `bare-hidden,${'x'.repeat(300)}`;
    assert.equal(experimentsOf(long, false).on.size, 0);
  });

  test('a packaged app asks and finds every one off', () => {
    const env = { OFFLANE_EXPERIMENT: EXPERIMENTS.join(',') };
    for (const name of EXPERIMENTS) {
      assert.equal(experimentOn(name, true, env), false);
    }
  });
});

describe('a hidden panel throttled again after a while', () => {
  test('off, hiding and showing change nothing', () => {
    const { control, did, clock } = saving({ throttle: false, bare: false });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS * 10);
    control.showing();
    assert.deepEqual(did, []);
    assert.equal(clock.pending(), 0);
  });

  test('on, it is throttled 30 s after it hides, and not before', () => {
    const { control, did, clock } = saving({ throttle: true, bare: false });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS - 1);
    assert.deepEqual(did, []);
    clock.advance(1);
    assert.deepEqual(did, ['throttle']);
  });

  test('a show takes the throttle off before the page draws', () => {
    const { control, did, clock } = saving({ throttle: true, bare: false });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS);
    control.showing();
    assert.deepEqual(did, ['throttle', 'unthrottle']);
  });

  test('shown again within 30 s, it is never throttled', () => {
    const { control, did, clock } = saving({ throttle: true, bare: false });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS / 2);
    control.showing();
    clock.advance(THROTTLE_AFTER_MS * 2);
    assert.deepEqual(did, []);
    assert.equal(clock.pending(), 0);
  });

  test('hiding twice keeps the first wait', () => {
    const { control, did, clock } = saving({ throttle: true, bare: false });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS / 2);
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS / 2);
    assert.deepEqual(did, ['throttle']);
    assert.equal(clock.pending(), 0);
  });

  test('a window gone before its time is never touched again', () => {
    const { control, did, clock } = saving({ throttle: true, bare: true });
    control.hidden();
    control.end();
    clock.advance(THROTTLE_AFTER_MS);
    control.showing();
    control.hidden();
    assert.deepEqual(did, ['bare']);
    assert.equal(clock.pending(), 0);
  });
});

describe('a hidden panel without its material', () => {
  test('off, the material stays', () => {
    const { control, did } = saving({ throttle: true, bare: false });
    control.hidden();
    control.showing();
    assert.ok(!did.includes('bare'));
    assert.ok(!did.includes('material'));
  });

  test('on, it goes as it hides and comes back before it shows', () => {
    const { control, did } = saving({ throttle: false, bare: true });
    control.hidden();
    assert.deepEqual(did, ['bare']);
    control.showing();
    assert.deepEqual(did, ['bare', 'material']);
  });

  test('it is dropped and put back once each, however often told', () => {
    const { control, did } = saving({ throttle: false, bare: true });
    control.showing();
    control.hidden();
    control.hidden();
    control.showing();
    control.showing();
    assert.deepEqual(did, ['bare', 'material']);
  });

  test('with both on, a show takes both back', () => {
    const { control, did, clock } = saving({ throttle: true, bare: true });
    control.hidden();
    clock.advance(THROTTLE_AFTER_MS);
    control.showing();
    assert.deepEqual(did, ['bare', 'throttle', 'unthrottle', 'material']);
  });
});

describe('the pill let go of when unused', () => {
  const release = (on: boolean) => {
    const clock = fakeClock();
    let released = 0;
    const control = idleRelease({
      on,
      release: () => {
        released += 1;
      },
      timers: clock.timers,
    });
    return { control, clock, released: () => released };
  };

  test('off, it is never let go of', () => {
    const { control, clock, released } = release(false);
    control.idle();
    clock.advance(PILL_IDLE_MS * 10);
    assert.equal(released(), 0);
    assert.equal(clock.pending(), 0);
  });

  test('on, it is let go of 5 minutes after its last run, not before', () => {
    const { control, clock, released } = release(true);
    control.idle();
    clock.advance(PILL_IDLE_MS - 1);
    assert.equal(released(), 0);
    clock.advance(1);
    assert.equal(released(), 1);
  });

  test('a run in the meantime keeps it', () => {
    const { control, clock, released } = release(true);
    control.idle();
    clock.advance(PILL_IDLE_MS - 1);
    control.busy();
    clock.advance(PILL_IDLE_MS);
    assert.equal(released(), 0);
    control.idle();
    clock.advance(PILL_IDLE_MS);
    assert.equal(released(), 1);
  });

  test('idle again while waiting keeps the first wait', () => {
    const { control, clock, released } = release(true);
    control.idle();
    clock.advance(PILL_IDLE_MS / 2);
    control.idle();
    clock.advance(PILL_IDLE_MS / 2);
    assert.equal(released(), 1);
    assert.equal(clock.pending(), 0);
  });
});
