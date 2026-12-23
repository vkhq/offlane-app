// SPDX-License-Identifier: GPL-3.0-or-later
// Whose Space is it: a control's that has the focus, or the film's. Asked of
// the shared rule, and of what listens for Space on the whole window.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type { ReactNode } from 'react';

import {
  fire,
  loadFilm,
  open,
  page,
  settle,
  toolPages,
  view,
} from './toolPages';
import { FakeElement } from './fakeEventPage';

// Loaded after the fake page they are drawn in.
const require = createRequire(import.meta.filename);
const { createRoot } =
  require('react-dom/client') as typeof import('react-dom/client');
const { takesSpace, playsOnSpace } =
  require('../../renderer/toolkit/spaceKey') as typeof import('../../renderer/toolkit/spaceKey');
const { useEditorPlayback } =
  require('../../renderer/toolkit/editorVideo') as typeof import('../../renderer/toolkit/editorVideo');
const { PlayerModal } =
  require('../../renderer/toolkit/PlayerModal') as typeof import('../../renderer/toolkit/PlayerModal');
const { GifPlayerModal } =
  require('../../renderer/toolkit/GifView') as typeof import('../../renderer/toolkit/GifView');
const { TabBar } =
  require('../../renderer/components/TabBar') as typeof import('../../renderer/components/TabBar');

/** An element, with attributes, put in `under`. */
function put(
  tag: string,
  attributes: Record<string, string> = {},
  under: FakeElement = page.body,
) {
  const element = page.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  under.appendChild(element);
  return element;
}
const takes = (target: unknown, within?: FakeElement) =>
  takesSpace(target as EventTarget, within as unknown as Element);

/** Presses Space with the focus on `target`. */
const space = (target: FakeElement, more = {}) =>
  fire(target, 'keydown', { key: ' ', repeat: false, ...more });

let done: (() => Promise<void>)[] = [];
/** Draws `what` in a box of its own, until the test is over. */
async function draw(what: ReactNode) {
  const box = put('div');
  const root = createRoot(box as never);
  done.push(async () => {
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
  });
  await act(async () => root.render(what));
  await settle();
  return box;
}

/** How often a film was told to play. */
let plays = 0;
beforeEach(() => {
  plays = 0;
  Object.assign(FakeElement.prototype, {
    paused: true,
    play: async () => void plays++,
  });
});
afterEach(async () => {
  for (const undo of done) await undo();
  done = [];
  for (const left of page.body.children) page.body.removeChild(left);
});

describe('the shared rule', () => {
  for (const role of [
    'tab',
    'button',
    'link',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'checkbox',
    'radio',
    'switch',
    'slider',
    'spinbutton',
    'textbox',
    'combobox',
    'option',
  ]) {
    test(`a ${role} has it, and what is inside one`, () => {
      const control = put('div', { role });
      assert.equal(takes(control), true);
      assert.equal(takes(put('span', {}, control)), true);
    });
  }
  for (const tag of ['input', 'textarea', 'select', 'button', 'summary', 'a']) {
    test(`a <${tag}> has it`, () => assert.equal(takes(put(tag)), true));
  }
  test('text being edited has it, and text that only shows does not', () => {
    assert.equal(takes(put('div', { contenteditable: 'true' })), true);
    assert.equal(takes(put('div', { contenteditable: '' })), true);
    assert.equal(takes(put('div', { contenteditable: 'false' })), false);
  });
  test('the film, the page and nothing leave it to the film', () => {
    assert.equal(takes(put('video')), false);
    assert.equal(takes(put('div', { role: 'group' })), false);
    assert.equal(takes(page.body), false);
    assert.equal(takes(page), false);
    assert.equal(takes(view), false);
    assert.equal(takes(null), false);
  });
  test('in a player, only its own controls have it', () => {
    const behind = put('button');
    const frame = put('div', { role: 'dialog' });
    assert.equal(takes(frame, frame), false);
    assert.equal(takes(put('video', {}, frame), frame), false);
    assert.equal(takes(behind, frame), false);
    assert.equal(takes(put('button', {}, frame), frame), true);
    // From the page, a dialog keeps its keys.
    assert.equal(takes(frame), true);
  });
  test('a bar of the film plays it, once for a key held down', () => {
    let played = 0;
    const press = (more = {}) => {
      let stopped = false;
      playsOnSpace(() => played++)({
        key: ' ',
        preventDefault: () => (stopped = true),
        ...more,
      } as never);
      return stopped;
    };
    assert.equal(press(), true);
    assert.equal(press({ repeat: true }), true);
    assert.equal(press({ key: 'ArrowLeft' }), false);
    assert.equal(press({ metaKey: true }), false);
    assert.equal(played, 1);
  });
});

describe('an editor’s film', () => {
  function Film() {
    const { videoProps } = useEditorPlayback('film');
    return createElement('video', videoProps as object);
  }
  /** The film, loaded, with other things on the page beside it. */
  async function film() {
    const box = await draw(createElement(Film));
    const [video] = box.querySelectorAll('video');
    Object.assign(video!, { duration: 8, currentTime: 0 });
    await fire(video!, 'loadedmetadata');
    return video!;
  }

  for (const [name, tag, attributes] of [
    ['a tab', 'div', { role: 'tab', tabindex: '0' }],
    ['a button', 'button', {}],
    ['a field', 'input', {}],
    ['a menu item', 'div', { role: 'menuitem' }],
    ['a checkbox', 'span', { role: 'checkbox' }],
    ['a slider', 'span', { role: 'slider' }],
  ] as [string, string, Record<string, string>][]) {
    test(`leaves Space to ${name} with the focus`, async () => {
      await film();
      const control = put(tag, attributes);
      control.focus();
      const event = await space(control);
      assert.equal(plays, 0);
      assert.equal(event.defaultPrevented, false);
    });
  }
  test('plays with the focus on the film, and on nothing', async () => {
    const video = await film();
    await space(video);
    assert.equal(plays, 1);
    await space(page.body);
    assert.equal(plays, 2);
    // Held down, it plays once.
    await space(page.body, { repeat: true });
    assert.equal(plays, 2);
  });
});

describe('a tool with a film or a canvas', () => {
  // Every tool, so that one added later doesn't take Space from a tab.
  for (const one of toolPages) {
    test(`${one.tool.name} leaves Space to a tab`, async () => {
      const kind = one.tool.accepts?.[0];
      const shown = await open(one, 'space', {
        items:
          kind === 'video'
            ? [{ kind: 'saved-file', token: 't', name: 'film.mp4', size: 1 }]
            : [],
      });
      await loadFilm(shown.box, 8);
      const tab = put('div', { role: 'tab', tabindex: '0' });
      tab.focus();
      const event = await space(tab);
      await shown.close();
      assert.equal(event.defaultPrevented, false);
      assert.equal(plays, 0);
    });
  }
  test('Trim Video plays with the focus on nothing, or its playhead', async () => {
    const trim = toolPages.find(({ tool }) => tool.id === 'trim-video')!;
    const shown = await open(trim, 'space', {
      items: [{ kind: 'saved-file', token: 't', name: 'film.mp4', size: 1 }],
    });
    assert.ok(await loadFilm(shown.box, 8));
    assert.equal((await space(page.body)).defaultPrevented, true);
    assert.equal(plays, 1);
    const playhead = shown.box.querySelector('[aria-label="Playhead"]')!;
    assert.equal((await space(playhead)).defaultPrevented, true);
    assert.equal(plays, 2);
    await shown.close();
  });
});

test('a tab in the tab bar opens with Space, as with Return', async () => {
  const chosen: string[] = [];
  const tab = (id: string, path: string) => ({ id, entries: [path], index: 0 });
  const box = await draw(
    createElement(TabBar, {
      tabs: [tab('home', '/'), tab('one', '/history'), tab('two', '/history')],
      activeId: 'one',
      busy: new Map(),
      names: new Map(),
      dots: new Map(),
      onSelect: (id: string) => void chosen.push(id),
      onClose: () => {},
      onMove: () => {},
      onMenu: () => {},
      onNew: () => {},
      sidebarShown: true,
      onToggleSidebar: () => {},
    }),
  );
  const tabs = box.querySelectorAll('[role="tab"]');
  const last = tabs.at(-1)!;
  assert.equal((await space(last)).defaultPrevented, true);
  await fire(last, 'keydown', { key: 'Enter' });
  await fire(last, 'keydown', { key: 'a' });
  assert.deepEqual(chosen, ['two', 'two']);
});

describe('the player over the page', () => {
  test('plays unless one of its own controls has the focus', async () => {
    const behind = put('button');
    await draw(
      createElement(PlayerModal, {
        file: {
          id: 'film',
          prepare: async () => ({ url: 'film:', subtitles: [], audio: [] }),
          cancel() {},
          onProgress: () => () => {},
        } as never,
        title: 'Film',
        onClose: () => {},
      }),
    );
    const frame = page.querySelector('[role="dialog"]')!;
    await space(frame);
    assert.equal(plays, 1);
    await space(behind);
    assert.equal(plays, 2);
    await space(frame.querySelector('button')!);
    assert.equal(plays, 2);
    // Its bar plays it, and only once.
    await space(frame.querySelector('[role="slider"]')!);
    assert.equal(plays, 3);
  });

  test('a GIF’s leaves Space to its own buttons', async () => {
    const behind = put('button');
    await draw(
      createElement(GifPlayerModal, {
        load: () => new Promise<never>(() => {}),
        title: 'GIF',
        onClose: () => {},
      }),
    );
    const frame = page.querySelector('[role="dialog"]')!;
    assert.equal((await space(frame)).defaultPrevented, true);
    assert.equal((await space(behind)).defaultPrevented, true);
    const close = frame.querySelector('button')!;
    assert.equal((await space(close)).defaultPrevented, false);
  });
});
