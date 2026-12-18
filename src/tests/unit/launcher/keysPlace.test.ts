// SPDX-License-Identifier: GPL-3.0-or-later
// Where the launcher's keys are, for whose ⌘Z it is, as a run's card says
// "⌘Z to Undo". A click on what can't take the keys (a card's text, the
// space between things) leaves them on nothing; from the search field or a
// card they go back to the field, so ⌘Z still undoes the run, and the card
// says so only while it would.
//
// There is no browser here, so the cards are drawn into a small fake page
// whose focus moves fire focusin and focusout, as a page's do.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, createRef, type RefObject } from 'react';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { UNDO_KEY_MS, type UndoNext } from 'offlane-core/shared/launcher/undo';
import { keysAt, UNDO_HINT, undoHint } from '../../../shared/launcher/undoHint';
import { undoKeyIsLaunchers } from '../../../shared/launcher/undoKey';
import { NOTHING_TO_UNDO } from '../../../shared/launcher/undoNext';
import {
  FakeDocument,
  FakeElement,
  FakeEvent,
  FakeNode,
} from '../fakeEventPage';

const run: QuickJob = {
  id: 'run-1',
  toolId: 'mute-video',
  label: 'clip.mov',
  title: 'Muted clip.mov',
  detail: 'Saved as clip muted.mov (4.2 MB).',
  state: 'done',
  progress: null,
  made: 1,
  endedAt: 0,
};

/** The core's answer for the run, ⌘Z undoing it a while yet. */
const runNamed = (): UndoNext => ({
  what: 'run',
  runId: run.id,
  until: Date.now() + UNDO_KEY_MS,
});

let page: FakeDocument;
let field: FakeElement;
/** Another field, as the ⌘K menu's, whose ⌘Z is its own. */
let other: FakeElement;
let draw: (next: UndoNext, lastEdit?: number) => Promise<void>;
let focusJobs: () => boolean;
/** How many times ⌘Z reached the launcher's Undo. */
let undos = 0;
/** When the field was last typed in, as the page keeps it. */
let lastEdit = 0;

/** Whether the run's card says ⌘Z undoes it. */
const says = () => page.body.textContent.includes(UNDO_HINT);

/** Where the keys are. */
const keys = () =>
  page.activeElement === field
    ? 'search field'
    : page.activeElement === page.body
      ? 'nothing'
      : page.activeElement === other
        ? 'other field'
        : page.activeElement.textContent;

/** A click on what can't take the keys: they go to nothing, and the page
 *  is given its turn to move them on. */
const clickNothing = async () => {
  await act(async () => {
    (page.activeElement as FakeElement).blur();
    await new Promise((done) => setTimeout(done, 5));
  });
};

/** ⌘Z, where the keys are. */
const pressUndo = async () => {
  await act(async () => {
    const event = new FakeEvent('keydown', page.activeElement, null);
    Object.assign(event, {
      key: 'z',
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
    });
    page.activeElement.dispatch(event);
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
  const { useKeysPlace } =
    await import('../../../renderer/launcher/useKeysPlace');
  focusJobs = cards.focusJobs;
  field = page.createElement('input');
  page.body.appendChild(field);
  other = page.createElement('input');
  page.body.appendChild(other);
  const inputRef = createRef<HTMLInputElement>();
  (inputRef as { current: unknown }).current = field;
  // The search field's ⌘Z, as the page decides it: the launcher's with
  // nothing typed and nothing typed lately, else the field's own.
  field.addEventListener('keydown', (event) => {
    const press = event as FakeEvent & { key: string; metaKey: boolean };
    const typedAgo = Date.now() - lastEdit;
    if (
      press.metaKey &&
      press.key === 'z' &&
      undoKeyIsLaunchers({
        typed: false,
        sinceEditMs: typedAgo,
        sinceHideMs: null,
      })
    ) {
      undos += 1;
    }
  });
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  /** The launcher's cards, as the page draws them with where the keys are. */
  function Cards({
    next,
    input,
  }: {
    next: UndoNext;
    input: RefObject<HTMLInputElement | null>;
  }) {
    const { cardButton, keysInSearch } = useKeysPlace(input);
    const hint = undoHint({
      next,
      now: Date.now(),
      typed: false,
      lastEdit,
      lastHide: null,
      keys: keysAt(cardButton, keysInSearch, true),
      pressed: [],
      shown: [run.id],
    });
    return createElement(cards.JobCards, {
      jobs: [run],
      inputRef: input,
      onAction: () => {},
      onUndo: () => {
        undos += 1;
      },
      undoHint: hint.runId,
    });
  }
  draw = async (next, edited = 0) => {
    lastEdit = edited;
    await act(async () => {
      root.render(createElement(Cards, { next, input: inputRef }));
    });
  };
});

/** Each case starts with the keys in the search field. */
async function fresh(next: UndoNext, edited = 0) {
  undos = 0;
  await act(async () => field.focus());
  await draw(next, edited);
}

describe('the keys left on nothing by a click', () => {
  test('from a card: back to the field, where ⌘Z still undoes the run', async () => {
    await fresh(runNamed());
    await act(async () => {
      focusJobs();
    });
    assert.notEqual(keys(), 'search field');
    assert.equal(says(), true);
    await clickNothing();
    assert.equal(keys(), 'search field');
    assert.equal(says(), true);
    await pressUndo();
    assert.equal(undos, 1);
  });

  test('from the field: back to it, the card still saying so', async () => {
    await fresh(runNamed());
    assert.equal(says(), true);
    await clickNothing();
    assert.equal(keys(), 'search field');
    assert.equal(says(), true);
    await pressUndo();
    assert.equal(undos, 1);
  });

  test('just after typing: back to the field, whose own ⌘Z it is', async () => {
    // A card has the keys, so ⌘Z is the launcher's and the card says so;
    // back in the field just typed in, ⌘Z takes back what was typed.
    await fresh(runNamed(), Date.now());
    await act(async () => {
      focusJobs();
    });
    assert.equal(says(), true);
    await clickNothing();
    assert.equal(keys(), 'search field');
    assert.equal(says(), false);
    await pressUndo();
    assert.equal(undos, 0);
  });

  test('while the core names no run: no card says so', async () => {
    await fresh(NOTHING_TO_UNDO);
    await act(async () => {
      focusJobs();
    });
    await clickNothing();
    assert.equal(keys(), 'search field');
    assert.equal(says(), false);
  });

  test('from another field: left on nothing, and no card says so', async () => {
    await fresh(runNamed());
    await act(async () => other.focus());
    await draw(runNamed());
    assert.equal(says(), false);
    await clickNothing();
    assert.equal(keys(), 'nothing');
    assert.equal(says(), false);
  });

  test('a card whose button had them says so no longer once they are gone', async () => {
    // Moved from a card straight to another field: ⌘Z is that field's.
    await fresh(runNamed(), Date.now());
    await act(async () => {
      focusJobs();
    });
    assert.equal(says(), true);
    await act(async () => other.focus());
    assert.equal(keys(), 'other field');
    assert.equal(says(), false);
  });
});
