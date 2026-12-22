// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher announces as a run starts or ends is let go of a few
// seconds later. The region that says it kept its last line for as long as
// the cards were drawn, so "Rotated tarn.png" could be met and read again
// long after the run. Emptied, it announces nothing: no words are added.
//
// There is no browser here, so the cards are drawn into a small fake page,
// as the other tests of the cards do, and the clock is the test's own.
import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';

import { act, createElement, createRef } from 'react';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { ANNOUNCED_MS } from '../../../shared/launcher/resultStack';
import { FakeDocument, FakeElement, FakeNode } from '../fakeEventPage';

/** A run's card as the core sends it. */
const card = (id: string, over: Partial<QuickJob> = {}): QuickJob => ({
  id,
  toolId: 'rotate-image',
  label: `${id}.png`,
  title: `Rotated ${id}.png`,
  detail: `Saved as ${id} rotated.png.`,
  state: 'done',
  progress: null,
  made: 1,
  endedAt: 0,
  ...over,
});

describe('what was announced of a run', () => {
  let page: FakeDocument;
  let draw: (jobs: QuickJob[]) => Promise<void>;

  /** The region that announces, and what it says now. */
  const region = () => {
    const found = page.body
      .querySelectorAll('p')
      .find((one) => one.getAttribute('aria-live') === 'polite');
    assert.ok(found, 'the region is there');
    return found;
  };
  /** Lets `ms` pass, and what the page draws for it. */
  const pass = async (ms: number) => {
    await act(async () => {
      mock.timers.tick(ms);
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
    const field = page.createElement('input');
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
    // Only the page's own timers: React was loaded with the real ones.
    mock.timers.enable({ apis: ['setTimeout'] });
  });

  after(() => mock.timers.reset());

  test('is a few seconds, time enough to be said', () => {
    assert.ok(ANNOUNCED_MS >= 3000 && ANNOUNCED_MS <= 10_000);
  });

  test('is said as the run ends, and gone a few seconds later', async () => {
    await draw([card('tarn', { state: 'running', progress: 10 })]);
    assert.equal(region().textContent, 'Started: Rotated tarn.png');
    await draw([card('tarn')]);
    const said = region();
    assert.equal(said.textContent, 'Rotated tarn.png');
    // Still there while it may be being said.
    await pass(ANNOUNCED_MS - 1);
    assert.equal(region().textContent, 'Rotated tarn.png');
    await pass(1);
    assert.equal(region().textContent, '');
    // The same region, emptied: nothing was added to announce.
    assert.ok(region() === said);
    assert.equal(said.childNodes.length, 0);
  });

  test('stays gone, however long the card stays drawn', async () => {
    await pass(60_000);
    await draw([card('tarn')]);
    assert.equal(region().textContent, '');
  });

  test('news that comes meanwhile is given its own time', async () => {
    await draw([card('fell', { state: 'running', progress: 5 }), card('tarn')]);
    assert.equal(region().textContent, 'Started: Rotated fell.png');
    await pass(ANNOUNCED_MS - 1000);
    await draw([card('fell'), card('tarn')]);
    assert.equal(region().textContent, 'Rotated fell.png');
    // The first news's time would end here: the later news stays.
    await pass(1000);
    assert.equal(region().textContent, 'Rotated fell.png');
    await pass(ANNOUNCED_MS - 1000);
    assert.equal(region().textContent, '');
  });

  test('a run after that is announced as any other', async () => {
    await draw([card('beck'), card('fell'), card('tarn')]);
    assert.equal(region().textContent, 'Rotated beck.png');
  });
});
