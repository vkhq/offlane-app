import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MAX_PAD_TEXT_BYTES } from 'offlane-core/shared/launcher/pad';
import {
  SAVE_AT_MOST_MS,
  SAVE_PAUSE_MS,
  type SavedPage,
  Saver,
  type SaveState,
} from '../../../shared/pad/autosave';

const ID = 'a'.repeat(32);

/** A Saver on a fake clock, with the core's calls noted and answered as
 *  `answer` says. */
function harness(
  page: SavedPage = { id: ID, updated: 100, text: 'start' },
  answer: {
    create?: (text: string) => Promise<{ id: string; updated: number }>;
    update?: (
      id: string,
      text: string,
      updated: number,
    ) => Promise<{ updated: number }>;
  } = {},
) {
  let now = 0;
  let timers: { at: number; fn: () => void }[] = [];
  let text = page.text;
  const calls: string[] = [];
  const states: SaveState['kind'][] = [];
  let stamp = page.updated;
  const saver = new Saver(
    {
      create:
        answer.create ??
        (async (written) => {
          calls.push(`create ${written}`);
          return { id: ID, updated: ++stamp };
        }),
      update:
        answer.update ??
        (async (id, written, updated) => {
          calls.push(`update ${written} @${updated}`);
          return { updated: ++stamp };
        }),
      read: () => text,
      later: (fn, ms) => {
        const timer = { at: now + ms, fn };
        timers.push(timer);
        return () => {
          timers = timers.filter((one) => one !== timer);
        };
      },
      now: () => now,
      onState: (state) => states.push(state.kind),
    },
    page,
  );
  /** Lets `ms` pass, running each timer due, and what it set going. */
  const pass = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = timers
        .filter((timer) => timer.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
      await settle();
    }
    now = until;
    await settle();
  };
  return {
    saver,
    calls,
    states,
    pass,
    type(next: string) {
      text = next;
      saver.changed();
    },
    get timers() {
      return timers.length;
    },
  };
}

/** Lets promises already resolved run on. */
const settle = async () => {
  for (let at = 0; at < 10; at++) await Promise.resolve();
};

describe('saving as the page is written', () => {
  test('saves once typing pauses, not at each key', async () => {
    const h = harness();
    h.type('s');
    await h.pass(SAVE_PAUSE_MS / 2);
    h.type('st');
    await h.pass(SAVE_PAUSE_MS / 2);
    h.type('sta');
    assert.deepEqual(h.calls, []);
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, ['update sta @100']);
    assert.equal(h.saver.pending, false);
    assert.equal(h.states.at(-1), 'saved');
  });

  test('saves at the latest a few seconds after the first change, however long typing goes on', async () => {
    const h = harness();
    let typed = '';
    for (let at = 0; at < SAVE_AT_MOST_MS / 100; at++) {
      typed += 'x';
      h.type(typed);
      await h.pass(100);
    }
    assert.equal(h.calls.length, 1);
    assert.match(h.calls[0], /^update x+ @100$/);
  });

  test('saves with when the page was last saved, so nothing written elsewhere is lost', async () => {
    const h = harness();
    h.type('one');
    await h.pass(SAVE_PAUSE_MS);
    h.type('two');
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, ['update one @100', 'update two @101']);
    assert.equal(h.saver.updated, 102);
  });

  test('what changes while a save is under way is saved after it', async () => {
    let finish: (() => void) | null = null;
    const updates: string[] = [];
    const h = harness(undefined, {
      update: (_id, text) => {
        updates.push(text);
        return new Promise((resolve) => {
          finish = () => resolve({ updated: 200 + updates.length });
        });
      },
    });
    h.type('first');
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(updates, ['first']);
    h.type('second');
    await h.pass(SAVE_PAUSE_MS);
    // One at a time: the second waits for the first.
    assert.deepEqual(updates, ['first']);
    finish!();
    await h.pass(0);
    assert.deepEqual(updates, ['first', 'second']);
    finish!();
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(updates, ['first', 'second']);
    assert.equal(h.saver.pending, false);
  });

  test('nothing is saved when the text is back as it was', async () => {
    const h = harness();
    h.type('started');
    h.type('start');
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, []);
    assert.equal(h.states.at(-1), 'saved');
  });

  test('flush saves at once, and waits for it', async () => {
    const h = harness();
    h.type('now');
    await h.saver.flush();
    assert.deepEqual(h.calls, ['update now @100']);
    assert.equal(h.timers, 0);
  });
});

describe('a new page', () => {
  test('is made only once something is written', async () => {
    const h = harness({ id: null, updated: 0, text: '' });
    h.type('');
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, []);
    h.type('first line');
    await h.pass(SAVE_PAUSE_MS);
    h.type('first line, more');
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, [
      'create first line',
      'update first line, more @1',
    ]);
    assert.equal(h.saver.id, ID);
  });

  test('is made at once, empty, when a picture needs a page', async () => {
    const h = harness({ id: null, updated: 0, text: '' });
    assert.equal(await h.saver.ensurePage(), ID);
    assert.deepEqual(h.calls, ['create ']);
    assert.equal(await h.saver.ensurePage(), ID);
    assert.equal(h.calls.length, 1);
  });
});

describe('when saving fails', () => {
  test('says why, keeps the change unsaved, and tries again on the next change', async () => {
    let refuse = true;
    const h = harness(undefined, {
      update: async () => {
        if (refuse) {
          throw new Error('This page was changed elsewhere. Open it again.');
        }
        return { updated: 300 };
      },
    });
    const failures: string[] = [];
    h.type('mine');
    await h.pass(SAVE_PAUSE_MS);
    assert.equal(h.states.at(-1), 'failed');
    assert.equal(h.saver.pending, true);
    // Never again by itself: a refusal isn't retried in a loop.
    await h.pass(SAVE_AT_MOST_MS * 3);
    assert.equal(h.timers, 0);
    await h.saver.flush().catch((error: Error) => failures.push(error.message));
    assert.deepEqual(failures, [
      'This page was changed elsewhere. Open it again.',
    ]);
    refuse = false;
    h.type('mine again');
    await h.pass(SAVE_PAUSE_MS);
    assert.equal(h.states.at(-1), 'saved');
    assert.equal(h.saver.pending, false);
  });

  test('a page too long to keep is never sent', async () => {
    const h = harness();
    h.type('x'.repeat(MAX_PAD_TEXT_BYTES + 1));
    await h.pass(SAVE_PAUSE_MS);
    assert.deepEqual(h.calls, []);
    assert.equal(h.states.at(-1), 'failed');
    await assert.rejects(h.saver.flush(), /too long/);
  });
});

describe('closing', () => {
  test('a closed page saves nothing more, even a save that was waiting', async () => {
    const h = harness();
    h.type('late');
    h.saver.close();
    await h.pass(SAVE_AT_MOST_MS);
    h.type('later');
    await h.pass(SAVE_AT_MOST_MS);
    assert.deepEqual(h.calls, []);
  });
});
