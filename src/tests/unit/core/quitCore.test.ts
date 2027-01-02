// SPDX-License-Identifier: GPL-3.0-or-later
// Asking the core to quit at any moment, and knowing when it has gone, over
// a fake core and a clock that moves only as it is waited on. The same over
// a real core's process is in worstMoments.test.ts.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CoreCallError } from 'offlane-core/client';
import { STARTING_MS } from '../../../main/core/lifecycle';
import {
  ASK_WITHIN_MS,
  CoreQuitter,
  type CoreQuitterDeps,
  GONE_WITHIN_MS,
  pidOf,
  type QuitLink,
} from '../../../main/core/quitCore';

const PID = 4242;

/** A connection that answers as `quit` does, noting what it was asked. */
function link(asked: string[], quit: () => Promise<unknown>) {
  let closed = 0;
  const call = (async (method: string, params?: unknown) => {
    asked.push(params ? `${method} ${JSON.stringify(params)}` : method);
    return method === 'core.status' ? { pid: PID } : quit();
  }) as QuitLink['call'];
  return {
    call,
    close: () => void (closed += 1),
    get closed() {
      return closed;
    },
  };
}

/** A quitter whose waits take no time, but are counted. */
function quitterOf(over: Partial<CoreQuitterDeps>) {
  let time = 0;
  const quitter = new CoreQuitter({
    joined: () => null,
    reach: async () => {
      throw new Error('nothing there');
    },
    running: async () => false,
    alive: () => false,
    now: () => time,
    sleep: async (ms) => void (time += ms),
    ...over,
  });
  return { quitter, time: () => time };
}

describe('asking the core to quit', () => {
  test('on the app’s own connection while it has one', async () => {
    const asked: string[] = [];
    const own = link(asked, async () => ({ stopped: true }));
    const { quitter } = quitterOf({
      joined: () => own,
      reach: async () => assert.fail('reached the core again'),
    });
    assert.deepEqual(await quitter.ask(false), { stopped: true });
    assert.deepEqual(asked, ['core.status', 'core.quit {"force":false}']);
    // The app's own stays open: on Cancel nothing has changed.
    assert.equal(own.closed, 0);
  });

  test('while it is starting, it is waited for, asked, and let go of', async () => {
    const asked: string[] = [];
    const made = link(asked, async () => ({ stopped: true }));
    let tries = 0;
    const { quitter } = quitterOf({
      reach: async () => {
        tries += 1;
        if (tries < 4) throw new Error('not yet');
        return made;
      },
    });
    assert.deepEqual(await quitter.ask(true), { stopped: true });
    assert.equal(tries, 4);
    assert.equal(asked.at(-1), 'core.quit {"force":true}');
    assert.equal(made.closed, 1);
  });

  test('one that can’t be reached is given up on at the limit', async () => {
    const { quitter, time } = quitterOf({});
    await assert.rejects(quitter.ask(false), /nothing there/);
    assert.equal(time(), ASK_WITHIN_MS);
  });

  test('one that never answers is given up on, and a late connection closed', async () => {
    const never = () => new Promise<never>(() => {});
    const own = link([], never);
    const real = { now: Date.now, sleep: undefined, askWithinMs: 60 };
    const joined = quitterOf({ ...real, joined: () => own, alive: () => true });
    await assert.rejects(joined.quitter.ask(false), /in time/);

    const late = link([], never);
    const reaching = quitterOf({
      ...real,
      reach: () =>
        new Promise((resolve) => setTimeout(() => resolve(late), 120)),
    });
    await assert.rejects(reaching.quitter.ask(false), /in time/);
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(late.closed, 1);
  });

  test('one lost as it was asked is asked again where it comes back', async () => {
    const asked: string[] = [];
    let calls = 0;
    const own = link(asked, async () => {
      calls += 1;
      if (calls === 1) throw new CoreCallError('restarted');
      return { stopped: true };
    });
    const { quitter } = quitterOf({ joined: () => own });
    assert.deepEqual(await quitter.ask(false), { stopped: true });
    assert.equal(calls, 2);
  });

  test('one lost for good counts as stopped, once a new one has had its time to show', async () => {
    let there = true;
    const own = link([], async () => {
      there = false;
      throw new CoreCallError('restarted');
    });
    const { quitter, time } = quitterOf({
      joined: () => (there ? own : null),
    });
    assert.deepEqual(await quitter.ask(false), { stopped: true });
    assert.equal(time(), ASK_WITHIN_MS);
  });

  test('one launchd has just started ends by itself before the running one is told', async () => {
    // Told before, the running one would be gone as the second looks for
    // it, and the second would stay.
    for (const [startedAt, askedAt] of [
      [0, STARTING_MS],
      [null, 0],
      [-STARTING_MS, 0],
      // Noted before the clock was set back.
      [60_000, STARTING_MS],
    ] as const) {
      let told = -1;
      const own = link([], async () => {
        told = made.time();
        return { stopped: true };
      });
      const made = quitterOf({
        joined: () => own,
        launchdStartedAt: () => startedAt,
      });
      assert.deepEqual(await made.quitter.ask(false), { stopped: true });
      assert.equal(told, askedAt);
    }
  });

  test('the core’s own refusal is its answer, not asked for again', async () => {
    let calls = 0;
    const own = link([], async () => {
      calls += 1;
      throw new CoreCallError('core');
    });
    const { quitter } = quitterOf({ joined: () => own });
    await assert.rejects(quitter.ask(false), CoreCallError);
    assert.equal(calls, 1);
  });
});

describe('the core’s process having gone', () => {
  const own = link([], async () => ({ stopped: true }));

  test('is waited for, and known only once it has ended', async () => {
    let looks = 0;
    const { quitter } = quitterOf({
      joined: () => own,
      alive: (pid) => {
        assert.equal(pid, PID);
        looks += 1;
        return looks < 5;
      },
    });
    await quitter.ask(false);
    assert.equal(await quitter.gone(), true);
    assert.equal(looks, 5);
  });

  test('is false at the limit, and while another core has taken its place', async () => {
    const stays = quitterOf({ joined: () => own, alive: () => true });
    await stays.quitter.ask(false);
    assert.equal(await stays.quitter.gone(), false);
    assert.equal(stays.time(), GONE_WITHIN_MS);

    const replaced = quitterOf({
      joined: () => own,
      running: async () => true,
    });
    await replaced.quitter.ask(false);
    assert.equal(await replaced.quitter.gone(), false);
  });

  test('is false when which process it was isn’t known', async () => {
    assert.equal(await quitterOf({}).quitter.gone(), false);
    for (const odd of [null, {}, { pid: '12' }, { pid: 1 }, { pid: 1.5 }]) {
      assert.equal(pidOf(odd), null);
    }
  });
});
