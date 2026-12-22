// SPDX-License-Identifier: GPL-3.0-or-later
// The folder's screens opened from Settings › Offlane Folder end only when
// the person ends them. Each way they could go without that is tried here,
// in the order it would happen on a Mac:
// - the page that opened them drawn afresh, as Settings draws a group's
//   page again, or the window's focus reloads how the folder stands;
// - Settings showing another group, and coming back;
// - a press or an Escape while macOS's folder dialog is over the window,
//   or as it closes, which was meant for that dialog;
// - a click whose press began somewhere else, where that dialog's buttons
//   were, landing on Cancel, Back or Open Folder.
// The trace of what happened is kept too, and holds no path or name.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { act, createElement, Fragment } from 'react';
import {
  checkFolderTrace,
  type FolderTraceEntry,
} from '../../shared/folderTrace';
import { insideView } from '../../shared/folderOpening';
import {
  folderDetailsView,
  type FolderPickView,
  type OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const HOME = '/Users/someone';

type Listener = (event: unknown) => void;

let page: FakeDocument;
/** What the window tells the page, by event, as capture or not. */
const listeners: { name: string; fn: Listener; capture: boolean }[] = [];
/** What the page asked of main, by method. */
const asked: string[] = [];
/** The trace the page sent. */
const traced: FolderTraceEntry[] = [];
/** The folder dialog's answer, given when a test says so. */
let answerOpen: (pick: FolderPickView | null) => void = () => {};

/** A folder copied from another Mac, with a password. */
const COPIED: FolderPickView = {
  use: 'open',
  where: '~/Copied/Offlane',
  found: null,
  notes: [],
  inside: insideView({
    usedBy: 'other',
    macName: 'Studio Mac',
    locked: true,
    holds: [{ name: 'snippets', count: 3 }],
    short: [],
    setUpLike: true,
    savedAt: 1_765_000_000_000,
  }),
};

/** No folder in use yet, as Settings shows it. */
const NO_FOLDER = folderDetailsView(
  {
    path: null,
    state: 'none',
    words: 'No Offlane folder yet.',
    private: 'no-password',
    privateWords: 'Not saved to the folder until you set a password.',
    savedAt: null,
    waiting: 0,
    newer: 0,
    damaged: 0,
    newerIn: [],
    damagedIn: [],
    missingIn: [],
    notes: [],
    moving: null,
  },
  { home: HOME, suggested: `${HOME}/Offlane`, saveFolder: `${HOME}/Downloads` },
);

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** Whether a button can't be pressed now. */
const disabled = (button: FakeElement | undefined) =>
  button !== undefined && button.getAttribute('disabled') !== null;

/** The folder's screens open on the page: every dialog but Settings. */
function screens(): FakeElement[] {
  const all = (node: FakeNode): FakeElement[] => {
    const inner = node.childNodes.flatMap((child) => all(child));
    return node instanceof FakeElement && node.getAttribute('role') === 'dialog'
      ? [node, ...inner]
      : inner;
  };
  return all(page.body).filter(
    (each) => each.getAttribute('aria-label') !== 'Settings',
  );
}

/** The one screen open, with `title`. */
function theScreen(title: RegExp, at: string): FakeElement {
  const shown = screens();
  assert.equal(shown.length, 1, at);
  assert.match(shown[0].textContent, title, at);
  return shown[0];
}

type Props = {
  onPointerDown?: (event: unknown) => void;
  onClick?: (event: unknown) => void;
};

const propsOf = (button: FakeElement | undefined): Props => {
  assert.ok(button, 'the button is there');
  const props = Object.entries(button).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as Props | undefined;
  assert.ok(props?.onClick, 'the button can be pressed');
  return props;
};

/** A click on `button`, as the browser gives it, noting whether it was
 *  stopped. `pointer` is what made it: the mouse, or '' for the keyboard
 *  or VoiceOver. */
function click(button: FakeElement, pointer: 'mouse' | '') {
  const done = { prevented: false };
  const event = {
    currentTarget: button,
    detail: pointer === 'mouse' ? 1 : 0,
    nativeEvent: { pointerType: pointer },
    preventDefault() {
      done.prevented = true;
    },
  };
  return { event, done };
}

/** Presses `button` as a person would: with the mouse, the press beginning
 *  on it; or from the keyboard. Answers whether the click was stopped. */
async function press(
  button: FakeElement | undefined,
  how: 'mouse' | 'keyboard' = 'mouse',
): Promise<boolean> {
  const props = propsOf(button);
  const { event, done } = click(button!, how === 'mouse' ? 'mouse' : '');
  await act(async () => {
    if (how === 'mouse') props.onPointerDown?.(event);
    props.onClick?.(event);
  });
  await act(async () => {});
  return done.prevented;
}

/** A mouse click on `button` whose press began somewhere else: on
 *  `downOn`, or off the page, in macOS's folder dialog. */
async function strayClick(
  button: FakeElement | undefined,
  downOn?: FakeElement,
): Promise<boolean> {
  const props = propsOf(button);
  const { event, done } = click(button!, 'mouse');
  await act(async () => {
    if (downOn) propsOf(downOn).onPointerDown?.({ currentTarget: downOn });
    props.onClick?.(event);
  });
  await act(async () => {});
  return done.prevented;
}

/** A key pressed, heard by the window's listeners in the browser's order:
 *  those that capture it first, until one stops it. */
async function key(name: string) {
  let stopped = false;
  const event = {
    key: name,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  };
  await act(async () => {
    for (const capture of [true, false]) {
      for (const each of listeners.slice()) {
        if (stopped) return;
        if (each.name === 'keydown' && each.capture === capture) {
          each.fn(event);
        }
      }
    }
  });
  await act(async () => {});
}

/** The window comes to the front again, which reloads the page. */
async function toFront() {
  await act(async () => {
    for (const { name, fn } of listeners.slice()) if (name === 'focus') fn({});
  });
  await act(async () => new Promise((done) => setTimeout(done, 5)));
}

/** The folder dialog answers. */
async function answer(pick: FolderPickView | null) {
  await act(async () => answerOpen(pick));
  await act(async () => {});
}

/** Draws Settings on `group`, its page keyed by `column` as Settings keys
 *  it, and the folder's screens as the window draws them. */
let show: (group: 'folder' | 'other', column?: string) => Promise<void>;
let close: () => Promise<void>;

/** The moments of the trace that end or take away the screens. */
const ends = () =>
  traced
    .map(({ event }) => event)
    .filter((event) =>
      ['steps.unmount', 'steps.done', 'steps.later'].includes(event),
    );

before(async () => {
  page = new FakeDocument();
  const never = () => new Promise<never>(() => {});
  const noted =
    <T>(method: string, give: () => T) =>
    async () => {
      asked.push(method);
      return give();
    };
  const offlaneFolder = {
    state: never,
    suggest: noted('suggest', () => ({
      use: 'make',
      where: '~/Offlane',
      found: null,
      notes: [],
    })),
    change: never,
    open: () => {
      asked.push('open');
      return new Promise<FolderPickView | null>((done) => {
        answerOpen = done;
      });
    },
    use: noted('use', never),
    details: noted('details', () => NO_FOLDER),
    size: async () => null,
    trace: (entry: FolderTraceEntry) => traced.push(entry),
  } as unknown as OfflaneFolderApi;
  const view = {
    document: page,
    offlaneFolder,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener(name: string, fn: Listener, capture?: boolean) {
      listeners.push({ name, fn, capture: capture === true });
    },
    removeEventListener(name: string, fn: Listener) {
      const at = listeners.findIndex(
        (each) => each.name === name && each.fn === fn,
      );
      if (at !== -1) listeners.splice(at, 1);
    },
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { OfflaneFolder } =
    await import('../../renderer/settings/folder/OfflaneFolder');
  const { SettingsFolderSteps } =
    await import('../../renderer/settings/folder/SettingsSteps');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  show = async (group, column = group) => {
    await act(async () =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(
            'div',
            { role: 'dialog', 'aria-label': 'Settings' },
            createElement(
              'div',
              { key: column },
              group === 'folder'
                ? createElement(OfflaneFolder)
                : createElement('p', null, 'Another group'),
            ),
          ),
          createElement(SettingsFolderSteps),
        ),
      ),
    );
    // The page asks how the folder stands as it first draws.
    await act(async () => new Promise((done) => setTimeout(done, 5)));
  };
  close = async () => {
    await act(async () => root.unmount());
    box.parentNode?.removeChild(box);
  };
});

/** Opens the screens from Settings, picks the folder copied from another
 *  Mac, and answers the screen for it, which is open. */
async function openCopied(at: string): Promise<FakeElement> {
  await press(findAll(page.body, 'Choose Offlane Folder…')[0]);
  await press(findAll(page.body, 'I Already Have an Offlane Folder…')[0]);
  await answer(COPIED);
  return theScreen(/Open Your Offlane Folder/, at);
}

/** Closes the screens the person's way: Back, then Cancel. */
async function closeScreens() {
  await press(findAll(page.body, 'Back')[0]);
  await press(findAll(page.body, 'Cancel')[0]);
  assert.deepEqual(screens(), []);
}

describe('the folder’s screens opened from Settings', () => {
  test('stay as they are while Settings draws its page afresh, reloads it, or shows another group', async () => {
    await show('folder');
    const screen = await openCopied('opened');
    const suggested = asked.filter((one) => one === 'suggest').length;
    const ended = ends().length;

    // The group's page drawn afresh, as a new key draws it.
    await show('folder', 'folder drawn again');
    assert.equal(theScreen(/Open Your Offlane Folder/, 'drawn again'), screen);

    // The window back in front: the page reloads how the folder stands.
    await toFront();
    assert.equal(theScreen(/Open Your Offlane Folder/, 'reloaded'), screen);

    // Settings showing another group, then this one again.
    await show('other');
    assert.equal(theScreen(/Open Your Offlane Folder/, 'away'), screen);
    await show('folder');
    assert.equal(theScreen(/Open Your Offlane Folder/, 'back'), screen);
    // Its Choose Offlane Folder… waits while the screens are open.
    assert.equal(
      disabled(findAll(page.body, 'Choose Offlane Folder…')[0]),
      true,
    );

    // Never started again, nor ended.
    assert.equal(asked.filter((one) => one === 'suggest').length, suggested);
    assert.deepEqual(ends().slice(ended), []);
    await closeScreens();
    assert.equal(
      disabled(findAll(page.body, 'Choose Offlane Folder…')[0]),
      false,
    );
  });

  test('aren’t closed by Cancel or Escape while macOS’s folder dialog is over the window', async () => {
    await show('folder');
    await press(findAll(page.body, 'Choose Offlane Folder…')[0]);
    await press(findAll(page.body, 'I Already Have an Offlane Folder…')[0]);
    const ended = ends().length;

    // The dialog is up: Cancel can't be pressed, and Escape is nobody's.
    const cancel = findAll(page.body, 'Cancel')[0];
    assert.equal(disabled(cancel), true);
    await key('Escape');
    theScreen(/Choose a Folder for Offlane/, 'escape');

    // As it closes, its answer opens the next screen.
    await answer(COPIED);
    theScreen(/Open Your Offlane Folder/, 'answered');
    assert.deepEqual(ends().slice(ended), []);
    await closeScreens();
  });

  test('take no click that began somewhere else', async () => {
    await show('folder');
    const screen = await openCopied('opened');
    const back = findAll(screen, 'Back')[0];
    const open = findAll(screen, 'Open Folder')[0];
    const ignored = () =>
      traced.filter(({ event }) => event === 'press.ignored').length;
    const was = ignored();

    // A click whose press began off the page, in the dialog as it closed,
    // or on another button: none of them goes back, nor opens the folder.
    assert.equal(await strayClick(back), true);
    assert.equal(await strayClick(back, open), true);
    assert.equal(await strayClick(open), true);
    assert.equal(theScreen(/Open Your Offlane Folder/, 'stray'), screen);
    assert.equal(ignored(), was + 3);

    // From the keyboard, or VoiceOver, a click is the person's.
    assert.equal(await press(open, 'keyboard'), false);
    assert.equal(await press(back, 'keyboard'), false);
    theScreen(/Choose a Folder for Offlane/, 'went back');

    // Cancel on the first screen likewise, and a press begun on it while
    // the folder dialog was over the window isn't one either.
    const cancel = () => findAll(page.body, 'Cancel')[0];
    await press(findAll(page.body, 'I Already Have an Offlane Folder…')[0]);
    propsOf(cancel()).onPointerDown?.({ currentTarget: cancel() });
    await answer(null);
    assert.equal(await strayClick(cancel()), true);
    theScreen(/Choose a Folder for Offlane/, 'dialog closed');

    // The person's own press closes it.
    assert.equal(await press(cancel()), false);
    assert.deepEqual(screens(), []);
  });

  test('are traced by the app’s own words alone', async () => {
    await close();
    const events = traced.map(({ event }) => event);
    for (const moment of [
      'steps.mount',
      'steps.screen',
      'open.back',
      'press.ignored',
      'steps.later',
      'steps.unmount',
    ]) {
      assert.ok(events.includes(moment as never), moment);
    }
    // Each screen shown, by its name.
    const shown = traced
      .filter(({ event }) => event === 'steps.screen')
      .map(({ detail }) => detail);
    assert.ok(shown.includes('folder') && shown.includes('open'));
    for (const entry of traced) {
      assert.deepEqual(checkFolderTrace(entry), entry);
      assert.doesNotMatch(JSON.stringify(entry), /Copied|Studio|Users|~/);
    }
    // Nothing of the screens listens to the window once they're gone.
    assert.equal(listeners.filter(({ name }) => name === 'focus').length, 0);
  });
});
