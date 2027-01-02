// SPDX-License-Identifier: GPL-3.0-or-later
// An Offlane folder with a password, made on one Mac and opened on another
// from Settings › Offlane Folder, its password typed as it is opened. The
// page asks main, whose handlers ask the core the app ships, so the core's
// own answers are what the page is told: one given a folder to use answers
// before it has read it, as having no password. The screens must not then
// ask for a password to be set, as the folder has one, and it was typed.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { act, createElement } from 'react';
import type { FolderTraceEntry } from '../../shared/folderTrace';
import {
  OFFLANE_FOLDER_IPC,
  type OfflaneFolderApi,
} from '../../shared/offlaneFolder';
import { callForPage, ipcAdapter } from '../../main/ipc/adapter';
import { registerOfflaneFolderIpc } from '../../main/offlaneFolder';
import { builtCore, fakeElectron, oneTool } from './builtCore';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

// The core refuses a folder in the system's temporary folder, as it would
// any of the system's, so this one is made beside the packages instead.
const cache = path.resolve(import.meta.dirname, '../../../node_modules/.cache');
mkdirSync(cache, { recursive: true });
const root = realpathSync(mkdtempSync(path.join(cache, 'offlane-locked-')));
const HOME = path.join(root, 'home');
const FOLDER = path.join(HOME, 'Offlane');
mkdirSync(HOME, { recursive: true });

type Core = ReturnType<ReturnType<typeof builtCore>['composeCore']>;
const cores: Core[] = [];

/** A core of its own data, as one Mac's, for the same home folder. */
const composed = (name: string): Core => {
  const core = builtCore().composeCore({
    dataRoot: path.join(root, name),
    isPackaged: false,
    target: 'mac-arm64',
    electron: {
      ...fakeElectron(HOME),
      // A stand-in for the Keychain, so each Mac can keep the folder's key:
      // what it is given is kept as it is, which no real one would do.
      keychain: {
        available: async () => true,
        encrypt: async (text: string) => Buffer.from(text, 'utf8'),
        decrypt: async (sealed: Uint8Array) =>
          Buffer.from(sealed).toString('utf8'),
      },
    },
    tools: oneTool(),
    launcher: true,
    pageOpen: () => true,
    tempDir: path.join(root, `${name}-temp`),
    feed: null,
    env: {},
  });
  cores.push(core);
  return core;
};

const APP = 'app://bundle/main_window';
/** The folder's password, made up for the test. */
const PASSWORD = 'correct horse battery staple';
const SENDER = { id: 7, getURL: () => `${APP}/` };

after(async () => {
  for (const core of cores) await core.shutdown().catch(() => {});
  rmSync(root, { recursive: true, force: true });
});

/** How long anything is waited for: far longer than it takes even on a
 *  busy machine, as only a test that fails waits this long. */
const LIMIT_MS = 30_000;

/** Waits until `done` holds, a little at a time. */
async function until(done: () => Promise<boolean>, what: string) {
  const end = Date.now() + LIMIT_MS;
  while (Date.now() < end) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Never happened: ${what}`);
}

let page: FakeDocument;
const traced: FolderTraceEntry[] = [];

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

/** The first element under `node` named `tag`. */
function first(node: FakeNode, tag: string): FakeElement | undefined {
  for (const child of node.childNodes) {
    if (child instanceof FakeElement && child.tagName === tag.toUpperCase()) {
      return child;
    }
    const inner = first(child, tag);
    if (inner) return inner;
  }
  return undefined;
}

type Props = {
  disabled?: boolean;
  onChange?: (event: unknown) => void;
  onClick?: (event: unknown) => void;
  onSubmit?: (event: unknown) => void;
};
const propsOf = (element: FakeElement | undefined): Props => {
  assert.ok(element, 'it is there');
  return (Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] ?? {}) as Props;
};

/**
 * Waits until the page shows what `shown` looks for. Each screen is waited
 * for, not given a fixed time: main asks the core, which reads the folder,
 * and with the whole suite running at once that can take far longer than
 * it does alone.
 */
const untilShown = (shown: () => boolean, what: string) =>
  until(async () => {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    return shown();
  }, what);

/** A press from the keyboard, which a screen always takes. */
async function press(button: FakeElement | undefined) {
  const { onClick } = propsOf(button);
  assert.ok(onClick, 'it can be pressed');
  await act(async () =>
    onClick({
      currentTarget: button,
      detail: 0,
      nativeEvent: { pointerType: '' },
      preventDefault() {},
    }),
  );
}

before(async () => {
  // The first Mac makes the folder, sets its password, and saves to it.
  const made = composed('first-mac');
  await callForPage(made.registry, SENDER as never, 'folder.choose', {
    path: FOLDER,
    use: 'make',
  });
  const state = () =>
    callForPage<{ state?: unknown; private?: unknown }>(
      made.registry,
      SENDER as never,
      'folder.state',
    );
  await until(
    async () => (await state()).state === 'ready',
    'the first Mac saves to its folder',
  );
  await callForPage(made.registry, SENDER as never, 'folder.setPassword', {
    password: PASSWORD,
  });
  await until(
    async () => (await state()).private === 'saved',
    'the first Mac locks what is private',
  );
  await made.shutdown();

  // This Mac, with main's handlers over its own core.
  const core = composed('this-mac');
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const deps = {
    ipcMain: {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
        void handlers.set(channel, fn),
    } as never,
    registry: core.registry,
    appOrigin: APP,
  };
  registerOfflaneFolderIpc({
    ...deps,
    ipcHandle: ipcAdapter(deps),
    home: HOME,
    suggested: path.join(HOME, 'Offlane Suggested'),
    chooseFolder: async () => FOLDER,
    reveal: async () => '',
  });
  /** The page's call of `channel`, through main's handler, unwrapped as
   *  the preload unwraps it. */
  const call =
    (channel: string) =>
    async (...args: unknown[]) => {
      const fn = handlers.get(channel);
      assert.ok(fn, channel);
      const answer = (await fn(
        { senderFrame: { url: `${APP}/` }, sender: SENDER },
        ...args,
      )) as { ok: boolean; value?: unknown; error?: { message: string } };
      if (!answer.ok) throw new Error(answer.error?.message);
      return answer.value;
    };
  const offlaneFolder = Object.fromEntries(
    Object.entries(OFFLANE_FOLDER_IPC).map(([name, channel]) => [
      name,
      call(channel),
    ]),
  ) as unknown as OfflaneFolderApi;
  offlaneFolder.trace = (entry) => void traced.push(entry);

  page = new FakeDocument();
  const kept = new Map<string, string>();
  const view = {
    document: page,
    offlaneFolder,
    downloader: { getSettings: async () => ({ toolkitsOnboarded: true }) },
    // Sharing usage data was answered already, so Home asks nothing else.
    usage: {
      onState: () => () => {},
      state: async () => ({ available: false, asked: true, on: false }),
    },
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
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  });
});

describe('a folder with a password, opened with it typed', () => {
  test('ends with the folder in use, and asks for no new password', async () => {
    const { createRoot } = await import('react-dom/client');
    const { SettingsFolderSteps, startFolderChoosing } =
      await import('../../renderer/settings/folder/SettingsSteps');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () => root.render(createElement(SettingsFolderSteps)));
    /** Every screen's title, as each was drawn. */
    const titles: string[] = [];
    const look = () => {
      for (const title of [
        'Protect What’s Private',
        'Type the Folder’s Password',
        'Open Your Offlane Folder',
      ]) {
        if ((page.body.textContent ?? '').includes(title)) titles.push(title);
      }
    };
    try {
      // Settings › Offlane Folder's Choose Offlane Folder…, then the folder copied.
      await act(async () => startFolderChoosing());
      await untilShown(() => {
        const button = findAll(
          page.body,
          'I Already Have an Offlane Folder…',
        )[0];
        // It can't be pressed until main has said which folder it suggests.
        return button !== undefined && propsOf(button).disabled === false;
      }, 'Settings asks for a folder');
      await press(findAll(page.body, 'I Already Have an Offlane Folder…')[0]);
      await untilShown(
        () => /This folder has a password/.test(page.body.textContent ?? ''),
        'the folder copied is shown, with its password asked for',
      );
      look();

      // Use This Mac's, the right password, and Open Folder.
      const mine = findAll(page.body, 'Use This Mac’s')[0];
      const radio = first(mine.parentNode!.parentNode as FakeNode, 'input');
      await act(async () => propsOf(radio).onChange?.({}));
      const field = findPassword(page.body);
      await act(async () =>
        propsOf(field).onChange?.({ target: { value: PASSWORD } }),
      );
      const form = first(page.body, 'form');
      await act(async () => propsOf(form).onSubmit?.({ preventDefault() {} }));
      await untilShown(() => {
        look();
        // A screen that asks for a password waits for it, so the screens
        // stop there; the titles below say which it was.
        return (
          traced.some(({ event }) => event === 'steps.done') ||
          titles.some((title) => title !== 'Open Your Offlane Folder')
        );
      }, 'the screens end');
      look();

      assert.deepEqual(
        [...new Set(titles)],
        ['Open Your Offlane Folder'],
        'no screen asks for a password after the folder opened',
      );
      const done = traced.filter(({ event }) => event === 'steps.done');
      assert.equal(done.length, 1);
      assert.notEqual(done[0].detail, 'none', 'the folder is in use');
    } finally {
      await act(async () => root.unmount());
    }
  });
});

/** The first password field under `node`. */
function findPassword(node: FakeNode): FakeElement | undefined {
  for (const child of node.childNodes) {
    if (
      child instanceof FakeElement &&
      child.tagName === 'INPUT' &&
      (child.getAttribute('type') === 'password' ||
        (child as unknown as { type?: unknown }).type === 'password')
    ) {
      return child;
    }
    const inner = findPassword(child);
    if (inner) return inner;
  }
  return undefined;
}
