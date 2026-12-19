// SPDX-License-Identifier: GPL-3.0-or-later
// Run cards never drawn since the panel showed are folded behind a line
// that says how many there are, so the list under them keeps most of the
// panel: the newest card is drawn, with every run still under way and
// every card drawn already, and the line opens the rest. A card once drawn
// stays drawn until the panel hides.
//
// There is no browser here, so the cards are drawn into a small fake page
// with only the parts React and the cards use, as the card keys' tests do.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import {
  drawnSince,
  foldedCards,
  runStarted,
  showMoreLabel,
  shownAnnouncement,
  stackStep,
} from '../../../shared/launcher/resultStack';
import {
  FakeDocument,
  FakeElement,
  FakeEvent,
  FakeNode,
} from '../fakeEventPage';

/** A run's card as the core sends it, newest first. */
const card = (id: string, over: Partial<QuickJob> = {}): QuickJob => ({
  id,
  toolId: 'convert-document',
  label: `${id}.md`,
  title: `Converted ${id}.md`,
  detail: `Saved as ${id}.txt (110 bytes).`,
  state: 'done',
  progress: null,
  made: 1,
  endedAt: 0,
  ...over,
});

const ids = (cards: readonly QuickJob[]) => cards.map(({ id }) => id);

const NONE: ReadonlySet<string> = new Set();

describe('the cards drawn above the list', () => {
  test('as the panel shows: the newest, and the older ended ones counted', () => {
    const three = [card('c'), card('b'), card('a')];
    const { shown, more } = foldedCards(three, NONE);
    assert.deepEqual(ids(shown), ['c']);
    assert.equal(more, 2);
  });

  test('a run under way is never folded, wherever it is', () => {
    const running = card('b', { state: 'running', progress: 40 });
    const { shown, more } = foldedCards(
      [card('d'), running, card('a'), card('z')],
      NONE,
    );
    assert.deepEqual(ids(shown), ['d', 'b']);
    assert.equal(more, 2);
  });

  test('a run that ends after a newer one stays drawn, as it was drawn under way', () => {
    // A started first and ran longer: the core lists B, started later,
    // first. A was drawn while it ran, so it stays as it ends.
    const b = card('b', { endedAt: 100 });
    const a = card('a', { endedAt: 200 });
    const drawn = drawnSince(NONE, ['b', 'a'], 2);
    assert.deepEqual(ids(foldedCards([b, a], drawn).shown), ['b', 'a']);
  });

  test('of the cards drawn already, the two that ended last stay', () => {
    const drawn = new Set(['c', 'b', 'a']);
    const four = [
      card('d', { endedAt: 4 }),
      card('c', { endedAt: 3 }),
      card('b', { endedAt: 2 }),
      card('a', { endedAt: 1 }),
    ];
    const { shown, more } = foldedCards(four, drawn);
    assert.deepEqual(ids(shown), ['d', 'c']);
    assert.equal(more, 2);
    // One never drawn folds; the newest is drawn only while it is one of
    // the two that ended last.
    const six = foldedCards(
      [card('e', { endedAt: 0 }), card('x', { endedAt: 9 }), ...four],
      new Set([...drawn, 'd']),
    );
    assert.deepEqual(ids(six.shown), ['d', 'c']);
    assert.equal(six.more, 4);
    assert.deepEqual(foldedCards([], drawn), { shown: [], more: 0 });
  });

  test('a burst: at most two ended cards, besides every run under way', () => {
    const running = { state: 'running', progress: 10 } as const;
    const cards = [
      card('f', running),
      card('e', { endedAt: 50 }),
      card('d', running),
      card('c', { endedAt: 30 }),
      card('b', { endedAt: 40 }),
      card('a', { endedAt: 10 }),
    ];
    const drawn = new Set(ids(cards));
    const { shown, more } = foldedCards(cards, drawn);
    // In the core's order still: the two that ended last, and both runs.
    assert.deepEqual(ids(shown), ['f', 'e', 'd', 'b']);
    assert.equal(more, 2);
  });

  test('a run that just ended stays drawn, and an older one folds for it', () => {
    // A started first and ran longest: it ends last, behind newer cards.
    const drawn = new Set(['c', 'b', 'a']);
    const cards = [
      card('c', { endedAt: 100 }),
      card('b', { endedAt: 200 }),
      card('a', { endedAt: 300 }),
    ];
    assert.deepEqual(ids(foldedCards(cards, drawn).shown), ['b', 'a']);
  });

  test('once the line is pressed, every card is drawn', () => {
    const cards = [card('c'), card('b'), card('a'), card('z')];
    assert.deepEqual(foldedCards(cards, NONE, true), {
      shown: cards,
      more: 0,
    });
  });

  test('what was drawn is kept until there are no cards, then starts afresh', () => {
    const one = drawnSince(NONE, ['c'], 3);
    assert.deepEqual([...one], ['c']);
    // Nothing new: the same set, so nothing is drawn again for it.
    assert.equal(drawnSince(one, ['c'], 3), one);
    assert.deepEqual([...drawnSince(one, ['d', 'c'], 4)], ['c', 'd']);
    assert.equal(drawnSince(one, [], 0).size, 0);
    assert.equal(drawnSince(NONE, [], 0), NONE);
  });
});

describe('three result cards on the page', () => {
  let page: FakeDocument;
  let field: FakeElement;
  let draw: (jobs: QuickJob[]) => Promise<void>;
  let SHOW_ALL = '';

  /** The cards drawn, by id. */
  const drawn = () =>
    page.body.querySelectorAll('[data-job]').map((one) => one.dataset.job);
  /** The line that opens the folded cards, if it is drawn. */
  const line = () =>
    page.body
      .querySelectorAll('button')
      .find((one) => one.dataset.says === SHOW_ALL) ?? null;
  /** Presses `button`: from the keyboard with no click count, as ↵ does. */
  const press = async (button: FakeElement, detail: number) => {
    await act(async () => {
      button.dispatch(
        Object.assign(new FakeEvent('click', button, null), { detail }),
      );
    });
  };

  before(async () => {
    page = new FakeDocument();
    const view = {
      document: page,
      HTMLElement: FakeElement,
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
    };
    page.defaultView = view;
    Object.assign(globalThis, {
      window: view,
      document: page,
      HTMLElement: FakeElement,
      Node: FakeNode,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const cards = await import('../../../renderer/launcher/JobCards');
    SHOW_ALL = cards.SHOW_ALL;
    field = page.createElement('input');
    page.body.appendChild(field);
    const inputRef = createRef<HTMLInputElement>();
    (inputRef as { current: unknown }).current = field;
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    draw = async (jobs) => {
      await act(async () => {
        root.render(
          createElement(cards.JobCards, {
            jobs,
            inputRef,
            onAction: () => {},
            onUndo: () => {},
          }),
        );
      });
    };
  });

  const three = [card('c'), card('b'), card('a')];

  test('show the newest, and a line that says 2 more', async () => {
    await draw([]);
    field.focus();
    await draw(three);
    assert.deepEqual(drawn(), ['c']);
    assert.equal(line()?.textContent, '2 more');
    assert.equal(line()?.getAttribute('aria-expanded'), 'false');
    // Drawn as a card of the stack, so ↑/↓ reach it, and none takes the
    // keys. Compared as they are: a diff of two elements draws the page.
    assert.ok(
      line()?.parentNode?.parentNode === page.querySelector('#launcher-jobs'),
    );
    assert.ok(page.activeElement === field);
  });

  test('↵ on the line opens the rest, the keys on the first it opened', async () => {
    line()!.focus();
    await press(line()!, 0);
    assert.deepEqual(drawn(), ['c', 'b', 'a']);
    assert.equal(line(), null);
    const keys = page.activeElement;
    assert.equal(keys.closest('[data-job]')?.dataset.job, 'b');
    assert.equal(keys.textContent, 'Show in Finder');
    assert.equal(keys.ring, true);
  });

  test('cards opened stay drawn as one is dismissed and a new one comes', async () => {
    await draw([card('c'), card('b')]);
    assert.deepEqual(drawn(), ['c', 'b']);
    await draw([card('d'), card('c'), card('b')]);
    assert.deepEqual(drawn(), ['d', 'c', 'b']);
    assert.equal(line(), null);
  });

  test('a run that ends after a newer one stays in sight', async () => {
    await draw([]);
    const running = { state: 'running', progress: 40 } as const;
    await draw([card('a', running)]);
    await draw([card('b', running), card('a', running)]);
    // B ends first, then A, which the core still lists after B.
    await draw([card('b', { endedAt: 100 }), card('a', running)]);
    await draw([card('b', { endedAt: 100 }), card('a', { endedAt: 200 })]);
    assert.deepEqual(drawn(), ['b', 'a']);
    assert.equal(line(), null);
  });

  test('the panel hides and shows again: folding starts afresh', async () => {
    await draw([]);
    await draw([card('d'), card('c'), card('b')]);
    assert.deepEqual(drawn(), ['d']);
    assert.equal(line()?.textContent, '2 more');
  });

  test('a click opens them too, without the ring', async () => {
    field.focus();
    await press(line()!, 1);
    assert.deepEqual(drawn(), ['d', 'c', 'b']);
    assert.equal(page.activeElement.closest('[data-job]')?.dataset.job, 'c');
    assert.equal(page.activeElement.ring, false);
  });

  test('the panel hidden, its cards forgotten: folded the next time', async () => {
    await draw([]);
    await draw(three);
    assert.deepEqual(drawn(), ['c']);
  });

  test('cards opened fold again as another run starts', async () => {
    await draw([]);
    await draw(three);
    await press(line()!, 1);
    assert.deepEqual(drawn(), ['c', 'b', 'a']);
    // A new run: its card, the two that ended last, and the line again.
    const running = { state: 'running', progress: 10 } as const;
    await draw([card('d', running), ...three]);
    assert.deepEqual(drawn(), ['d', 'c', 'b']);
    assert.equal(line()?.textContent, '1 more');
    assert.equal(line()?.getAttribute('aria-expanded'), 'false');
    // As it ends, it is the newest of the two drawn.
    await draw([card('d', { endedAt: 5 }), ...three]);
    assert.deepEqual(drawn(), ['d', 'c']);
    assert.equal(line()?.textContent, '2 more');
  });

  test('a run tried again folds them too, and nothing else does', async () => {
    await press(line()!, 1);
    const all = [card('d', { endedAt: 5 }), ...three];
    assert.deepEqual(drawn(), ['d', 'c', 'b', 'a']);
    // A card dismissed is no run starting: what was opened stays open.
    await draw(all.slice(0, 3));
    assert.deepEqual(drawn(), ['d', 'c', 'b']);
    assert.equal(line(), null);
    await draw([card('d', { state: 'running', progress: 0 }), ...three]);
    assert.equal(line()?.textContent, '1 more');
  });
});

describe('a run that starts', () => {
  test('is a card new and under way, or one under way again', () => {
    const seen = new Map<string, string>();
    assert.equal(runStarted(seen, [card('a')]), false);
    assert.equal(
      runStarted(seen, [card('b', { state: 'running' }), card('a')]),
      true,
    );
    // Its progress is no new start, nor its end.
    assert.equal(
      runStarted(seen, [
        card('b', { state: 'running', progress: 50 }),
        card('a'),
      ]),
      false,
    );
    assert.equal(runStarted(seen, [card('b'), card('a')]), false);
    // Tried again: under way once more.
    assert.equal(
      runStarted(seen, [card('b'), card('a', { state: 'running' })]),
      true,
    );
  });

  test('forgets cards that are gone, so one back is new again', () => {
    const seen = new Map<string, string>();
    runStarted(seen, [card('a', { state: 'running' })]);
    runStarted(seen, []);
    assert.equal(seen.size, 0);
    assert.equal(runStarted(seen, [card('a', { state: 'running' })]), true);
  });
});

describe('the line drawn to markup', () => {
  test('says how many, in the stack, with nothing folded behind one card', async () => {
    const { JobCards } = await import('../../../renderer/launcher/JobCards');
    const markup = (jobs: QuickJob[]) =>
      renderToStaticMarkup(
        createElement(JobCards, {
          jobs,
          inputRef: createRef<HTMLInputElement>(),
          onAction: () => {},
          onUndo: () => {},
        }),
      );
    const four = markup([card('d'), card('c'), card('b'), card('a')]);
    assert.match(four, /aria-expanded="false"[^>]*>3 more<\/button>/);
    assert.doesNotMatch(markup([card('a')]), / more<\/button>/);
  });
});

describe('the line’s name, as VoiceOver reads it', () => {
  test('says what pressing it does, and of what', () => {
    assert.equal(showMoreLabel(1), 'Show 1 more run');
    assert.equal(showMoreLabel(3), 'Show 3 more runs');
  });

  test('is the line’s accessible name, its own words still drawn', async () => {
    const { JobCards } = await import('../../../renderer/launcher/JobCards');
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [card('c'), card('b')],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    assert.match(markup, /aria-label="Show 1 more run"[^>]*>1 more<\/button>/);
  });
});

describe('↑ and ↓ through the stack', () => {
  test('go row by row both ways, on to the list from the last, and stop at the top', () => {
    // Two cards and the line: rows 0, 1 and 2.
    assert.equal(stackStep(0, 3, 1), 1);
    assert.equal(stackStep(1, 3, 1), 2);
    assert.equal(stackStep(2, 3, 1), 'list');
    assert.equal(stackStep(2, 3, -1), 1);
    assert.equal(stackStep(1, 3, -1), 0);
    assert.equal(stackStep(0, 3, -1), 'stay');
    // The keys in no row: back to the list.
    assert.equal(stackStep(-1, 3, -1), 'list');
  });
});

describe('what is announced as runs start and end', () => {
  const named = (job: QuickJob) => job.title;
  const running = { state: 'running', progress: 0 } as const;

  test('only runs whose cards are drawn', () => {
    const told = new Map<string, string>();
    const b = card('b', running);
    const a = card('a', running);
    assert.equal(
      shownAnnouncement(told, [b, a], new Set(['b', 'a']), named),
      'Started: Converted a.md. Started: Converted b.md',
    );
    // A ends as B ends too, but A's card is folded away by then.
    assert.equal(
      shownAnnouncement(told, [card('b'), card('a')], new Set(['b']), named),
      'Converted b.md',
    );
    // Opened later, A isn't announced as if it had just ended.
    assert.equal(
      shownAnnouncement(
        told,
        [card('b'), card('a')],
        new Set(['b', 'a']),
        named,
      ),
      null,
    );
  });

  test('a card folded away as the panel shows is never announced', () => {
    const told = new Map<string, string>();
    assert.equal(
      shownAnnouncement(
        told,
        [card('c'), card('b'), card('a')],
        new Set(['c']),
        named,
      ),
      'Converted c.md',
    );
  });

  test('by the names the cards are drawn with', () => {
    const told = new Map<string, string>();
    assert.equal(
      shownAnnouncement(
        told,
        [card('a')],
        new Set(['a']),
        (job) => `${job.title} · one`,
      ),
      'Converted a.md · one',
    );
  });

  test('forgets runs that are gone, so one back is said again', () => {
    const told = new Map<string, string>();
    shownAnnouncement(told, [card('a')], new Set(['a']), named);
    shownAnnouncement(told, [], new Set(), named);
    assert.equal(told.size, 0);
  });
});

describe('the stack on the page, with the keys', () => {
  let page: FakeDocument;
  let field: FakeElement;
  let draw: (jobs: QuickJob[]) => Promise<void>;
  let focusJobs: (from?: 'top' | 'foot') => boolean;
  let SHOW_ALL = '';

  /** The card or line with the keys, by id or as "line", or the field. */
  const keys = () => {
    const now = page.activeElement;
    if (now === field) return 'field';
    if (now.dataset.says === SHOW_ALL) return 'line';
    return now.closest('[data-job]')?.dataset.job ?? 'nowhere';
  };
  const arrow = async (key: 'ArrowUp' | 'ArrowDown') => {
    await act(async () => {
      const event = new FakeEvent('keydown', page.activeElement, null);
      Object.assign(event, {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
      });
      page.activeElement.dispatch(event);
    });
  };
  /** What the live region says now. */
  const said = () =>
    page.body
      .querySelectorAll('p')
      .find((one) => one.getAttribute('aria-live') === 'polite')?.textContent ??
    '';

  before(async () => {
    page = new FakeDocument();
    const view = {
      document: page,
      HTMLElement: FakeElement,
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
    };
    page.defaultView = view;
    Object.assign(globalThis, {
      window: view,
      document: page,
      HTMLElement: FakeElement,
      Node: FakeNode,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const cards = await import('../../../renderer/launcher/JobCards');
    SHOW_ALL = cards.SHOW_ALL;
    focusJobs = cards.focusJobs;
    field = page.createElement('input');
    page.body.appendChild(field);
    const inputRef = createRef<HTMLInputElement>();
    (inputRef as { current: unknown }).current = field;
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    draw = async (jobs) => {
      await act(async () => {
        root.render(
          createElement(cards.JobCards, {
            jobs,
            inputRef,
            onAction: () => {},
            onUndo: () => {},
          }),
        );
      });
    };
  });

  test('↑ from the list lands on the line, then the cards, in order both ways', async () => {
    await draw([]);
    field.focus();
    const running = { state: 'running', progress: 5 } as const;
    await draw([card('d'), card('c', running), card('b'), card('a')]);
    // D the newest, C under way; B and A behind the line.
    await act(async () => {
      assert.equal(focusJobs('foot'), true);
    });
    assert.equal(keys(), 'line');
    await arrow('ArrowUp');
    assert.equal(keys(), 'c');
    await arrow('ArrowUp');
    assert.equal(keys(), 'd');
    // Nothing above the top card: the keys stay on it.
    await arrow('ArrowUp');
    assert.equal(keys(), 'd');
    await arrow('ArrowDown');
    assert.equal(keys(), 'c');
    await arrow('ArrowDown');
    assert.equal(keys(), 'line');
    await arrow('ArrowDown');
    assert.equal(keys(), 'field');
  });

  test('⇥ still goes to the top card', async () => {
    await act(async () => {
      assert.equal(focusJobs(), true);
    });
    assert.equal(keys(), 'd');
  });

  test('with no line, ↑ from the list lands on the last card', async () => {
    await draw([]);
    field.focus();
    await draw([card('a')]);
    await draw([card('b'), card('a')]);
    assert.equal(
      page.body
        .querySelectorAll('button')
        .some((one) => one.dataset.says === SHOW_ALL),
      false,
    );
    await act(async () => {
      assert.equal(focusJobs('foot'), true);
    });
    assert.equal(keys(), 'a');
  });

  test('the announcement names only the cards drawn', async () => {
    await draw([]);
    field.focus();
    const running = { state: 'running', progress: 5 } as const;
    await draw([card('c', running), card('b', running), card('a', running)]);
    assert.equal(
      said(),
      'Started: Converted a.md. Started: Converted b.md. Started: Converted c.md',
    );
    // All three end: only the two that ended last stay drawn, and only
    // they are named.
    await draw([
      card('c', { endedAt: 30 }),
      card('b', { endedAt: 20 }),
      card('a', { endedAt: 10 }),
    ]);
    assert.equal(said(), 'Converted b.md. Converted c.md');
  });

  test('two cards for the same file are told apart, as drawn and as read', async () => {
    await draw([]);
    const same = {
      title: 'Compressed short.mp4',
      label: 'short.mp4',
    } as const;
    // A minute apart, by this Mac's clock.
    const early = new Date(2026, 11, 19, 14, 5).getTime();
    const late = early + 60_000;
    const a = card('a', {
      ...same,
      detail: 'Saved as short.mp4 (2 MB).',
      endedAt: early,
    });
    await draw([a]);
    await draw([
      card('b', {
        ...same,
        detail: 'Saved as short 2.mp4 (2 MB).',
        endedAt: late,
      }),
      a,
    ]);
    const lines = page.body
      .querySelectorAll('[data-job]')
      .map((one) => one.querySelectorAll('p').map((p) => p.textContent));
    // By the time each ended: the name each saved is said once, under it.
    assert.deepEqual(lines, [
      ['Compressed short.mp4 · 14:06', 'Saved as short 2.mp4 (2 MB).'],
      ['Compressed short.mp4 · 14:05', 'Saved as short.mp4 (2 MB).'],
    ]);
    // As read: each card's group, and the Dismiss that takes it away.
    const cards = page.body.querySelectorAll('[data-job]');
    assert.deepEqual(
      cards.map((one) => one.getAttribute('aria-label')),
      ['Compressed short.mp4 · 14:06', 'Compressed short.mp4 · 14:05'],
    );
    assert.deepEqual(
      cards.map((one) =>
        one
          .querySelectorAll('button')
          .find((button) => button.dataset.says === 'Dismiss')
          ?.getAttribute('aria-label'),
      ),
      [
        'Dismiss Compressed short.mp4 · 14:06',
        'Dismiss Compressed short.mp4 · 14:05',
      ],
    );
  });
});
