// SPDX-License-Identifier: GPL-3.0-or-later
// When a PDF screen starts the session History keeps: at the first change,
// never as a file is only opened, so that looking at a PDF leaves no draft.
// One that History opened again, which has its session already, goes on
// being saved.
//
// There is no browser here, so the screen's run is drawn into a small fake
// page with only the parts React uses, its effects run.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

import type { Documents } from '../../../renderer/pdf/desk/useDocuments';
import { FakeDocument, FakeElement } from '../fakePage';

/** The sessions saved, by the values each kept. */
let saved: { id: string; state: Record<string, unknown> }[] = [];
let useDeskRun: typeof import('../../../renderer/pdf/desk/useDeskRun').useDeskRun;
let tabs: typeof import('../../../renderer/tabState');
let page: FakeDocument;

before(async () => {
  page = new FakeDocument();
  const view = {
    document: page,
    usage: {},
    app: { setSaving() {} },
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    tools: undefined,
    sessions: {
      save: async (session: { id: string; state: string }) =>
        void saved.push({
          id: session.id,
          state: JSON.parse(session.state) as Record<string, unknown>,
        }),
      preview: async () => ({ thumbnail: null, duration: null }),
    },
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  ({ useDeskRun } = await import('../../../renderer/pdf/desk/useDeskRun'));
  tabs = await import('../../../renderer/tabState');
});

beforeEach(() => {
  saved = [];
});

/** Files named, as a Desk holds them, still opening. */
const holding = (names: string[]) =>
  ({
    docs: names.map((name) => ({ key: name, name, state: 'opening' })),
    items: names.map((name) => ({ name, size: 1, token: name })),
  }) as unknown as Documents;

type Shown = { files: string[]; name?: string; unsaved?: boolean };

/** The screen's run, as a screen draws it. */
function Probe({ files, name = '', unsaved = false }: Shown) {
  useDeskRun({
    tool: { id: 'delete-pages', name: 'Delete Pages' },
    documents: holding(files),
    choices: [name],
    unsaved,
  });
  return null;
}

/** Draws the screen in the tab `tab`, and gives a way to change it and to
 *  wait for what it saves. */
async function screen(tab: string, first: Shown) {
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  const draw = (shown: Shown) =>
    act(async () => {
      // The files are the tab's, as a Desk keeps them.
      const { items } = holding(shown.files);
      tabs.writeTabValue(tab, '/delete-pages', 'items', items);
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/delete-pages'] },
          createElement(tabs.TabProvider, {
            id: tab,
            children: createElement(Probe, shown),
          }),
        ),
      );
    });
  await draw(first);
  return {
    draw,
    settled: () =>
      act(async () => new Promise((resolve) => setTimeout(resolve, 600))),
    done: () => act(async () => root.unmount()),
  };
}

describe('a PDF screen’s draft', () => {
  test('a PDF opened, closed and swapped for another leaves none', async () => {
    const { draw, settled, done } = await screen('looked', { files: [] });
    await draw({ files: ['lease.pdf'] });
    await settled();
    await draw({ files: ['deed.pdf'] });
    await draw({ files: [] });
    await settled();
    await done();
    assert.deepEqual(saved, []);
  });

  test('a choice made starts one, with what is kept', async () => {
    const { draw, settled, done } = await screen('chosen', {
      files: ['lease.pdf'],
    });
    await draw({ files: ['lease.pdf'], name: 'Short Lease' });
    await settled();
    await done();
    assert.equal(new Set(saved.map(({ id }) => id)).size, 1);
    assert.equal(saved.at(-1)?.state.session, saved[0]?.id);
  });

  test('work not yet saved starts one', async () => {
    const { draw, settled, done } = await screen('changed', {
      files: ['lease.pdf'],
    });
    await draw({ files: ['lease.pdf'], unsaved: true });
    await settled();
    await done();
    assert.ok(saved.length > 0);
  });

  test('one opened again from History keeps its session', async () => {
    tabs.seedTab('again', '/delete-pages', { session: 'kept', items: [] });
    const { draw, settled, done } = await screen('again', {
      files: ['lease.pdf'],
    });
    await settled();
    await draw({ files: ['lease.pdf'], name: 'Short Lease' });
    await settled();
    await done();
    assert.deepEqual([...new Set(saved.map(({ id }) => id))], ['kept']);
  });
});
