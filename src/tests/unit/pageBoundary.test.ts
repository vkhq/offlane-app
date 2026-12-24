// SPDX-License-Identifier: GPL-3.0-or-later
// One page that fails never takes the window with it: the tab says so and
// offers to load it again, while what is around it stays and works.
//
// There is no browser here, so the window is drawn into a small fake page
// with only the parts React uses, its effects run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, test } from 'node:test';

import { act, createElement, useEffect, useState } from 'react';

import {
  PAGE_FAILED,
  PageBoundary,
} from '../../renderer/components/PageBoundary';
import { FakeDocument, FakeElement } from './fakePage';

let page: FakeDocument;

beforeEach(() => {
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
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

/** Whether the pages below fail; a page loaded again may not. */
let broken = true;

function InRender() {
  if (broken) throw new Error('Drawn badly.');
  return 'The page';
}

function InEffect() {
  useEffect(() => {
    if (broken) throw new Error('Done badly.');
  }, []);
  return 'The page';
}

const Fine = () => 'Another page';

const pages = { '/render': InRender, '/effect': InEffect, '/fine': Fine };

/** A window as the app's shell draws it: a sidebar that goes to a page in
 *  this tab, and the page, whose key a reload changes. */
function Shell({ start }: { start: keyof typeof pages }) {
  const [at, setAt] = useState(start);
  const [reloads, setReloads] = useState(0);
  return createElement(
    'div',
    null,
    createElement(
      'nav',
      null,
      Object.keys(pages).map((to) =>
        createElement(
          'button',
          { key: to, onClick: () => setAt(to as keyof typeof pages) },
          to,
        ),
      ),
    ),
    createElement(PageBoundary, {
      key: reloads,
      path: at,
      onReload: () => setReloads((count) => count + 1),
      children: createElement(pages[at], { key: at }),
    }),
  );
}

async function shell(start: keyof typeof pages) {
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () => root.render(createElement(Shell, { start })));
  const press = async (words: string) => {
    const pressed = box
      .querySelectorAll('button')
      .find((one) => one.textContent === words);
    assert.ok(pressed, `there is a button that says ${words}`);
    const props = Object.entries(pressed).find(([name]) =>
      name.startsWith('__reactProps$'),
    )?.[1] as { onClick: () => void };
    await act(async () => props.onClick());
  };
  return { box, press, done: () => act(async () => root.unmount()) };
}

for (const [where, start, words] of [
  ['as it is drawn', '/render', 'Drawn badly.'],
  ['in an effect', '/effect', 'Done badly.'],
] as const) {
  describe(`a page that fails ${where}`, () => {
    test('says so in its place, and the rest stays', async (t) => {
      broken = true;
      const logged = t.mock.method(console, 'error', () => {});
      const { box, press, done } = await shell(start);
      const said = box.querySelector('[role="alert"]');
      assert.ok(said?.textContent.includes(PAGE_FAILED));
      assert.equal(box.querySelectorAll('nav').length, 1);
      const ours = logged.mock.calls.filter(
        ({ arguments: [first] }) => first === '[page] failed:',
      );
      assert.equal(ours.length, 1);
      assert.equal((ours[0]!.arguments[1] as Error).message, words);
      // Going elsewhere shows that page.
      await press('/fine');
      assert.equal(box.querySelector('[role="alert"]'), null);
      assert.match(box.textContent, /Another page/);
      await done();
    });

    test('is loaded again by its button', async (t) => {
      broken = true;
      t.mock.method(console, 'error', () => {});
      const { box, press, done } = await shell(start);
      // Still failing, it says so again.
      await press('Load Tab Again');
      assert.ok(box.querySelector('[role="alert"]'));
      broken = false;
      await press('Load Tab Again');
      assert.equal(box.querySelector('[role="alert"]'), null);
      assert.match(box.textContent, /The page/);
      await done();
    });
  });
}

test('the window draws every tab’s page inside one', () => {
  const shellSource = readFileSync(
    path.join(import.meta.dirname, '../../renderer/components/AppShell.tsx'),
    'utf8',
  );
  assert.match(
    shellSource,
    /<PageBoundary\s+path=\{pathOf\(active\)\}\s+onReload=\{\(\) => reload\(active\.id\)\}\s*>\s*<Routes>[\s\S]*<\/Routes>\s*<\/PageBoundary>/,
  );
});
