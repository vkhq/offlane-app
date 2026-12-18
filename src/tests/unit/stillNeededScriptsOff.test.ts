// SPDX-License-Identifier: GPL-3.0-or-later
// A folder from another Mac with one script in it, opened on a Mac whose
// Script Commands are off. The page asks main, whose handlers ask the core
// the app ships, so the core's own answers are what the page is told: the
// script stays off, and the list says so, counts it, and offers to turn
// Script Commands on, which opens Settings › Launcher at that setting.
// Once they are on, the script waits to be approved instead.
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { after, before, describe, mock, test } from 'node:test';

import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

import { callForPage } from '../../main/ipc/adapter';
import { registerStillNeededIpc } from '../../main/stillNeeded';
import {
  STILL_NEEDED_IPC,
  type StillNeededApi,
  stillNeededWords,
} from '../../shared/stillNeeded';
import { builtCore, fakeElectron, oneTool } from './builtCore';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

// The core refuses a folder in the system's temporary folder, as it would
// any of the system's, so this one is made beside the packages instead.
const cache = path.resolve(import.meta.dirname, '../../../node_modules/.cache');
mkdirSync(cache, { recursive: true });
const root = realpathSync(mkdtempSync(path.join(cache, 'offlane-scripts-')));
const HOME = path.join(root, 'home');
const FOLDER = path.join(HOME, 'Offlane');
mkdirSync(HOME, { recursive: true });

type Core = ReturnType<ReturnType<typeof builtCore>['composeCore']>;
const cores: Core[] = [];

/** A core of its own data, as one Mac's, for the same home folder. Its
 *  launcher runs where `launcher` says so, as it does once a screen is
 *  there: only a running launcher lists the scripts in its folder. */
const composed = (name: string, launcher = false): Core => {
  const core = builtCore().composeCore({
    dataRoot: path.join(root, name),
    isPackaged: false,
    target: 'mac-arm64',
    electron: {
      ...fakeElectron(HOME),
      // A stand-in for the Keychain, so the launcher can keep its data:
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
    launcherAlone: launcher,
    pageOpen: () => true,
    tempDir: path.join(root, `${name}-temp`),
    feed: null,
    env: {},
  });
  cores.push(core);
  return core;
};

const APP = 'app://bundle/main_window';
const SENDER = { id: 7, getURL: () => `${APP}/` };

/** Waits until `done` holds, a little at a time. */
async function until(done: () => Promise<boolean>, what: string) {
  for (let tries = 0; tries < 200; tries += 1) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Never happened: ${what}`);
}

/** Waits until `core` saves to the folder. */
const ready = (core: Core, what: string) =>
  until(async () => {
    const now = await callForPage<{ state?: unknown }>(
      core.registry,
      SENDER as never,
      'folder.state',
    );
    return now.state === 'ready';
  }, what);

let thisMac: Core;
/** The list's bridge, as the preload gives it to the page. */
let stillNeeded: StillNeededApi;

before(async () => {
  // The first Mac makes the folder, and a script is put in its scripts
  // folder there.
  const made = composed('first-mac');
  await callForPage(made.registry, SENDER as never, 'folder.choose', {
    path: FOLDER,
    use: 'make',
  });
  await ready(made, 'the first Mac saves to its folder');
  const scripts = path.join(FOLDER, 'support', 'scripts');
  mkdirSync(scripts, { recursive: true });
  const script = path.join(scripts, 'tidy.sh');
  writeFileSync(script, '#!/bin/sh\n# @offlane.title Tidy\necho tidy\n');
  chmodSync(script, 0o755);
  await made.shutdown();

  // This Mac, its Script Commands off as they start, opens the folder.
  thisMac = composed('this-mac', true);
  thisMac.start();
  await callForPage(thisMac.registry, SENDER as never, 'folder.choose', {
    path: FOLDER,
    use: 'open',
    clash: 'both',
  });
  await ready(thisMac, 'this Mac saves to the folder');

  // Main's handlers for the list, over this Mac's core.
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  registerStillNeededIpc({
    ipcMain: {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
        void handlers.set(channel, fn),
    } as never,
    registry: thisMac.registry,
    appOrigin: APP,
    openExternal: async () => {},
    nativeLauncher: () => false,
    launcherShowable: () => true,
  });
  /** The page's call of `channel`, through main's handler, unwrapped as
   *  the preload unwraps it. */
  const call =
    (channel: string) =>
    async (...args: unknown[]): Promise<never> => {
      const fn = handlers.get(channel);
      assert.ok(fn, channel);
      const answer = (await fn(
        { senderFrame: { url: `${APP}/` }, sender: SENDER },
        ...args,
      )) as { ok: boolean; value?: unknown; error?: { message: string } };
      if (!answer.ok) throw new Error(answer.error?.message);
      return answer.value as never;
    };
  stillNeeded = {
    list: call(STILL_NEEDED_IPC.list),
    press: call(STILL_NEEDED_IPC.press),
  };
});

after(async () => {
  for (const core of cores) await core.shutdown().catch(() => {});
  rmSync(root, { recursive: true, force: true });
});

/** The elements under `node` whose text is `text`, innermost first. */
function findAll(node: FakeNode, text: string): FakeElement[] {
  const inner = node.childNodes.flatMap((child) => findAll(child, text));
  return node instanceof FakeElement && node.textContent === text
    ? [...inner, node]
    : inner;
}

describe('a folder whose script stays off on this Mac', () => {
  test('lists the script, counts it, and offers to turn Script Commands on', async () => {
    Object.assign(globalThis, { window: { usage: {} } });
    const { callerApi, loadStillNeeded, anythingListed, listedCount } =
      await import('../../renderer/settings/folder/stillNeededTurns');
    const { NeedsList } =
      await import('../../renderer/settings/folder/StillNeeded');
    const list = await loadStillNeeded(callerApi(stillNeeded, 'screen'), 0);
    assert.deepEqual(list.scriptsOff, ['tidy.sh']);
    assert.equal(list.total, 0, 'nothing else is needed');
    assert.equal(anythingListed(list), true);
    assert.equal(listedCount(list), 1);

    const page = renderToStaticMarkup(
      createElement(NeedsList, {
        list,
        disabled: false,
        onPress: () => {},
        onScripts: () => {},
      }),
    );
    assert.match(
      page,
      /role="status"[^>]*>Nothing else is needed\. 1 script stays off\.</,
    );
    assert.doesNotMatch(page, /has everything it needs/);
    assert.match(page, />Scripts That Stay Off<\/h2>/);
    assert.match(
      page,
      /<span class="whitespace-nowrap">tidy\.sh<\/span> stays off\./,
    );
    const words = /id="([^"]+)"[^>]*>Script Commands are off/.exec(page)?.[1];
    assert.ok(words);
    assert.match(
      page,
      new RegExp(
        `<button[^>]*aria-describedby="${words}"[^>]*>Turn On Script Commands</button>`,
      ),
    );
    assert.equal((page.match(/<button/g) ?? []).length, 1);
  });

  test('a script added while the list shows is on it within one look', async () => {
    const { callerApi, loadStillNeeded, STILL_NEEDED_LOOK_MS } =
      await import('../../renderer/settings/folder/stillNeededTurns');
    const { StillNeededScreen } =
      await import('../../renderer/settings/folder/StillNeeded');
    const { createRoot } = await import('react-dom/client');

    const document = new FakeDocument();
    const view = {
      document,
      stillNeeded,
      HTMLElement: FakeElement,
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
    };
    document.defaultView = view;
    Object.assign(globalThis, {
      window: view,
      document,
      HTMLElement: FakeElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    const api = callerApi(stillNeeded, 'screen');
    const first = await loadStillNeeded(api, 0);
    assert.deepEqual(first.scriptsOff, ['tidy.sh']);
    const script = path.join(FOLDER, 'support', 'scripts', 'say-hello.sh');
    // Only the screen's look is a fake clock's: the core's work is real.
    mock.timers.enable({ apis: ['setInterval'] });
    const box = document.createElement('div');
    document.body.appendChild(box);
    const root = createRoot(box as never);
    try {
      await act(async () =>
        root.render(
          createElement(StillNeededScreen, {
            first,
            api,
            onGo: () => {},
            onScripts: () => {},
            onDone: () => {},
          }),
        ),
      );
      assert.doesNotMatch(document.body.textContent, /say-hello\.sh/);
      // Put in the folder's scripts folder, as Finder would, with nothing
      // telling the page. Its header says it is a script.
      writeFileSync(
        script,
        '#!/bin/sh\n# @offlane.title Say Hello\necho hello\n',
      );
      chmodSync(script, 0o755);
      await act(async () => mock.timers.tick(STILL_NEEDED_LOOK_MS));
      await until(async () => {
        await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
        return /say-hello\.sh/.test(document.body.textContent);
      }, 'the added script is listed');
      assert.match(document.body.textContent, /2 scripts stay off\./);
    } finally {
      await act(async () => root.unmount());
      mock.timers.reset();
      rmSync(script, { force: true });
    }
  });

  test('its button closes the list and opens Settings › Launcher at Script Commands', async () => {
    const { callerApi, loadStillNeeded } =
      await import('../../renderer/settings/folder/stillNeededTurns');
    const { StillNeededDialog } =
      await import('../../renderer/settings/folder/StillNeeded');
    const { settingsGroup, settingsSection, closeSettings } =
      await import('../../renderer/settingsModal');
    const { LAUNCHER_GROUP, LAUNCHER_SCRIPTS } =
      await import('../../renderer/settings/launcher/group');
    const { createRoot } = await import('react-dom/client');

    const document = new FakeDocument();
    const view = {
      document,
      stillNeeded,
      HTMLElement: FakeElement,
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
    };
    document.defaultView = view;
    Object.assign(globalThis, {
      window: view,
      document,
      HTMLElement: FakeElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    const api = callerApi(stillNeeded, 'screen');
    const first = await loadStillNeeded(api, 0);
    /** Whether the person stayed on the page, each time the list closed:
     *  only then does the focus go back to Show List…. */
    const stayed: boolean[] = [];
    const box = document.createElement('div');
    document.body.appendChild(box);
    const root = createRoot(box as never);
    await act(async () =>
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(StillNeededDialog, {
            first,
            api,
            onDone: (stays) => {
              stayed.push(stays);
            },
          }),
        ),
      ),
    );
    try {
      const button = findAll(document.body, 'Turn On Script Commands')[0];
      assert.ok(button, 'the button is drawn');
      const props = Object.entries(button).find(([name]) =>
        name.startsWith('__reactProps$'),
      )?.[1] as { onClick?: (event: unknown) => void } | undefined;
      assert.ok(props?.onClick, 'it can be pressed');
      await act(async () =>
        props.onClick?.({ currentTarget: button, preventDefault() {} }),
      );
      // It closes, and leaves the focus to Settings › Launcher.
      assert.deepEqual(stayed, [false], 'the list closes, going elsewhere');
      assert.equal(settingsGroup(), LAUNCHER_GROUP);
      assert.equal(settingsSection(LAUNCHER_SCRIPTS.id), true);
    } finally {
      closeSettings();
      await act(async () => root.unmount());
    }
  });

  test('once Script Commands are on, waits to be approved instead', async () => {
    const { callerApi, loadStillNeeded, byKind, listedCount } =
      await import('../../renderer/settings/folder/stillNeededTurns');
    // As Settings › Launcher's Open Folder turns them on, in the folder's
    // own scripts folder.
    await callForPage(
      thisMac.registry,
      SENDER as never,
      'launcher.scripts.openFolder',
    );
    const api = callerApi(stillNeeded, 'screen');
    let list = await loadStillNeeded(api, 0);
    await until(async () => {
      list = await loadStillNeeded(api, 0);
      return list.total > 0;
    }, 'the script is listed to approve');
    assert.equal(list.scriptsOff, undefined);
    assert.deepEqual(
      byKind(list.items).map(({ heading, items }) => [
        heading,
        items.map(({ title }) => title),
      ]),
      [['Scripts to Approve', ['Tidy']]],
    );
    assert.equal(listedCount(list), 1);
    assert.match(
      stillNeededWords(list.total, 0),
      /^1 thing can’t come in a folder\./,
    );
  });
});
