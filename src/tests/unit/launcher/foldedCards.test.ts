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
import { drawnSince, foldedCards } from '../../../shared/launcher/resultStack';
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

  test('every card drawn already stays, and only one never drawn folds', () => {
    const drawn = new Set(['c', 'b', 'a']);
    const four = [card('d'), card('c'), card('b'), card('a')];
    assert.deepEqual(foldedCards(four, drawn), { shown: four, more: 0 });
    const { shown, more } = foldedCards([card('e'), card('x'), ...four], drawn);
    assert.deepEqual(ids(shown), ['e', 'c', 'b', 'a']);
    assert.equal(more, 2);
    assert.deepEqual(foldedCards([], drawn), { shown: [], more: 0 });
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
