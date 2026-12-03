// SPDX-License-Identifier: GPL-3.0-or-later
// The core, put together under plain Node: no Electron, no bundler, no
// window. Its Electron comes as fakes and its tools as a small set of our
// own, so these tests show it starts, answers, tells its hub and shuts down
// cleanly, refuses callers what they may not do, and loads nothing of the
// app's screen.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type { CoreEvent } from '../../../main/api/events';
import type { CallContext } from '../../../main/api/method';
import {
  composeCore,
  CORE_TOPICS,
  type Core,
  type ToolModules,
} from '../../../main/compose';
import type { CoreElectron } from '../../../main/coreElectron/types';
import type { LauncherFace } from '../../../main/launcher/service';
import { PAGE_EVENTS } from '../../../main/ipc/pages';
import type { ToolHandler } from '../../../main/tools/queue';
import { errorCodes } from 'offlane-core/shared/core/errors';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type Principal, scopesFor } from 'offlane-core/shared/core/principal';
import { IPC } from 'offlane-core/shared/ipc';

const src = path.resolve(__dirname, '../../..');

const context = (principal: Principal): CallContext => ({
  principal,
  scopes: scopesFor(principal),
  owner: localOwner(1),
  signal: new AbortController().signal,
  audit: () => {},
});
const app = context({ kind: 'app' });
const grant = context({ kind: 'grant', grant: 'g1', name: 'An AI App' });

/** Electron, as the core is given it: answers that do nothing. */
function fakeElectron(home: string): CoreElectron & { quits: number } {
  const made = {
    quits: 0,
    app: {
      version: () => '1.0.0',
      home,
      downloads: path.join(home, 'Downloads'),
      logs: path.join(home, 'Logs'),
      appPath: path.join(home, 'app'),
      locale: () => 'en-GB',
      preferredLanguages: () => ['en-GB'],
      systemVersion: () => '15.4.0',
      appForLink: async () => ({ name: 'Browser', path: '/x', icon: () => '' }),
      quit: () => {
        made.quits += 1;
      },
    },
    keychain: {
      available: async () => false,
      encrypt: async () => {
        throw new Error('No Keychain here');
      },
      decrypt: async () => {
        throw new Error('No Keychain here');
      },
    },
    fork: () => {
      throw new Error('No workers here');
    },
    shell: { trashItem: async () => {} },
    notifier: {
      show: () => {},
      make: () => {
        throw new Error('No notifications here');
      },
    },
    clipboard: {
      has: async () => false,
      filePaths: () => [],
      readPng: async () => null,
      readText: async () => '',
      changeCount: () => null,
      readImage: async () => null,
    },
    images: {
      thumbnail: async () => '',
      appIcon: async () => Buffer.alloc(0),
      clipThumbnail: async () => {
        throw new Error('No pictures here');
      },
      aspectOf: () => null,
    },
    onWake: () => {},
  };
  return made;
}

/** One tool of our own, that writes nothing. */
const tools = (): ToolModules => {
  const handler: ToolHandler = {
    options: {},
    run: async () => {},
  } as unknown as ToolHandler;
  return {
    handlers: new Map([['test-tool', handler]]),
    options: new Map([['test-tool', {}]]),
    names: new Map([['test-tool', 'Test Tool']]),
    groups: new Map([['test-tool', 'video']]),
    accepts: new Map(),
    needs: new Map(),
    requirements: new Map([['test-tool', []]]),
    readiness: [],
    launches: new Map(),
  };
};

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
      tools: tools(),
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

// What compose.ts loads must be the core's alone: no Electron value, no
// window or launcher screen, nothing of the renderer, and nothing that
// needs the bundler. This is the line along which the core moves out, read
// from the sources so a new import that crosses it fails here.

interface Import {
  spec: string;
  /** `import type` or `export type`: gone once compiled. */
  typeOnly: boolean;
  /** A require() in a function body, loaded only when that runs. */
  lazy: boolean;
}

function importsOf(file: string): Import[] {
  const text = readFileSync(file, 'utf8');
  const found: Import[] = [];
  const statement =
    /^\s*(import|export)\s+(type\s+)?([^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm;
  for (const match of text.matchAll(statement)) {
    found.push({
      spec: match[4] ?? '',
      typeOnly: match[2] !== undefined,
      lazy: false,
    });
  }
  for (const match of text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    found.push({ spec: match[1] ?? '', typeOnly: false, lazy: true });
  }
  return found;
}

function resolve(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    base,
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const inside = (dir: string, file: string) =>
  file === dir || file.startsWith(`${dir}${path.sep}`);
const short = (file: string) => path.relative(src, file);

/** Every file loaded when `start` runs, with the path that reached it. */
function loaded(start: string): Map<string, string[]> {
  const reached = new Map<string, string[]>();
  const queue = [{ file: start, via: [start] }];
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next || reached.has(next.file)) continue;
    reached.set(next.file, next.via);
    for (const { spec, typeOnly, lazy } of importsOf(next.file)) {
      if (typeOnly || lazy) continue;
      const target = resolve(next.file, spec);
      if (target) queue.push({ file: target, via: [...next.via, target] });
    }
  }
  return reached;
}

describe('what the core loads', () => {
  const main = path.join(src, 'main');
  const graph = loaded(path.join(main, 'compose.ts'));
  /** The app's own: windows, the launcher's screen and its glue, the
   *  channels and what pages send, menus and the Dock. */
  const appOnly = [
    path.join(main, 'launcher', 'screen'),
    path.join(main, 'coreElectron'),
    path.join(main, 'ipc'),
    path.join(src, 'renderer'),
    path.join(src, 'preload'),
    ...[
      'index.ts',
      'ipc.ts',
      'results.ts',
      'appMenu.ts',
      'dockProgress.ts',
      'openedFiles.ts',
      'clipboardFiles.ts',
      'electronClipboard.ts',
      'clipboardPng.ts',
      'launcher/index.ts',
      'launcher/ipc.ts',
    ].map((file) => path.join(main, file)),
  ];

  test('reads a real graph', () => {
    assert.ok(graph.size > 100, `only ${graph.size} files`);
    assert.ok(graph.has(path.join(main, 'launcher', 'service', 'index.ts')));
    assert.ok(graph.has(path.join(main, 'tools', 'queue.ts')));
  });

  test('nothing of the app’s screen, its pages or their channels', () => {
    const offenders = [...graph].flatMap(([file, via]) =>
      appOnly.some((dir) => inside(dir, file))
        ? [via.map(short).join(' → ')]
        : [],
    );
    assert.deepEqual(offenders, []);
  });

  test('no Electron value, except where only Electron runs it', () => {
    const offenders = [...graph].flatMap(([file, via]) =>
      importsOf(file).some(
        ({ spec, typeOnly, lazy }) => spec === 'electron' && !typeOnly && !lazy,
      )
        ? [via.map(short).join(' → ')]
        : [],
    );
    assert.deepEqual(offenders, []);
  });

  test('nothing that needs the bundler', () => {
    const offenders = [...graph].flatMap(([file, via]) =>
      readFileSync(file, 'utf8').includes('require.context')
        ? [via.map(short).join(' → ')]
        : [],
    );
    assert.deepEqual(offenders, []);
  });

  test('the wrappers are the only files beside it that import Electron', () => {
    const wrappers = readdirSync(path.join(main, 'coreElectron'));
    assert.ok(wrappers.includes('types.ts'));
    const typesFile = path.join(main, 'coreElectron', 'types.ts');
    assert.ok(
      importsOf(typesFile).every(
        ({ spec, typeOnly }) => spec !== 'electron' || typeOnly,
      ),
    );
  });
});
