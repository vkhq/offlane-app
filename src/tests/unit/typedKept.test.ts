// SPDX-License-Identifier: GPL-3.0-or-later
// What is typed in a field and not entered is kept when its page goes: its
// tab is left or closed, or the window closes, in the whole window with the
// app's own pages.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { PageSaves } from '../../main/pageSaves';
import {
  readTabValue,
  snapshotTab,
  writeTabValue,
} from '../../renderer/tabState';
import { createElement } from 'react';

import { FakeEvent, type FakeElement } from './fakeEventPage';
import { drawn, openWindow, rest, withPage } from './tabsShell';
import { buttons, menu, page, quiet, toolPages, view } from './toolPages';

const require = createRequire(import.meta.filename);
const drawnHere = [
  'pdf-to-images',
  'split-pdf',
  'crop-pdf',
  'delete-pages',
  'extract-pages',
  'trim-video',
  'trim-audio',
  'compress-pdf',
  'cut-by-words',
];
for (const id of drawnHere) {
  withPage(toolPages.find(({ tool }) => tool.id === id)!);
}

const { createRoot } =
  require('react-dom/client') as typeof import('react-dom/client');
const { TextField } =
  require('../../tools/images/mark-up-image/TextField') as typeof import('../../tools/images/mark-up-image/TextField');

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;

Object.assign(Object.getPrototypeOf(page.createElement('i')), { select() {} });

/** History, as main keeps it: each session's state, by id. */
const kept = new Map<string, Record<string, unknown>>();

/** Main's side of closing the window: what the page says is to be saved,
 *  and how it is asked to save it. */
let saves: PageSaves;
let saveNow = () => {};

const app = view.app as object;
const sessions = view.sessions as object;
const pdf = {
  id: 'pdf',
  name: 'paper.pdf',
  bytes: 10,
  version: 1,
  pages: Array.from({ length: 12 }, (_, at) => ({
    width: 600,
    height: 800,
    turn: 0,
    label: String(at + 1),
  })),
  limits: { print: true, copy: true, edit: true },
  encrypted: 'no',
};
view.pdf = quiet({
  open: async () => ({ state: 'ready', info: pdf }),
  onDisk: async () => 'same',
});

beforeEach(() => {
  saves = new PageSaves(() => saveNow());
  view.app = new Proxy(app, {
    get: (target, name) => {
      if (name === 'setSaving') return (on: boolean) => saves.set(on);
      if (name === 'onSaveNow') {
        return (heard: () => void) => {
          saveNow = heard;
          return () => (saveNow = () => {});
        };
      }
      return Reflect.get(target, name) as unknown;
    },
  });
  view.sessions = new Proxy(sessions, {
    get: (target, name) => {
      if (name === 'save') {
        // Main takes a moment to write it.
        return async (session: { id: string; state: string }) => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          kept.set(session.id, JSON.parse(session.state));
        };
      }
      return Reflect.get(target, name) as unknown;
    },
  });
});
afterEach(async () => {
  await shell.close();
  kept.clear();
  menu.choose = () => null;
});

const fileOf = (name: string) => ({
  kind: 'saved-file',
  token: 'first',
  name,
  size: 10,
  type: '',
});

/** Opens the tool with a file, beside another tab. A film's session starts
 *  as it is added; a PDF's at its first change. */
async function opened(tool: string) {
  const film = /^(trim|cut)-/.test(tool);
  shell = await openWindow(
    [
      { id: 'other', entries: ['/trim'] },
      { id: 'tab', entries: [`/${tool}${film ? '?session_id=film' : ''}`] },
    ],
    'other',
  );
  for (const [key, value] of Object.entries({
    items: [fileOf(film ? 'film.mp4' : 'paper.pdf')],
    ...(film && { session: 'film' }),
  })) {
    writeTabValue('tab', `/${tool}`, key, value);
  }
  shell.select('tab');
  await rest();
}

/** The field named `label`. */
function field(label: string | RegExp): FakeElement {
  // A menu's fields are on the page's body, outside the window's box.
  const found = page.body.querySelectorAll('input').find((input) => {
    const said =
      input.getAttribute('aria-label') ?? input.parentNode?.textContent ?? '';
    return typeof label === 'string' ? said === label : label.test(said);
  });
  assert.ok(found, `no field ${String(label)}`);
  return found;
}
/** Types in a field, and doesn't leave it. */
async function typeIn(into: FakeElement, text: string) {
  into.dispatch(new FakeEvent('focusin', into, null));
  await rest();
  // As a field that names no type is on a real page.
  if (!into.getAttribute('type')) into.setAttribute('type', 'text');
  Object.assign(into, { value: text });
  into.dispatch(new FakeEvent('input', into, null));
  await rest();
}

/** The window is asked to close, as ⌘W, ⌘Q and the red button do; what
 *  History has once it does, and how long it waited. */
async function closed() {
  const from = performance.now();
  await saves.settled();
  return { states: [...kept.values()], took: performance.now() - from };
}
async function pressed(what: string | RegExp) {
  const [button] = buttons(shell.box, what);
  assert.ok(button, `no ${String(what)}`);
  await shell.press(button);
}
/** Goes to the tab beside, and comes back. */
async function awayAndBack() {
  shell.select('other');
  await rest();
  shell.select('tab');
  await rest();
}

type Held = Record<string, unknown>;
const cropped = (state: Held) =>
  (state.box as { box?: number[] } | null)?.box?.map(Math.round);
const optionOf = (state: Held, key: string) => (state.values as Held)?.[key];

/** Every kind of field whose text waits for Return: how to come to it, what
 *  is typed, what the tab then has, and what can't be used. */
const fields: {
  name: string;
  tool: string;
  /** What is pressed for the field to be there. */
  first?: RegExp;
  label: string | RegExp;
  text: string;
  /** What the tab, and History, have of it. */
  has: (state: Held) => unknown;
  is: unknown;
  /** Closing the tab then asks about it, as unsaved work. */
  asks?: boolean;
  /** Text a blur drops. */
  bad?: string;
}[] = [
  {
    name: 'the pages of PDF to Images',
    tool: 'pdf-to-images',
    label: 'Pages',
    text: '2-5',
    has: ({ pages }) => pages,
    is: '2-5',
  },
  {
    name: 'the pages of Delete Pages',
    tool: 'delete-pages',
    label: 'Pages to Delete',
    text: '2-5',
    has: ({ pages }) => pages,
    is: '2-5',
  },
  {
    name: 'the pages of Extract Pages',
    tool: 'extract-pages',
    label: 'Pages to Extract',
    text: '2-5',
    has: ({ pages }) => pages,
    is: '2-5',
  },
  {
    name: 'a part’s name in Split PDF',
    tool: 'split-pdf',
    first: /^Every Page$/,
    label: /^Name of Part 1$|Part 1/,
    text: 'Cover',
    has: ({ names }) => Object.values((names as Held) ?? {}),
    is: ['Cover'],
  },
  {
    name: 'a margin in Crop Pages',
    tool: 'crop-pdf',
    label: /^mm$/,
    text: '20',
    has: cropped,
    // 20 mm off one side of a page 800 points high.
    is: [0, 57, 600, 743],
    asks: true,
    bad: '-4',
  },
  {
    name: 'the End of Trim Video',
    tool: 'trim-video',
    first: /^End/,
    label: 'End',
    text: '0:07.5',
    has: (state) => optionOf(state, 'end'),
    is: 7.5,
    bad: 'soon',
  },
  {
    name: 'the Start of Trim Audio',
    tool: 'trim-audio',
    first: /^Start0/,
    label: 'Start',
    text: '2',
    has: (state) => optionOf(state, 'start'),
    is: 2,
    bad: 'soon',
  },
];

/** Opens the field's tool, and types in it without entering that. */
async function typing(one: (typeof fields)[number], text = one.text) {
  await opened(one.tool);
  if (one.first) await pressed(one.first);
  await typeIn(field(one.label), text);
}
const now = (tool: string) => snapshotTab('tab', `/${tool}`);

describe('what is typed and not entered is kept', () => {
  for (const one of fields) {
    describe(one.name, () => {
      test('when another tab is shown', async () => {
        await typing(one);
        await awayAndBack();
        assert.deepEqual(one.has(now(one.tool)), one.is);
      });

      test('when the window closes', async () => {
        await typing(one);
        const { states, took } = await closed();
        assert.equal(states.length, 1);
        assert.deepEqual(one.has(states[0]!), one.is);
        assert.ok(took < 1000, `the window waited ${took} ms`);
      });

      test('when its tab closes', async () => {
        await typing(one);
        await pressed(/^Close (paper|film)/);
        // What was typed may be work to ask about first, which is as the
        // person entering it would be asked.
        const asked = buttons(page.body, 'Close Without Saving');
        assert.equal(asked.length > 0, !!one.asks);
        if (asked[0]) await shell.press(asked[0]);
        await closed();
        assert.deepEqual([...kept.values()].map(one.has), [one.is]);
      });

      const { bad } = one;
      if (!bad) return;
      test('but text it can’t use is dropped, and not waited for', async () => {
        await typing(one, bad);
        const before = one.has(now(one.tool));
        const { took } = await closed();
        assert.ok(took < 1000, `the window waited ${took} ms`);
        await awayAndBack();
        assert.deepEqual(one.has(now(one.tool)), before);
      });
    });
  }
});

/** The words of a film, for Cut by Words. */
const heard = {
  words: ['Hello', 'their', 'friend'].map((text, at) => ({
    text,
    start: at,
    end: at + 0.9,
  })),
  language: 'en',
  engine: 'fake',
  source: 'heard',
  print: 'print',
  from: 0,
  total: 3,
  next: null,
};
/** Fires a key at `at`. */
async function key(at: FakeElement, name: string) {
  at.dispatch(Object.assign(new FakeEvent('keydown', at, null), { key: name }));
  await rest();
}

describe('a word being corrected in Cut by Words', () => {
  /** The words put right, by their place. */
  const fixes = () => {
    const kept = readTabValue('tab', '/cut-by-words', 'view:cut-words') as {
      edits: { fixes: Map<number, string> };
    };
    return [...kept.edits.fixes];
  };
  async function correcting(text: string) {
    view.cutWords = { words: async () => heard, stop: async () => {} };
    await opened('cut-by-words');
    const [film] = shell.box.querySelectorAll('video');
    Object.assign(film!, { duration: 10, currentTime: 0, paused: true });
    film!.dispatch(new FakeEvent('loadedmetadata', film!, null));
    await rest();
    const grid = shell.box.querySelector('[role="grid"]')!;
    // The last word struck out, as a plan without a cut is none; then the
    // first chosen.
    for (const name of 'Right Right Right Backspace Left Left'.split(' ')) {
      await key(grid, name === 'Backspace' ? name : `Arrow${name}`);
    }
    await pressed(/^Correct Word/);
    const form = shell.box
      .querySelectorAll('form')
      .find((one) => /was/.test(one.textContent))!;
    const into = form.querySelector('input')!;
    await typeIn(into, text);
    return { grid };
  }

  test('is kept when another tab is shown', async () => {
    await correcting('Hullo');
    await awayAndBack();
    assert.deepEqual(fixes(), [[0, 'Hullo']]);
  });
  test('is in History when the window closes', async () => {
    await correcting('Hullo');
    const { states } = await closed();
    const { cuts } = states[0]!.values as { cuts: string };
    assert.match(cuts, /Hullo/);
  });
  test('is asked about when its tab closes', async () => {
    await correcting('Hullo');
    await pressed(/^Close film/);
    assert.equal(buttons(page.body, 'Close Without Saving').length, 1);
  });
  test('is never put in place of another word chosen since', async () => {
    const { grid } = await correcting('Hullo');
    await key(grid, 'ArrowRight');
    await awayAndBack();
    assert.deepEqual(fixes(), []);
  });
});

test('the page compared in Compress PDF is the one typed', async () => {
  await opened('compress-pdf');
  const number = shell.box
    .querySelectorAll('input')
    .find((input) => (input as unknown as { value?: string }).value === '1')!;
  await typeIn(number, '4');
  await awayAndBack();
  assert.equal(now('compress-pdf').page, 3);
});

test('a part’s name typed over its label on the Board is kept', async () => {
  await opened('split-pdf');
  await pressed(/^Every Page$/);
  const label = page.body
    .querySelectorAll('button')
    .find((one) => /Click to Rename/.test(one.getAttribute('title') ?? ''))!;
  await shell.press(label);
  const over = page.body
    .querySelectorAll('input')
    .find((one) => one.getAttribute('aria-label') === 'Name of Part 1')!;
  await typeIn(over, 'Cover');
  const { states } = await closed();
  assert.deepEqual(Object.values(states[0]!.names as Held), ['Cover']);
});

test('words typed on a picture are kept once as they go', async () => {
  const kinds: [string, (string | null)[]][] = [
    ['Look here', ['Look here']],
    // As it was: there is nothing to keep.
    ['', []],
  ];
  for (const [text, was] of kinds) {
    const done: (string | null)[] = [];
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    root.render(
      createElement(TextField, {
        at: [0, 0],
        initial: '',
        colour: '#000000',
        size: 20,
        zoom: 1,
        onDone: (words) => done.push(words),
      }),
    );
    await rest();
    const [into] = box.querySelectorAll('textarea');
    if (text) await typeIn(into!, text);
    root.unmount();
    await rest();
    page.body.removeChild(box);
    assert.deepEqual(done, was);
  }
  await opened('pdf-to-images');
});

test('pages that can’t be read stay as they were typed', async () => {
  await typing(fields[0]!, '5-99x');
  await awayAndBack();
  assert.equal(now('pdf-to-images').pages, '5-99x');
  const { states } = await closed();
  assert.equal(states[0]!.pages, '5-99x');
});

test('a first change is in History when the window closes at once', async () => {
  await opened('pdf-to-images');
  const [jpeg] = buttons(shell.box, 'JPEG');
  // Nothing comes to rest in between.
  jpeg!.dispatch(
    Object.assign(new FakeEvent('click', jpeg!, null), {
      button: 0,
      detail: 1,
    }),
  );
  await drawn();
  const { states } = await closed();
  assert.deepEqual(
    states.map(({ format }) => format),
    ['JPEG'],
  );
});

test('typed on in after the window stayed open, it is kept again', async () => {
  const one = fields[0]!;
  await typing(one);
  await closed();
  await typeIn(field(one.label), '7-9');
  const { states } = await closed();
  assert.deepEqual(states.map(one.has), ['7-9']);
});

describe('an End past the video’s end is fitted to it, and taken once', () => {
  async function typedPast() {
    await opened('trim-video');
    const [film] = shell.box.querySelectorAll('video');
    Object.assign(film!, { duration: 10, currentTime: 0, paused: true });
    film!.dispatch(new FakeEvent('loadedmetadata', film!, null));
    await rest();
    await pressed(/^End/);
    await typeIn(field('End'), '5:00');
  }
  const end = (state: Held) => optionOf(state, 'end');

  test('when the window closes, which doesn’t wait for it again', async () => {
    await typedPast();
    const done = closed();
    // Drawn again while its save is under way.
    shell.select('tab');
    const { states, took } = await done;
    assert.deepEqual(states.map(end), [10]);
    assert.ok(took < 1000, `the window waited ${took} ms`);
  });
  test('when another tab is shown', async () => {
    await typedPast();
    await awayAndBack();
    assert.equal(end(now('trim-video')), 10);
  });
});

describe('starting over clears what is typed', () => {
  test('in Trim', async () => {
    const end = fields.find(({ tool }) => tool === 'trim-video')!;
    await typing(end);
    await pressed('Start Over');
    assert.deepEqual(now('trim-video').items, []);
    assert.notEqual(end.has(now('trim-video')), end.is);
  });
  test('in a PDF tool, by closing its file', async () => {
    for (const one of fields.filter(({ tool }) => !tool.startsWith('trim-'))) {
      await typing(one);
      menu.choose = (ids) => ids.find((id) => id.startsWith('close')) ?? null;
      await pressed(/: File Menu$/);
      assert.deepEqual(now(one.tool).items, [], one.name);
      assert.notDeepEqual(one.has(now(one.tool)), one.is, one.name);
      if (one.tool !== 'crop-pdf') await shell.close();
    }
  });
});
