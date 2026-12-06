// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Privacy and the question about sharing anonymous usage data:
// when and where the question is put, what each answer does, and that
// turning sharing off leaves no event on the page.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { UsageSent, UsageState } from 'offlane-core/shared/usage/api';
import {
  askPlace,
  type AskStage,
  createSharing,
  shouldAsk,
  shownEvents,
} from '../../renderer/settings/privacy/sharing';
import {
  ASK_TEXT,
  emptyWords,
  NOT_AVAILABLE,
  sentLine,
  sentTime,
  SHARING_NOTE,
  waitingWords,
} from '../../renderer/settings/privacy/words';
import type { UsageApi } from '../../shared/usage';

const fresh: UsageState = {
  available: true,
  on: false,
  asked: false,
  queued: 0,
  lastSent: null,
};

const sent: UsageSent[] = [
  { name: 'usage_on', params: {}, face: 'window', at: 1_700_000_000_000 },
  {
    name: 'tool_run',
    params: {
      tool_id: 'compress-video',
      source: 'window',
      outcome: 'done',
      duration: '1-5s',
    },
    face: 'core',
    at: 1_700_000_060_000,
  },
];

/** Lets what was promised settle. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

/**
 * Main and the core, as the page meets them. Turning on does not mark the
 * question answered unless `onMarksAsked`, so the page is shown not to
 * lean on that.
 */
function fakeApi(start: UsageState, { onMarksAsked = false } = {}) {
  let state = { ...start };
  let events: UsageSent[] = [];
  const calls: string[] = [];
  const listeners = new Set<(state: UsageState) => void>();
  /** A fetch of events held back until the test lets it go. */
  let held: (() => void) | null = null;
  let hold = false;
  let failing = false;

  const api: UsageApi = {
    state: async () => {
      calls.push('state');
      return { ...state };
    },
    set: async (on) => {
      calls.push(`set:${on}`);
      if (failing) throw new Error('The background part is away.');
      state = { ...state, on, ...(onMarksAsked && on && { asked: true }) };
      if (on) events = [sent[0]];
      else {
        events = [];
        state = { ...state, queued: 0 };
      }
      return { ...state };
    },
    asked: async () => {
      calls.push('asked');
      if (failing) throw new Error('The background part is away.');
      state = { ...state, asked: true };
      return { ...state };
    },
    track: (name) => {
      calls.push(`track:${name}`);
    },
    recent: () => {
      calls.push('recent');
      const answer = [...events];
      if (!hold) return Promise.resolve(answer);
      return new Promise((resolve) => {
        held = () => resolve(answer);
      });
    },
    onState: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    api,
    calls,
    state: () => state,
    /** The core tells of a change, as its topic does. */
    tell(patch: Partial<UsageState>, list?: UsageSent[]) {
      state = { ...state, ...patch };
      if (list) events = list;
      listeners.forEach((listener) => listener({ ...state }));
    },
    holdRecent() {
      hold = true;
    },
    releaseRecent() {
      hold = false;
      held?.();
      held = null;
    },
    fail(now: boolean) {
      failing = now;
    },
  };
}

/** A store someone is reading, with main's first answer in. */
async function opened(start: UsageState, options?: { onMarksAsked: boolean }) {
  const fake = fakeApi(start, options);
  const store = createSharing(fake.api);
  store.subscribe(() => {});
  await settle();
  return { ...fake, store };
}

describe('whether the question is put', () => {
  test('to someone who has not answered, in a build that can share', () => {
    assert.equal(shouldAsk(fresh), true);
  });

  test('never before main has said how sharing stands', () => {
    assert.equal(shouldAsk(null), false);
  });

  test('never again once answered, either way', () => {
    assert.equal(shouldAsk({ ...fresh, asked: true }), false);
    assert.equal(shouldAsk({ ...fresh, asked: true, on: true }), false);
    assert.equal(shouldAsk({ ...fresh, on: true }), false);
  });

  test('never in a build with nowhere to send to, such as a test run', () => {
    assert.equal(shouldAsk({ ...fresh, available: false }), false);
    for (const stage of ['unknown', 'toolkits', 'step', 'home'] as const) {
      assert.equal(askPlace({ ...fresh, available: false }, stage), 'none');
    }
  });
});

describe('where the question is put', () => {
  const places: [AskStage, ReturnType<typeof askPlace>][] = [
    ['unknown', 'none'],
    ['toolkits', 'none'],
    ['step', 'step'],
    ['home', 'home'],
  ];
  for (const [stage, place] of places) {
    test(`${stage}: ${place}`, () => {
      assert.equal(askPlace(fresh, stage), place);
      // Answered, it shows nowhere, whatever the stage.
      assert.equal(askPlace({ ...fresh, asked: true }, stage), 'none');
    });
  }

  test('a new install is asked after its toolkits, not on Home', async () => {
    const { store } = await opened(fresh);
    const place = () => askPlace(store.get().state, store.get().stage);
    assert.equal(place(), 'none');
    store.launched(true);
    assert.equal(place(), 'none');
    // Closing the toolkits' screen marks the install as set up, which is
    // told again: it must not move the question to Home.
    store.toolkitsChosen();
    store.launched(false);
    assert.equal(place(), 'step');
  });

  test('an install set up before is asked on Home', async () => {
    const { store } = await opened(fresh);
    store.launched(false);
    store.toolkitsChosen();
    assert.equal(askPlace(store.get().state, store.get().stage), 'home');
  });
});

describe('answering the question', () => {
  test('Not Now marks it answered and leaves sharing off', async () => {
    const { store, calls, state } = await opened(fresh);
    store.launched(false);
    await store.answer(false);
    assert.deepEqual(
      calls.filter((call) => call !== 'state'),
      ['asked'],
    );
    assert.equal(state().asked, true);
    assert.equal(state().on, false);
    assert.equal(store.get().state?.on, false);
    assert.equal(askPlace(store.get().state, store.get().stage), 'none');
  });

  test('Share Usage Data turns sharing on and marks it answered', async () => {
    const { store, state } = await opened(fresh, { onMarksAsked: true });
    store.launched(false);
    await store.answer(true);
    assert.equal(state().on, true);
    assert.equal(state().asked, true);
    assert.equal(askPlace(store.get().state, store.get().stage), 'none');
  });

  test('Share Usage Data marks it answered even if turning on alone does not', async () => {
    const { store, calls, state } = await opened(fresh);
    await store.answer(true);
    assert.deepEqual(
      calls.filter((call) => call !== 'state'),
      ['set:true', 'asked'],
    );
    assert.equal(state().on, true);
    assert.equal(state().asked, true);
    assert.equal(shouldAsk(store.get().state), false);
  });

  test('it is shown once: a later launch does not ask again', async () => {
    const first = await opened(fresh);
    first.store.launched(false);
    await first.store.answer(false);
    // The next launch reads the core's answer afresh.
    const next = createSharing(first.api);
    next.subscribe(() => {});
    await settle();
    next.launched(false);
    assert.equal(askPlace(next.get().state, next.get().stage), 'none');
  });

  test('an answer that could not be kept changes nothing and is asked again', async () => {
    const { store, fail, state } = await opened(fresh);
    store.launched(false);
    fail(true);
    await assert.rejects(store.answer(true));
    await assert.rejects(store.answer(false));
    assert.equal(state().on, false);
    assert.equal(askPlace(store.get().state, store.get().stage), 'home');
  });

  test('the question itself reports nothing', async () => {
    const { store, calls } = await opened(fresh);
    store.launched(true);
    store.toolkitsChosen();
    await store.answer(false);
    assert.equal(
      calls.some((call) => call.startsWith('track')),
      false,
    );
  });
});

describe('Recent Events', () => {
  const on: UsageState = { ...fresh, on: true, asked: true };

  test('are fetched only while the pane shows and sharing is on', async () => {
    const off = await opened({ ...fresh, asked: true });
    const stopOff = off.store.watchRecent();
    await settle();
    assert.equal(off.calls.includes('recent'), false);
    stopOff();

    const { store, calls, tell } = await opened(on);
    assert.equal(calls.includes('recent'), false);
    tell({ lastSent: 5 }, sent);
    await settle();
    assert.equal(calls.includes('recent'), false);
    assert.deepEqual(store.get().recent, []);

    store.watchRecent();
    await settle();
    assert.deepEqual(store.get().recent, sent);
  });

  test('follow each sending while the pane shows', async () => {
    const { store, tell } = await opened(on);
    store.watchRecent();
    await settle();
    assert.deepEqual(store.get().recent, []);
    tell({ lastSent: 9, queued: 0 }, sent);
    await settle();
    assert.deepEqual(store.get().recent, sent);
  });

  test('switching off empties them at once', async () => {
    const { store, tell, api } = await opened(on);
    store.watchRecent();
    tell({ lastSent: 9 }, sent);
    await settle();
    assert.equal(store.get().recent.length, 2);

    // Before main has answered, they are already gone.
    const turning = store.set(false);
    assert.deepEqual(store.get().recent, []);
    await turning;
    await settle();
    assert.deepEqual(store.get().recent, []);
    assert.equal(store.get().state?.on, false);
    assert.deepEqual(await api.recent(), []);
  });

  test('a fetch answered after switching off is dropped', async () => {
    const { store, tell, holdRecent, releaseRecent } = await opened(on);
    store.watchRecent();
    await settle();
    holdRecent();
    tell({ lastSent: 9 }, sent);
    await settle();
    // The fetch is under way, holding the old events, when it is turned off.
    await store.set(false);
    releaseRecent();
    await settle();
    assert.deepEqual(store.get().recent, []);
  });

  test('switched off from elsewhere, they go too', async () => {
    const { store, tell } = await opened(on);
    store.watchRecent();
    tell({ lastSent: 9 }, sent);
    await settle();
    assert.equal(store.get().recent.length, 2);
    tell({ on: false, queued: 0, lastSent: null }, []);
    assert.deepEqual(store.get().recent, []);
  });

  test('are forgotten when the pane closes', async () => {
    const { store, tell, holdRecent, releaseRecent } = await opened(on);
    const stop = store.watchRecent();
    tell({ lastSent: 9 }, sent);
    await settle();
    assert.equal(store.get().recent.length, 2);
    holdRecent();
    tell({ lastSent: 10 });
    stop();
    assert.deepEqual(store.get().recent, []);
    releaseRecent();
    await settle();
    assert.deepEqual(store.get().recent, []);
  });

  test('a switching off that failed leaves them out until fetched again', async () => {
    const { store, tell, fail } = await opened(on);
    store.watchRecent();
    tell({ lastSent: 9 }, sent);
    await settle();
    fail(true);
    const turning = store.set(false);
    assert.deepEqual(store.get().recent, []);
    await assert.rejects(turning);
    // Sharing is still on, so the list is what the core still holds.
    await settle();
    assert.equal(store.get().state?.on, true);
    assert.deepEqual(store.get().recent, sent);
  });

  test('none are shown while sharing is off, whatever was fetched', () => {
    assert.deepEqual(shownEvents({ ...on, on: false }, sent), []);
    assert.deepEqual(shownEvents(null, sent), []);
    assert.deepEqual(shownEvents(on, sent), sent);
  });
});

describe('the words', () => {
  test('the question and the note say what is and is not sent', () => {
    assert.equal(
      ASK_TEXT,
      'Help improve Offlane by sharing anonymous usage data? Only what you do in Offlane is counted, never your files, names or what you type.',
    );
    assert.match(SHARING_NOTE, /Never your files, names or what you type\./);
    assert.equal(NOT_AVAILABLE, 'Not available in this build.');
  });

  test('an event is shown as it was sent', () => {
    assert.deepEqual(sentLine(sent[0]), {
      name: 'usage_on',
      details: 'face: window',
    });
    assert.deepEqual(sentLine(sent[1]), {
      name: 'tool_run',
      details:
        'face: core · tool_id: compress-video · source: window · outcome: done · duration: 1-5s',
    });
  });

  test('when it was sent', () => {
    const now = new Date(2026, 11, 6, 12, 0).getTime();
    const at = (...parts: [number, number, number, number, number]) =>
      new Date(...parts).getTime();
    assert.equal(sentTime(at(2026, 11, 6, 10, 42), now, 'en-GB'), '10:42');
    assert.equal(
      sentTime(at(2026, 11, 5, 18, 5), now, 'en-GB'),
      'Yesterday, 18:05',
    );
    assert.equal(
      sentTime(at(2026, 11, 3, 18, 5), now, 'en-GB'),
      '3 Dec, 18:05',
    );
    assert.equal(
      sentTime(at(2025, 11, 3, 18, 5), now, 'en-GB'),
      '3 Dec 2025, 18:05',
    );
  });

  test('how many wait, and the empty list', () => {
    const on = { ...fresh, on: true, asked: true };
    assert.equal(waitingWords(fresh), '');
    assert.equal(waitingWords(on), 'Nothing waiting to be sent');
    assert.equal(
      waitingWords({ ...on, queued: 1 }),
      '1 event waiting to be sent',
    );
    assert.equal(
      waitingWords({ ...on, queued: 12 }),
      '12 events waiting to be sent',
    );
    assert.equal(emptyWords(fresh), 'Nothing is sent while sharing is off.');
    assert.equal(emptyWords(on), 'Nothing has been sent yet.');
  });
});
