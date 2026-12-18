// SPDX-License-Identifier: GPL-3.0-or-later
// The main window follows macOS's appearance: main reads it and tells the
// page, and the page puts its root in the dark class, under which every
// colour token has its dark value. A screen drawn in it switches at once
// when macOS does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import { AppLookKeeper } from '../../main/appLook';

import {
  appLookArg,
  appLookFromArgs,
  appLookOf,
  type AppLook,
  lookAtLoad,
  lookRelay,
  materialArg,
  materialFollowsFromArgs,
} from '../../shared/appLook';
import type { OfflaneFolderApi } from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement } from './fakePage';

/** The colour tokens with a dark value, by name. */
const dark = new Set(
  readFileSync(
    path.join(import.meta.dirname, '../../renderer/theme.css'),
    'utf8',
  )
    .split(':root.dark {')[1]
    .matchAll(/^\s*(--color-[a-z0-9-]+):/gm)
    .map(([, name]) => name),
);

describe('the look as main and the page pass it', () => {
  test('is one of two names, exactly', () => {
    assert.equal(appLookOf('dark'), 'dark');
    assert.equal(appLookOf('light'), 'light');
    for (const raw of ['Dark', 'dim', '', null, 1, {}, undefined]) {
      assert.equal(appLookOf(raw), null);
    }
  });

  test('a window made with a look reads it back from its arguments', () => {
    assert.equal(appLookFromArgs(['electron', appLookArg('dark')]), 'dark');
    assert.equal(
      appLookFromArgs([appLookArg('dark'), appLookArg('light')]),
      'light',
    );
    assert.equal(appLookFromArgs(['electron', '--offlane-look=sepia']), null);
    assert.equal(appLookFromArgs(['electron']), null);
  });
});

describe('the look as the preload keeps it', () => {
  test('a page loaded again is drawn in the look now, not the one its window was made in', () => {
    const made = ['electron', appLookArg('light')];
    assert.equal(
      lookAtLoad(() => 'dark', made),
      'dark',
    );
    // Main not answering, or answering nothing it knows: the window's own.
    assert.equal(
      lookAtLoad(() => {
        throw new Error('no answer');
      }, made),
      'light',
    );
    assert.equal(
      lookAtLoad(() => null, ['electron', appLookArg('dark')]),
      'dark',
    );
    assert.equal(
      lookAtLoad(() => undefined, ['electron']),
      'light',
    );
  });

  test('every listener is told, even when one before it throws', () => {
    const reported: unknown[] = [];
    const relay = lookRelay('light', (error) => reported.push(error));
    const told: string[] = [];
    relay.subscribe((look) => told.push(`a:${look}`));
    relay.subscribe((look) => {
      if (look === 'dark') throw new Error('broken listener');
    });
    const stop = relay.subscribe((look) => told.push(`c:${look}`));
    relay.set('dark');
    assert.deepEqual(told, ['a:light', 'c:light', 'a:dark', 'c:dark']);
    assert.equal(reported.length, 1);
    // Nothing that isn't a look, and no look that is the same, is told.
    relay.set('sepia');
    relay.set('dark');
    assert.equal(told.length, 4);
    stop();
    relay.set('light');
    assert.deepEqual(told.slice(4), ['a:light']);
  });

  test('a listener that throws as it starts listening is reported, and still listens', () => {
    const reported: unknown[] = [];
    const relay = lookRelay('dark', (error) => reported.push(error));
    let calls = 0;
    relay.subscribe(() => {
      calls++;
      throw new Error('broken');
    });
    relay.set('light');
    assert.equal(calls, 2);
    assert.equal(reported.length, 2);
  });

  test('says whether the window’s material follows macOS', () => {
    assert.equal(materialFollowsFromArgs(['x', materialArg(true)]), true);
    assert.equal(materialFollowsFromArgs(['x', materialArg(false)]), false);
    assert.equal(materialFollowsFromArgs(['x']), false);
  });
});

describe('main keeping the window’s look', () => {
  function keeper(startDark: boolean) {
    let systemDark = startDark;
    const told: AppLook[] = [];
    const keeper = new AppLookKeeper({
      systemDark: () => systemDark,
      tell: (look) => told.push(look),
    });
    return {
      keeper,
      told,
      setDark: (on: boolean) => {
        systemDark = on;
      },
    };
  }

  test('a new window is made in the look macOS is in', () => {
    assert.equal(keeper(true).keeper.now(), 'dark');
    assert.equal(keeper(false).keeper.now(), 'light');
  });

  test('a page is told its look each time it loads', () => {
    const { keeper: k, told } = keeper(true);
    k.pageLoaded();
    k.pageLoaded();
    assert.deepEqual(told, ['dark', 'dark']);
  });

  test('macOS changing is told once, and a notice that changed nothing isn’t', () => {
    const { keeper: k, told, setDark } = keeper(false);
    k.pageLoaded();
    k.systemChanged();
    setDark(true);
    k.systemChanged();
    k.systemChanged();
    setDark(false);
    k.systemChanged();
    assert.deepEqual(told, ['light', 'dark', 'light']);
  });
});

describe('a screen drawn while macOS switches', () => {
  let page: FakeDocument;
  let followLook: typeof import('../../renderer/appLook').followLook;
  let useAppLook: typeof import('../../renderer/appLook').useAppLook;
  let createRoot: typeof import('react-dom/client').createRoot;
  let FolderSteps: typeof import('../../renderer/settings/folder/FolderSteps').FolderSteps;

  /** The root's classes, as the page's `classList` reads and sets them. */
  function classesOf(element: FakeElement) {
    const read = () =>
      new Set((element.getAttribute('class') ?? '').split(' ').filter(Boolean));
    return {
      toggle(token: string, force?: boolean) {
        const classes = read();
        const on = force ?? !classes.has(token);
        if (on) classes.add(token);
        else classes.delete(token);
        element.setAttribute('class', [...classes].join(' '));
        return on;
      },
    };
  }

  before(async () => {
    page = new FakeDocument();
    // The folder's screens ask main how things stand; here nothing answers.
    const never = () => new Promise<never>(() => {});
    const offlaneFolder = new Proxy({}, { get: () => never });
    const view = {
      document: page,
      offlaneFolder: offlaneFolder as OfflaneFolderApi,
      usage: {},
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
    ({ followLook, useAppLook } = await import('../../renderer/appLook'));
    ({ createRoot } = await import('react-dom/client'));
    ({ FolderSteps } =
      await import('../../renderer/settings/folder/FolderSteps'));
  });

  /** Every class under `element`. */
  function classesUnder(element: FakeElement): string[] {
    return [
      ...(element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean),
      ...element.children.flatMap(classesUnder),
    ];
  }

  /** The colour a utility class draws with, by name, if it draws one. */
  function colourOf(utility: string): string | null {
    const bare = utility
      .split(':')
      .at(-1)!
      .replace(/\/\d+$/, '');
    const found =
      /^(?:bg|text|border|ring-offset|ring|outline|fill|stroke|divide|from|via|to|caret|accent|decoration|placeholder)-([a-z][a-z0-9-]*)$/.exec(
        bare,
      )?.[1];
    if (!found) return null;
    // Sizes, sides, styles and alignments share the prefixes.
    if (
      /^(?:x|y|t|b|l|r|s|e|\d|xs|sm|base|lg|xl|\dxl|left|right|center|start|end|justify|none|solid|dashed|dotted|double|inset|hidden|clip|ellipsis|wrap|nowrap|balance|pretty|cover|contain|auto|fixed|local|scroll|repeat|no-repeat|linear|radial|conic|origin|top|bottom)(?:-|$)/.test(
        found,
      )
    )
      return null;
    return found;
  }

  test('a colour utility is told from a size or a side', () => {
    assert.equal(colourOf('text-red-600'), 'red-600');
    assert.equal(colourOf('hover:bg-ink/5'), 'ink');
    assert.equal(colourOf('ring-offset-canvas'), 'canvas');
    for (const other of ['text-[13px]', 'text-xs', 'border-b', 'ring-2']) {
      assert.equal(colourOf(other), null, other);
    }
  });

  test('switches the root and redraws what draws its own colours', async () => {
    // The bridge as the preload offers it: the look now, then each change.
    let look: AppLook = 'light';
    const listeners = new Set<(look: AppLook) => void>();
    const bridge = {
      onLook(cb: (look: AppLook) => void) {
        listeners.add(cb);
        cb(look);
        return () => listeners.delete(cb);
      },
    };
    const switchTo = (next: AppLook) => {
      look = next;
      for (const listener of listeners) listener(next);
    };

    const root = page.documentElement;
    root.setAttribute('class', 'vibrant');
    const stop = followLook({ classList: classesOf(root) }, bridge);
    assert.equal(root.getAttribute('class'), 'vibrant');

    // A part drawing its own pixels from the page's colours, as the
    // waveform does, and a part drawn with tokens alone.
    let draws = 0;
    function Wave() {
      const drawn = useAppLook();
      draws++;
      return createElement('canvas', { 'data-look': drawn });
    }
    // And a real screen: the Offlane folder's first one, as Settings
    // shows it.
    function Card() {
      return createElement(
        'div',
        { className: 'bg-canvas text-ink' },
        createElement(Wave),
        createElement(FolderSteps, { keepsResults: true, onDone: () => {} }),
      );
    }
    const host = page.createElement('div');
    page.body.appendChild(host);
    const reactRoot = createRoot(host as unknown as Element);
    await act(async () => reactRoot.render(createElement(Card)));
    const canvas = () => host.querySelector('canvas');
    assert.equal(canvas()?.getAttribute('data-look'), 'light');
    const before = draws;

    // Every colour the screen draws with is a token, which has a dark
    // value; none is fixed in one look.
    const drawn = classesUnder(page.body as FakeElement);
    assert.ok(drawn.length > 20, 'the screen was drawn');
    const fixed = [
      ...new Set(
        drawn.filter((utility) => {
          const colour = colourOf(utility);
          return (
            colour !== null &&
            !['transparent', 'current', 'inherit'].includes(colour) &&
            !dark.has(`--color-${colour}`)
          );
        }),
      ),
    ];
    assert.deepEqual(fixed, []);
    const markup = JSON.stringify(drawn);

    await act(async () => switchTo('dark'));
    assert.equal(root.getAttribute('class'), 'vibrant dark');
    assert.equal(canvas()?.getAttribute('data-look'), 'dark');
    assert.ok(draws > before, 'the part was drawn again');
    // The screen itself is the same markup: its tokens change under it.
    assert.equal(
      JSON.stringify(classesUnder(page.body as FakeElement)),
      markup,
    );

    await act(async () => switchTo('light'));
    assert.equal(root.getAttribute('class'), 'vibrant');
    assert.equal(canvas()?.getAttribute('data-look'), 'light');

    // Once stopped, a change is no longer followed.
    stop();
    switchTo('dark');
    assert.equal(root.getAttribute('class'), 'vibrant');
    await act(async () => reactRoot.unmount());
  });

  test('without the app’s bridge, follows the browser’s colour scheme', () => {
    const element = page.createElement('html');
    let matches = true;
    let changed: (() => void) | null = null;
    const scheme = {
      get matches() {
        return matches;
      },
      addEventListener: (_type: 'change', cb: () => void) => {
        changed = cb;
      },
      removeEventListener: () => {
        changed = null;
      },
    };
    const stop = followLook(
      { classList: classesOf(element) },
      undefined,
      scheme,
    );
    assert.equal(element.getAttribute('class'), 'dark');
    matches = false;
    (changed as (() => void) | null)?.();
    assert.equal(element.getAttribute('class'), '');
    stop();
    assert.equal(changed, null);
    // Neither: light.
    const plain = page.createElement('html');
    followLook({ classList: classesOf(plain) }, undefined);
    assert.equal(plain.getAttribute('class'), '');
  });
});
