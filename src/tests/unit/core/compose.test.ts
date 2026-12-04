// SPDX-License-Identifier: GPL-3.0-or-later
// The core the app ships (the offlane-core package's build), put together
// under plain Node as main puts it together: no Electron, no bundler, no
// window. Its Electron comes as fakes and its tools as a small set of our
// own, so these tests show the release starts, answers, tells its hub and
// shuts down cleanly, and refuses callers what they may not do.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type {
  CallContext,
  Core,
  CoreEvent,
  LauncherFace,
} from 'offlane-core/dist/core.js';
import { callForPage } from '../../../main/ipc/adapter';
import { PAGE_EVENTS } from '../../../main/ipc/pages';
import { checkPrepared } from '../../../main/media/served';
import { builtCore, fakeElectron, oneTool } from '../builtCore';
import { errorCodes } from 'offlane-core/shared/core/errors';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type Principal, scopesFor } from 'offlane-core/shared/core/principal';
import { IPC } from 'offlane-core/shared/ipc';

const { composeCore, CORE_TOPICS } = builtCore();

const context = (principal: Principal): CallContext => ({
  principal,
  scopes: scopesFor(principal),
  owner: localOwner(1),
  signal: new AbortController().signal,
  audit: () => {},
});
const app = context({ kind: 'app' });
const grant = context({ kind: 'grant', grant: 'g1', name: 'An AI App' });

describe('the core, composed under plain Node', () => {
  let root: string;
  let core: Core;
  let electron: ReturnType<typeof fakeElectron>;
  const heard: CoreEvent[] = [];

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-core-')));
    electron = fakeElectron(path.join(root, 'home'));
    core = composeCore({
      dataRoot: path.join(root, 'data'),
      isPackaged: false,
      target: 'darwin-arm64',
      electron,
      tools: oneTool(),
      launcher: true,
      pageOpen: () => true,
      tempDir: path.join(root, 'temp'),
      feed: null,
      env: {},
    });
    core.hub.on((event) => heard.push(event));
    core.start();
  });

  after(async () => {
    await core.shutdown();
    rmSync(root, { recursive: true, force: true });
  });

  test('starts once, and answers the tool list', async () => {
    core.start();
    const outcome = await core.registry.call('catalog.list', app, undefined);
    assert.ok('result' in outcome, JSON.stringify(outcome));
    const list = outcome.result as { id: string; name: string }[];
    assert.deepEqual(
      list.map(({ id, name }) => ({ id, name })),
      [{ id: 'test-tool', name: 'Test Tool' }],
    );
  });

  test('registers every area’s methods, the launcher’s too', () => {
    const names = core.registry.names();
    for (const area of [
      'catalog.',
      'tools.',
      'jobs.',
      'dl.',
      'sessions.',
      'settings.',
      'toolSettings.',
      'toolkits.',
      'external.',
      'engines.',
      'mac.',
      'pdf.',
      'signatures.',
      'media.',
      'results.',
      'storage.',
      'recordings.',
      'launcher.',
    ]) {
      assert.ok(
        names.some((name) => name.startsWith(area)),
        `no ${area} method`,
      );
    }
    assert.ok(core.launcher);
  });

  test('tells its hub what changed, never a window', async () => {
    heard.length = 0;
    const outcome = await core.registry.call('sessions.clear', app, undefined);
    assert.ok('result' in outcome, JSON.stringify(outcome));
    assert.deepEqual(heard, [{ topic: IPC.sessionsChanged, data: null }]);
  });

  test('a grant is refused History, settings, Storage and the launcher', async () => {
    for (const method of [
      'sessions.list',
      'settings.get',
      'storage.report',
      'toolkits.list',
      'signatures.list',
      'launcher.state',
    ]) {
      if (!core.registry.has(method)) continue;
      const outcome = await core.registry.call(method, grant, undefined);
      assert.ok('error' in outcome, method);
      assert.equal(outcome.error.code, errorCodes.forbidden, method);
    }
    // The ones above are there to be refused.
    assert.ok(core.registry.has('sessions.list'));
    assert.ok(core.registry.has('settings.get'));
  });

  test('its launcher waits for a screen, and starts once one joins', () => {
    const launcher = core.launcher;
    assert.ok(launcher);
    let turnedOn = 0;
    const face = {
      publish: () => {},
      visible: () => false,
      turnOn: () => {
        turnedOn += 1;
      },
      turnOff: () => {},
      holdHotkey: () => true,
      hotkey: () => null,
      registerHotkey: () => ({ ok: true }),
      unregisterHotkey: () => {},
      syncMenuBar: () => {},
      menuBarShown: () => false,
      choose: async () => [],
      canPaste: () => false,
      pasteReady: () => false,
      selectedText: async () => null,
      trusted: () => false,
      openAtLogin: () => null,
      setOpenAtLogin: () => {},
      afterFirstPaint: () => {},
      followRun: () => {},
      runsChanged: () => {},
    } satisfies LauncherFace;
    // Composed and started, it has turned nothing on: there is no screen.
    assert.equal(turnedOn, 0);
    launcher.attach(face, async () => true);
    assert.equal(turnedOn, 1);
    launcher.attach(face, async () => true);
    assert.equal(turnedOn, 1, 'started a second time');
  });

  test('every topic it tells is one the main window’s page follows', () => {
    for (const topic of CORE_TOPICS) {
      assert.equal(PAGE_EVENTS[topic], 'main', topic);
    }
  });

  test('in this process, a file it makes playable is served by its player at the URL the page is given', async () => {
    const file = path.join(root, 'clip.mp4');
    const bytes = Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 199));
    writeFileSync(file, bytes);
    const { token } = await callForPage<{ token: string }>(
      core.registry,
      { id: 1 },
      'sessions.addFile',
      {
        path: file,
        file: { name: 'clip.mp4', size: bytes.byteLength, type: 'video/mp4' },
      },
    );
    const { source } = checkPrepared(
      await callForPage(core.registry, { id: 1 }, 'media.prepare', {
        media: { source: 'file', token },
      }),
    );
    assert.equal('path' in source, false);
    const part = await core.local.player.handle(
      new Request(source.url, { headers: { range: 'bytes=10-29' } }),
    );
    assert.equal(part.status, 206);
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      bytes.subarray(10, 30),
    );
  });

  test('shuts down once, writes what it keeps, then answers no call', async () => {
    const changed = await core.registry.call('settings.update', app, {
      maxConcurrent: 2,
    });
    assert.ok('result' in changed, JSON.stringify(changed));
    const first = core.shutdown();
    assert.equal(core.shutdown(), first);
    await first;
    const kept = JSON.parse(
      readFileSync(path.join(root, 'data', 'settings.json'), 'utf8'),
    ) as { maxConcurrent?: unknown };
    assert.equal(kept.maxConcurrent, 2);
    const outcome = await core.registry.call('catalog.list', app, undefined);
    assert.ok('error' in outcome);
    assert.equal(outcome.error.message, 'Offlane is closing.');
    // Shutting down never quits the app: that is whoever runs it.
    assert.equal(electron.quits, 0);
  });
});
