// What VoiceOver is told about the main window's tab strip: each tab is a
// tab, and its close button stays one to press beside it, with one tab open
// as with several. Drawn to markup, as the page draws it before any effect
// runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.filename);

/** Puts `exports` in place of the module at `path`, which the page's
 *  bundler would gather and which isn't here. */
function stand(path: string, exports: object) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.filename = resolved;
  stub.loaded = true;
  stub.exports = exports;
  require.cache[resolved] = stub;
}

const Icon = () => null;
stand('../../renderer/tools', { tools: [] });
stand('../../renderer/components/Sidebar', {
  pages: [
    { to: '/', name: 'Home', icon: Icon },
    { to: '/history', name: 'History', icon: Icon },
  ],
});

const { TabBar } =
  require('../../renderer/components/TabBar') as typeof import('../../renderer/components/TabBar');

const tab = (id: string, path = '/history') => ({
  id,
  entries: [path],
  index: 0,
});

const draw = (
  tabs: ReturnType<typeof tab>[],
  activeId: string,
  names: ReadonlyMap<string, { label: string; title: string }> = new Map(),
) =>
  renderToStaticMarkup(
    createElement(TabBar, {
      tabs: [tab('home', '/'), ...tabs],
      activeId,
      busy: new Map(),
      names,
      dots: new Map(),
      onSelect: () => {},
      onClose: () => {},
      onMove: () => {},
      onMenu: () => {},
      onNew: () => {},
      sidebarShown: true,
      onToggleSidebar: () => {},
    }),
  );

/** Elements that are never closed. */
const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);

/** For each close button, the roles of the elements around it, from the
 *  outside in ("" where one has none). */
function aroundCloseButtons(html: string): string[][] {
  const open: string[] = [];
  const found: string[][] = [];
  for (const [, close, name, rest, selfClosed] of html.matchAll(
    /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    if (name === 'button' && /aria-label="Close /.test(rest)) {
      found.push([...open]);
    }
    const role = /\srole="([^"]*)"/.exec(rest)?.[1] ?? '';
    if (!selfClosed && !VOID.has(name)) open.push(role);
  }
  return found;
}

describe('the tab strip', () => {
  for (const [count, tabs] of [
    ['one tab', [tab('a')]],
    ['two tabs', [tab('a'), tab('b')]],
  ] as const) {
    test(`with ${count} open, each close button is beside its tab, not in it`, () => {
      const html = draw([...tabs], 'a');
      const around = aroundCloseButtons(html);
      assert.equal(around.length, tabs.length);
      for (const roles of around) {
        // Inside the strip, but not inside a tab, whose children are only
        // a picture of it.
        assert.ok(roles.includes('tablist'));
        assert.ok(!roles.includes('tab'));
      }
      const buttons = [
        ...html.matchAll(/<button[^>]*aria-label="Close [^"]*"/g),
      ];
      for (const [button] of buttons) {
        assert.doesNotMatch(button, /aria-hidden|disabled|tabindex="-1"/);
      }
    });
  }

  test('each tab is a tab, the selected one said so, named without its button', () => {
    const html = draw([tab('a'), tab('b')], 'b');
    const tabs = [...html.matchAll(/<div[^>]*role="tab"[^>]*>/g)].map(
      ([tag]) => tag,
    );
    assert.equal(tabs.length, 2);
    assert.deepEqual(
      tabs.map((tag) => /aria-selected="([^"]*)"/.exec(tag)?.[1]),
      ['false', 'true'],
    );
    // Reached by ⇥, and named by what it shows.
    for (const tag of tabs) assert.match(tag, /tabindex="0"/);
    const first = html.slice(html.indexOf(tabs[0]));
    const inside = first.slice(0, first.indexOf('</div>'));
    assert.match(inside, /History/);
    assert.doesNotMatch(inside, /Close/);
  });

  test('names each close button from the tab’s full name, as its help is', () => {
    const html = draw(
      [tab('a')],
      'a',
      new Map([
        [
          'a',
          {
            label: 'look-pic.png · Rotate',
            title: 'look-pic.png · Rotate Images',
          },
        ],
      ]),
    );
    const button = /<button[^>]*aria-label="(Close [^"]*)"/.exec(html)?.[1];
    assert.equal(button, 'Close look-pic.png · Rotate Images');
    // The tab still shows the shortened name, and its help the full one.
    assert.match(html, />look-pic.png · Rotate</);
    assert.match(html, /title="look-pic.png · Rotate Images"/);
  });

  test('keeps each tab’s id on the slot the strip measures and drags', () => {
    const html = draw([tab('a'), tab('b')], 'a');
    const slots = [...html.matchAll(/<div[^>]*data-tab-id="([^"]*)"[^>]*>/g)];
    assert.deepEqual(
      slots.map(([, id]) => id),
      ['a', 'b'],
    );
    // The slot holds the tab and its button.
    for (const [slot] of slots) assert.doesNotMatch(slot, /role="tab"/);
  });
});
