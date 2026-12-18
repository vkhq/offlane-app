// Where the keys go as a run card's buttons change under them: drawn as
// the launcher draws the cards, with their effects run. Moved into a card,
// the keys stay on its buttons; once the button with them goes, as Try
// Again goes once pressed or a card's run starts over, they go to the
// search field, never on to the card's new main button, so one ↵ after a
// run never presses Copy. A card never takes the keys by itself.
//
// There is no browser here, so the cards are drawn into a small fake page
// with only the parts React and the cards use; focus moves fire focusin and
// focusout through it, as a page's do.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, createRef } from 'react';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { FakeDocument, FakeElement, FakeNode } from '../fakeEventPage';

/** A run's card as the core sends it. */
const card = (over: Partial<QuickJob>): QuickJob => ({
  id: 'job-1',
  toolId: 'convert-document',
  label: 'notes.md',
  title: 'Converted notes.md',
  detail: 'Saved as notes.txt (110 bytes) in the Download Folder.',
  state: 'done',
  progress: null,
  made: 1,
  endedAt: 0,
  ...over,
});

const failed = card({
  state: 'failed',
  made: 0,
  retry: true,
  detail: 'It couldn’t be read.',
});
const running = card({ state: 'running', progress: 40, detail: '40%' });
const copies = card({ copies: true });

let page: FakeDocument;
let field: FakeElement;
/** Draws the cards for `jobs`, as the launcher does after each change. */
let draw: (jobs: QuickJob[]) => Promise<void>;
let close: () => Promise<void>;
let focusJobs: () => boolean;

/** The button with the keys, by what it says, or the search field. */
const keys = () =>
  page.activeElement === field
    ? 'search field'
    : page.activeElement.textContent;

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
  close = async () => {
    await act(async () => root.unmount());
  };
});

/** Starts each case with the keys in the search field and no cards. */
async function fresh() {
  await draw([]);
  field.focus();
}

describe('the keys as a run card changes', () => {
  test('a card, new or ended, never takes them', async () => {
    await fresh();
    await draw([running]);
    assert.equal(keys(), 'search field');
    await draw([copies]);
    assert.equal(keys(), 'search field');
  });

  test('moved into the cards, they come with the ring', async () => {
    await fresh();
    await draw([copies]);
    await act(async () => {
      assert.equal(focusJobs(), true);
    });
    assert.equal(keys(), 'Copy');
    assert.equal((page.activeElement as FakeElement).ring, true);
  });

  test('Try Again on a card that stays: to the search field, not its next button', async () => {
    await fresh();
    await draw([failed]);
    await act(async () => {
      focusJobs();
    });
    assert.equal(keys(), 'Try Again');
    // Pressed: the card stays, without its Try Again, and a new card runs.
    const { retry: _, ...without } = failed;
    await draw([
      { ...without, id: 'job-1' },
      { ...running, id: 'job-2' },
    ]);
    assert.equal(keys(), 'search field');
    // That run ends with text to copy: the keys stay where they are.
    await draw([
      { ...without, id: 'job-1' },
      { ...copies, id: 'job-2' },
    ]);
    assert.equal(keys(), 'search field');
  });

  test('Try Again on a card that runs again: one ↵ when it ends never presses Copy', async () => {
    await fresh();
    await draw([failed]);
    await act(async () => {
      focusJobs();
    });
    assert.equal(keys(), 'Try Again');
    // The same card runs again: its Try Again goes, with the keys.
    await draw([running]);
    assert.equal(keys(), 'search field');
    await draw([copies]);
    assert.equal(keys(), 'search field');
  });

  test('a card that goes with them gives them to the search field', async () => {
    await fresh();
    await draw([copies]);
    await act(async () => {
      focusJobs();
    });
    await draw([]);
    assert.equal(keys(), 'search field');
    await close();
  });
});
