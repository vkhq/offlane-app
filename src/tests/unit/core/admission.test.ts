// SPDX-License-Identifier: GPL-3.0-or-later
// A core that keeps turning the app away: the count of turned-away tries,
// the watching of a client's sockets, and the app giving up rather than
// waiting for ever. The last is tried on a real Unix socket, against a core
// that closes every connection before letting it in, as a core left running
// from a replaced copy of Offlane does.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import net, { type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import type { ClientState, CoreClient } from 'offlane-core/client';
import {
  Admission,
  TURNED_AWAY_FAULTS,
  TURNED_AWAY_OVER_MS,
  TURNED_AWAY_TRIES,
  TURNED_AWAY_WAIT_MS,
  turnedAwayTooOften,
  watchAdmission,
} from '../../../main/core/admission';
import {
  CoreUnreachable,
  reachCore,
  reachCoreOrAsk,
} from '../../../main/core/connect';

/** A clock the test moves. */
const clock = () => {
  let at = 1_000_000;
  return {
    now: () => at,
    move: (ms: number) => {
      at += ms;
    },
  };
};

describe('turned away too often', () => {
  test('three tries over ten seconds, and not before', () => {
    assert.equal(TURNED_AWAY_TRIES, 3);
    assert.equal(TURNED_AWAY_OVER_MS, 10_000);
    assert.equal(turnedAwayTooOften(3, 10_000), true);
    assert.equal(turnedAwayTooOften(6, 20_000), true);
    // Many tries in a moment, as a core makes its secret, are not enough.
    assert.equal(turnedAwayTooOften(10, 9_999), false);
    // Nor two, however long apart.
    assert.equal(turnedAwayTooOften(2, 60_000), false);
  });

  test('only what says the core answered and didn’t let the app in', () => {
    for (const fault of ['refused', 'broken', 'busy'] as const) {
      assert.equal(TURNED_AWAY_FAULTS.has(fault), true, fault);
    }
    for (const fault of [
      'unreachable',
      'not-core',
      'timeout',
      'closed',
      'folder',
    ] as const) {
      assert.equal(TURNED_AWAY_FAULTS.has(fault), false, fault);
    }
  });
});

describe('the count', () => {
  test('gives up once, saying why, after three tries over ten seconds', () => {
    const time = clock();
    const lines: string[] = [];
    const admission = new Admission({
      gaveUp: (line) => lines.push(line),
      now: time.now,
    });
    // The core's client tries again every two seconds.
    for (let i = 0; i < 5; i += 1) {
      admission.turnedAway();
      time.move(2000);
    }
    assert.equal(admission.gaveUp, false);
    admission.turnedAway();
    assert.equal(admission.gaveUp, true);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /turned the app away 6 times in 10 s/);
    // Said once, and being let in afterwards changes nothing.
    admission.turnedAway();
    admission.admitted();
    assert.equal(admission.gaveUp, true);
    assert.equal(lines.length, 1);
  });

  test('being let in starts it again', () => {
    const time = clock();
    let gaveUp = 0;
    const admission = new Admission({
      gaveUp: () => (gaveUp += 1),
      now: time.now,
    });
    admission.turnedAway();
    time.move(6000);
    admission.turnedAway();
    admission.admitted();
    time.move(6000);
    admission.turnedAway();
    time.move(6000);
    admission.turnedAway();
    assert.equal(gaveUp, 0);
    time.move(6000);
    admission.turnedAway();
    assert.equal(gaveUp, 1);
  });
});

/** A socket as far as the watch uses it. */
const fakeSocket = () => new EventEmitter() as unknown as Socket;

/** A client as far as the watch follows it. */
const fakeClient = () => {
  const events = new EventEmitter();
  return {
    on: (name: 'state', listener: (state: ClientState) => void) =>
      events.on(name, listener),
    say: (state: ClientState) => events.emit('state', state),
  };
};

describe('watching a client’s connections', () => {
  const counted = () => {
    const seen: string[] = [];
    return {
      seen,
      watch: {
        turnedAway: () => seen.push('away'),
        admitted: () => seen.push('in'),
      },
    };
  };

  test('a socket closed before the client is let in is turned away', async () => {
    const { seen, watch } = counted();
    const verified: Socket[] = [];
    const watched = watchAdmission((socket) => {
      verified.push(socket);
      return true;
    }, watch);
    const first = fakeSocket();
    assert.equal(await watched.verifyServer(first), true);
    assert.deepEqual(verified, [first]);
    first.emit('close');
    assert.deepEqual(seen, ['away']);
  });

  test('the socket let in is not, when it closes later', async () => {
    const { seen, watch } = counted();
    const watched = watchAdmission(() => true, watch);
    const socket = fakeSocket();
    await watched.verifyServer(socket);
    const client = fakeClient();
    watched.follow(client);
    socket.emit('close');
    assert.deepEqual(seen, ['in']);
  });

  test('the client’s own tries again are counted, and its coming back too', async () => {
    const { seen, watch } = counted();
    const watched = watchAdmission(() => true, watch);
    const client = fakeClient();
    const first = fakeSocket();
    await watched.verifyServer(first);
    watched.follow(client);
    first.emit('close');
    client.say('reconnecting');
    // Turned away twice as the client tries again by itself...
    for (let i = 0; i < 2; i += 1) {
      const again = fakeSocket();
      await watched.verifyServer(again);
      again.emit('close');
    }
    // ...then let in.
    const last = fakeSocket();
    await watched.verifyServer(last);
    client.say('connected');
    last.emit('close');
    assert.deepEqual(seen, ['in', 'away', 'away', 'in']);
  });
});

/** A folder of our own for one test, reached through no link. */
const scratch = () =>
  realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-admission-')));

describe('a core that turns every connection away', () => {
  test('is counted on real sockets, and the app is never let in', async () => {
    const root = scratch();
    const run = path.join(root, 'run');
    mkdirSync(run, { mode: 0o700 });
    const file = path.join(run, 'core.sock');
    // Closes each connection before saying anything, as a core does to a
    // program whose signature it doesn't accept.
    let connections = 0;
    const server = net.createServer((socket) => {
      connections += 1;
      socket.on('error', () => {});
      socket.destroy();
    });
    await new Promise<void>((done) => server.listen(file, () => done()));
    try {
      let away = 0;
      let admitted = 0;
      await assert.rejects(
        reachCore({
          file,
          uid: process.getuid?.() ?? 0,
          packaged: true,
          version: '2.0.0',
          start: () => assert.fail('started a core'),
          verifyServer: () => true,
          appSecret: async () => null,
          withinMs: 1000,
          admission: {
            turnedAway: () => (away += 1),
            admitted: () => (admitted += 1),
          },
        }),
        (error: unknown) =>
          error instanceof CoreUnreachable &&
          TURNED_AWAY_FAULTS.has(error.fault),
      );
      // The close comes a moment after the try gives up.
      for (let i = 0; i < 50 && away < connections; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(connections >= 1);
      assert.equal(away, connections);
      assert.equal(admitted, 0);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('reaching the core as the app starts, turned away', () => {
  test('tries again after a wait, unasked, until the app gives up', async () => {
    const time = clock();
    const admission = new Admission({ gaveUp: () => {}, now: time.now });
    const waits: number[] = [];
    let tries = 0;
    let asked = 0;
    const reached = await reachCoreOrAsk(
      async () => {
        tries += 1;
        admission.turnedAway();
        throw new CoreUnreachable('broken');
      },
      async () => {
        asked += 1;
        return 'retry';
      },
      '/l',
      admission,
      async (ms) => {
        waits.push(ms);
        time.move(ms);
      },
    );
    assert.equal(reached, null);
    assert.equal(asked, 0);
    assert.equal(admission.gaveUp, true);
    // Three tries, five seconds apart: ten seconds in all.
    assert.equal(tries, 3);
    assert.deepEqual(waits, [TURNED_AWAY_WAIT_MS, TURNED_AWAY_WAIT_MS]);
  });

  test('let in on a later try, it carries on', async () => {
    const client = {} as CoreClient;
    const admission = new Admission({ gaveUp: () => {} });
    let tries = 0;
    const reached = await reachCoreOrAsk(
      async () => {
        tries += 1;
        if (tries < 2) throw new CoreUnreachable('refused');
        return client;
      },
      async () => 'quit',
      '/l',
      admission,
      async () => {},
    );
    assert.equal(reached, client);
    assert.equal(tries, 2);
  });

  test('anything else is still asked about', async () => {
    const admission = new Admission({ gaveUp: () => {} });
    let asked = 0;
    const reached = await reachCoreOrAsk(
      async () => {
        throw new CoreUnreachable('not-core');
      },
      async () => {
        asked += 1;
        return 'quit';
      },
      '/l',
      admission,
      async () => assert.fail('waited'),
    );
    assert.equal(reached, null);
    assert.equal(asked, 1);
  });
});
