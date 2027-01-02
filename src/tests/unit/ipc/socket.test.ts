// SPDX-License-Identifier: GPL-3.0-or-later
// The adapter's second way to the core: its own process, over its socket.
// Which way is chosen, what the core's description says it offers, and how
// each page's calls go on a connection of the page's own, are tested with
// fake clients; then the same channels are answered by the released core,
// run in this process as a development core, on a real Unix socket.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { CoreCallError, type CoreClient } from 'offlane-core/client';
import type { CallContext, ToolModules } from 'offlane-core/dist/core.js';
import { localOwner, ownerKey } from 'offlane-core/shared/core/owner';
import type { Topic } from 'offlane-core/shared/core/topics';
import { IPC } from 'offlane-core/shared/ipc';
import { APP_OPEN, LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import type { CoreMain } from '../../../main/core';
import { coreSocketPath, reachCore } from '../../../main/core/connect';
import {
  apiOf,
  appContext,
  callForPage,
  CORE_API_FILE,
  coreCodeOf,
  coreModeOf,
  forwardEvents,
  ipcAdapter,
  localPage,
  type PageClient,
  pageTopics,
  socketMethods,
} from '../../../main/ipc/adapter';
import { historyList } from '../../../main/ipc/historyList';
import { APP_IPC, PAGE_CHANNELS, PAGE_EVENTS } from '../../../main/ipc/pages';
import { inPieces, RECORDING_PIECE_BYTES } from '../../../main/ipc/pieces';
import { ServedMedia } from '../../../main/media/served';
import { ACCOUNT_IPC } from '../../../shared/account';
import { APP_LOOK_IPC } from '../../../shared/appLook';
import { APP_ACCENT_IPC } from '../../../shared/focusRing';
import { CORE_STATE_IPC } from '../../../shared/coreState';
import { SCHEMES_IPC } from '../../../shared/launcher/schemeList';
import { MEETING_IPC } from '../../../shared/meetings';
import { RECIPES_IPC } from '../../../shared/recipes/ipc';
import { RECORD_SCREEN_IPC } from '../../../shared/recordScreen';
import type { Cleared } from '../../../shared/sessions';
import { RECIPE_RUN_TOPIC } from 'offlane-core/shared/recipes/run';
import {
  MEETING_LINE_TOPIC,
  MEETING_TOPIC,
} from 'offlane-core/shared/meetings/api';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

/** The description of the API of the core the app ships. */
const shipped = apiOf(
  JSON.parse(readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8')),
);

const origin = 'app://offlane/';

describe('which way the core is reached', () => {
  test('with no OFFLANE_CORE, any build reaches it over its socket', () => {
    assert.equal(coreModeOf({}), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: '' }), 'socket');
  });

  test('OFFLANE_CORE chooses either way', () => {
    assert.equal(coreModeOf({ OFFLANE_CORE: 'socket' }), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: ' socket ' }), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: 'inproc' }), 'inproc');
    assert.equal(coreModeOf({ OFFLANE_CORE: ' inproc ' }), 'inproc');
  });

  test('anything else is the default, never the way back', () => {
    assert.equal(coreModeOf({ OFFLANE_CORE: 'Socket' }), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: 'Inproc' }), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: 'sockets' }), 'socket');
    assert.equal(coreModeOf({ OFFLANE_CORE: 'in-process' }), 'socket');
  });
});

describe('what the core’s description offers', () => {
  test('the shipped core’s methods, those that answer with bytes, its topics', () => {
    assert.ok(shipped.methods.has('dl.list'));
    assert.ok(shipped.methods.has('settings.get'));
    assert.ok(shipped.binary.has('pdf.picture'));
    assert.ok(shipped.binary.has('jobs.gifBytes'));
    // The shapes of these answers are among those the description shares.
    assert.ok(shipped.binary.has('jobs.previewBytes'));
    assert.ok(shipped.binary.has('pad.picture'));
    assert.equal(shipped.binary.has('jobs.makePreview'), false);
    assert.equal(shipped.binary.has('dl.list'), false);
    assert.ok(shipped.topics.has(IPC.toolJobUpdated));
    // What Record Meeting's window is told comes from these.
    assert.ok(shipped.topics.has(MEETING_TOPIC));
    assert.ok(shipped.topics.has(MEETING_LINE_TOPIC));
  });

  test('a damaged description gives fewer, never more', () => {
    for (const broken of [null, 'x', [], { methods: [] }, { methods: 1 }]) {
      const api = apiOf(broken);
      assert.equal(api.methods.size + api.binary.size + api.topics.size, 0);
    }
    const api = apiOf({
      methods: {
        'a.ok': { result: { properties: { binary: { const: true } } } },
        'a.not': { result: { properties: { binary: { const: 'yes' } } } },
        'a.bad': 'nope',
        ['a.' + 'x'.repeat(80)]: {},
      },
      topics: { 'x:y': {}, ['t:' + 'y'.repeat(80)]: {} },
    });
    assert.deepEqual([...api.methods], ['a.ok', 'a.not']);
    assert.deepEqual([...api.binary], ['a.ok']);
    assert.deepEqual([...api.topics], ['x:y']);
  });

  test('a shared shape is found only where the description has it', () => {
    const bytes = { properties: { binary: { const: true } } };
    const api = apiOf({
      $defs: { Piece: bytes, Words: { properties: {} } },
      methods: {
        'a.piece': { result: { $ref: '#/$defs/Piece' } },
        'a.words': { result: { $ref: '#/$defs/Words' } },
        'a.gone': { result: { $ref: '#/$defs/toString' } },
        'a.elsewhere': { result: { $ref: '#/other/Piece' } },
        'a.number': { result: { $ref: 7 } },
      },
    });
    assert.equal(api.methods.size, 5);
    assert.deepEqual([...api.binary], ['a.piece']);
    const none = apiOf({
      methods: { 'a.piece': { result: { $ref: '#/$defs/Piece' } } },
    });
    assert.equal(none.binary.size, 0);
  });

  test('the main window follows every event it followed in one process', () => {
    const topics = pageTopics(shipped, 'main');
    const mainEvents = Object.keys(PAGE_EVENTS).filter(
      (topic) => PAGE_EVENTS[topic] === 'main',
    );
    // Opening a file is the launcher telling the window, never the core,
    // and whether the core is away, or a sign-in link wasn't taken, is the
    // app's own to say; so is a change to the colour schemes, which main
    // hears from the core and tells the window itself; and so is how a
    // meeting stands and its lines, which main hears and tells Record
    // Meeting's window alone; and so is a recipe's run, which main hears
    // and tells the window without where its files are; and so is how a
    // screen recording stands, which main hears and tells without the
    // capture's id; and so are macOS's appearance and accent colour, which
    // main reads and tells the window itself; and so is the save folder as
    // words, which main tells the window as it changes it; and so is that
    // the window is to close.
    const appsOwn: string[] = [
      APP_OPEN,
      CORE_STATE_IPC.main,
      ACCOUNT_IPC.linkExpired,
      SCHEMES_IPC.changed,
      MEETING_IPC.changed,
      MEETING_IPC.line,
      RECIPES_IPC.runChanged,
      RECORD_SCREEN_IPC.changed,
      APP_LOOK_IPC.changed,
      APP_ACCENT_IPC.changed,
      APP_IPC.saveFolderChanged,
      APP_IPC.saveNow,
    ];
    assert.deepEqual(
      [...topics].sort(),
      mainEvents.filter((topic) => !appsOwn.includes(topic)).sort(),
    );
    assert.ok(!topics.includes(LAUNCHER_IPC.results as Topic));
    // The core's own run topic carries paths, so never reaches a page.
    assert.ok(!topics.includes(RECIPE_RUN_TOPIC as Topic));
    assert.ok(!Object.hasOwn(PAGE_EVENTS, RECIPE_RUN_TOPIC));
  });

  test('each method a channel names is one the shipped core describes', () => {
    for (const [channel, { method }] of Object.entries(PAGE_CHANNELS)) {
      if (method !== null) assert.ok(shipped.methods.has(method), channel);
    }
  });
});

describe('the page an owner names', () => {
  test('only this app’s own pages, by their window’s number', () => {
    assert.equal(localPage(localOwner(4)), 4);
    assert.equal(localPage(localOwner(0)), 0);
    assert.equal(localPage(ownerKey('local', '04')), null);
    assert.equal(localPage(ownerKey('local', '-1')), null);
    assert.equal(localPage(ownerKey('local', '1e3')), null);
    assert.equal(localPage(ownerKey('local', 'x')), null);
    assert.equal(localPage(ownerKey('c-1', 4)), null);
  });
});

/** A page's connection that answers from `answer` and keeps what it saw. */
class FakeClient implements PageClient {
  state: CoreClient['state'] = 'connected';
  closed = false;
  readonly calls: { method: string; params: unknown; options: unknown }[] = [];
  constructor(
    private readonly answer: (method: string, params: unknown) => unknown,
  ) {}
  call = (async (method: string, params?: unknown, options?: unknown) => {
    this.calls.push({ method, params, options });
    if (this.closed) throw new CoreCallError('closed');
    return this.answer(method, params);
  }) as PageClient['call'];
  close() {
    this.closed = true;
    this.state = 'gone';
  }
}

const api = {
  methods: new Set(['t.echo', 't.bytes', 't.fail']),
  binary: new Set(['t.bytes']),
};

function fakes(
  answer: (method: string, params: unknown) => unknown = (_m, p) => p,
) {
  const opened: FakeClient[] = [];
  let gate: Promise<void> = Promise.resolve();
  const open = async () => {
    await gate;
    const client = new FakeClient(answer);
    opened.push(client);
    return client;
  };
  const methods = socketMethods({ api, open });
  return {
    opened,
    methods,
    hold() {
      let release = () => {};
      gate = new Promise((done) => {
        release = done;
      });
      return () => release();
    },
  };
}

const call = (
  methods: ReturnType<typeof socketMethods>,
  name: string,
  page: number,
  params?: unknown,
  binary?: (bytes: Uint8Array) => void,
) => methods.call(name, appContext({ id: page }, binary), params);

describe('each page on a connection of its own', () => {
  test('a page’s calls share its connection; another page gets its own', async () => {
    const { opened, methods } = fakes();
    assert.deepEqual(await call(methods, 't.echo', 4, { a: 1 }), {
      result: { a: 1 },
    });
    await call(methods, 't.echo', 4, 2);
    await call(methods, 't.echo', 7, 3);
    assert.equal(opened.length, 2);
    assert.deepEqual(
      opened[0].calls.map((made) => made.params),
      [{ a: 1 }, 2],
    );
    assert.equal(methods.size, 2);
  });

  test('calls made at once while it opens open it once', async () => {
    const { opened, methods, hold } = fakes();
    const release = hold();
    const both = Promise.all([
      call(methods, 't.echo', 4, 1),
      call(methods, 't.echo', 4, 2),
    ]);
    release();
    assert.deepEqual(await both, [{ result: 1 }, { result: 2 }]);
    assert.equal(opened.length, 1);
  });

  test('a page that goes has its connection closed; a new one opens after', async () => {
    const { opened, methods } = fakes();
    await call(methods, 't.echo', 4);
    methods.forgetOwner(localOwner(4));
    await Promise.resolve();
    assert.equal(opened[0].closed, true);
    assert.equal(methods.size, 0);
    await call(methods, 't.echo', 4);
    assert.equal(opened.length, 2);
    assert.equal(opened[1].closed, false);
  });

  test('a page that goes while its connection is made never keeps it', async () => {
    const { opened, methods, hold } = fakes();
    const release = hold();
    const pending = call(methods, 't.echo', 4);
    methods.forgetOwner(localOwner(4));
    release();
    const outcome = await pending;
    assert.ok('error' in outcome);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].closed, true);
    assert.equal(methods.size, 0);
  });

  test('a method the core doesn’t describe is refused, and nothing opens', async () => {
    const { opened, methods } = fakes();
    const outcome = await call(methods, 'grants.create', 4, {});
    assert.ok('error' in outcome && outcome.error.code === -32601);
    assert.equal(methods.has('grants.create'), false);
    assert.equal(opened.length, 0);
  });

  test('an owner that isn’t one of the app’s pages is refused, and nothing opens', async () => {
    const { opened, methods } = fakes();
    const ctx: CallContext = {
      ...appContext({ id: 4 }),
      owner: ownerKey('c-9', 4),
    };
    const outcome = await methods.call('t.echo', ctx, null);
    assert.ok('error' in outcome && outcome.error.code === -32003);
    assert.equal(opened.length, 0);
  });

  test('the core’s error reaches the page as it sent it, buttons kept', async () => {
    const { methods } = fakes((method) => {
      if (method === 't.fail') {
        throw new CoreCallError('core', {
          code: -32000,
          message: 'This needs the Media toolkit.',
          data: { category: 'unknown', toolkit: 'media', junk: 1 } as never,
        });
      }
      throw new CoreCallError('core', { code: -1, message: 'Odd.' });
    });
    assert.deepEqual(await call(methods, 't.fail', 4), {
      error: {
        code: -32000,
        message: 'This needs the Media toolkit.',
        data: { category: 'unknown', toolkit: 'media' },
      },
    });
    // A code the core doesn't use is a failure.
    const odd = await call(methods, 't.echo', 4);
    assert.ok('error' in odd && odd.error.code === -32000);
  });

  test('bytes after an answer are the call’s, and reach the page as its answer', async () => {
    const bytes = Buffer.from([1, 2, 3]);
    const { opened, methods } = fakes((method) =>
      method === 't.bytes'
        ? { result: { binary: true, size: 3 }, bytes }
        : null,
    );
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const handle = ipcAdapter({
      ipcMain: {
        handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
          handlers.set(channel, fn),
      } as never,
      registry: methods,
      appOrigin: origin,
      channels: { 'test:bytes': { page: 'main', method: 't.bytes' } },
    });
    handle('test:bytes', 't.bytes', (id) => ({ id }));
    const answer = await handlers.get('test:bytes')!(
      { senderFrame: { url: `${origin}x` }, sender: { id: 4 } },
      'j-1',
    );
    assert.deepEqual(answer, { ok: true, value: bytes });
    const [made] = opened[0].calls;
    assert.deepEqual(made.params, { id: 'j-1' });
    assert.equal((made.options as { binary?: boolean }).binary, true);
    assert.ok((made.options as { signal?: unknown }).signal);
  });

  test('a connection that can’t be made fails the call, and is tried again', async () => {
    let fail = true;
    const methods = socketMethods({
      api,
      open: async () => {
        if (fail) throw new Error('nothing at the socket');
        return new FakeClient((_m, p) => p);
      },
    });
    const outcome = await call(methods, 't.echo', 4);
    assert.ok('error' in outcome && outcome.error.code === -32000);
    assert.equal(methods.size, 0);
    fail = false;
    assert.deepEqual(await call(methods, 't.echo', 4, 1), { result: 1 });
  });

  test('a connection the core turned away for good is made afresh', async () => {
    const { opened, methods } = fakes();
    await call(methods, 't.echo', 4);
    opened[0].state = 'gone';
    assert.deepEqual(await call(methods, 't.echo', 4, 5), { result: 5 });
    assert.equal(opened.length, 2);
    assert.equal(opened[0].closed, true);
  });

  test('as the app goes, every page’s connection closes and none opens', async () => {
    const { opened, methods } = fakes();
    await call(methods, 't.echo', 4);
    await call(methods, 't.echo', 5);
    methods.closeAll();
    await Promise.resolve();
    assert.ok(opened.every((client) => client.closed));
    const outcome = await call(methods, 't.echo', 6);
    assert.ok('error' in outcome);
    assert.equal(opened.length, 2);
  });
});

describe('events for the page', () => {
  test('only the topics asked for are handed on', async () => {
    const listeners: ((event: { topic: string; data: unknown }) => void)[] = [];
    const followed: Topic[][] = [];
    const client = {
      on: (_name: string, listener: (typeof listeners)[number]) => {
        listeners.push(listener);
        return () => listeners.splice(listeners.indexOf(listener), 1);
      },
      subscribe: async (topics: readonly Topic[]) => {
        followed.push([...topics]);
        return [...topics];
      },
    };
    const sent: [string, unknown][] = [];
    const stop = await forwardEvents(
      client as never,
      [IPC.toolJobUpdated as Topic],
      (topic, data) => sent.push([topic, data]),
    );
    assert.deepEqual(followed, [[IPC.toolJobUpdated]]);
    for (const listener of listeners) {
      listener({ topic: IPC.toolJobUpdated, data: 1 });
      listener({ topic: LAUNCHER_IPC.results, data: 2 });
    }
    assert.deepEqual(sent, [[IPC.toolJobUpdated, 1]]);
    stop();
    assert.equal(listeners.length, 0);
  });

  test('topics the core won’t follow leave nothing listening', async () => {
    let listening = 0;
    const client = {
      on: () => {
        listening += 1;
        return () => {
          listening -= 1;
        };
      },
      subscribe: async () => {
        throw new CoreCallError('core', { code: -32003, message: 'No.' });
      },
    };
    await assert.rejects(
      forwardEvents(client as never, [IPC.toolJobUpdated as Topic], () => {}),
    );
    assert.equal(listening, 0);
  });
});

/** How large the previews of PREVIEW_TOOL are: more than two pieces. */
const PREVIEW_BYTES = 20 * 1024 * 1024 + 77;
const PREVIEW_TOOL = 'preview-tool';
const previewFile = Buffer.alloc(PREVIEW_BYTES, 'Offlane’s preview, ');

/** The one tool, and another that makes a large preview. */
function withPreview(): ToolModules {
  const tools = oneTool();
  const handler = {
    options: {},
    previews: true,
    run: async (context: {
      outputPath(suffix: string, ext: string): string;
      note(text: string): void;
    }) => {
      writeFileSync(context.outputPath('-made', 'gif'), previewFile);
      context.note('A sample.');
    },
  };
  tools.handlers.set(PREVIEW_TOOL, handler as never);
  tools.options.set(PREVIEW_TOOL, {});
  tools.names.set(PREVIEW_TOOL, 'Preview Tool');
  tools.groups.set(PREVIEW_TOOL, 'video');
  tools.requirements.set(PREVIEW_TOOL, []);
  return tools;
}

describe('the released core, over its socket', () => {
  let root: string;
  let data: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  let main: CoreMain;
  const clients: CoreClient[] = [];
  const uid = process.getuid?.() ?? 0;

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    data = path.join(root, 'data');
    // Loaded after builtCore(), which gives the core's own requires of
    // Electron an empty module.
    builtCore();
    main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
    const { composeCore } = builtCore();
    void main.runCore({
      host: {
        packaged: false,
        getPath: (name) => path.join(root, name === 'logs' ? 'logs' : 'data'),
        moveProfile: () => {},
        stayOutOfDock: () => {},
        // macOS never asks these to open anything.
        onOpen: () => {},
        onActive: () => {},
        whenReady: async () => {},
        onWillQuit: (listener) => {
          willQuit = listener;
        },
        exit: () => {},
      },
      compose: (options) =>
        composeCore({
          ...options,
          tempDir: path.join(root, 'temp'),
          feed: null,
          env: {},
        }),
      electron: () => fakeElectron(path.join(root, 'home')),
      tools: withPreview,
      openLog: () => ({ write: () => {}, close: () => {} }),
      route: () => {},
      life: null,
      bundle: null,
    });
  });

  after(async () => {
    for (const client of clients) client.close();
    if (willQuit) {
      let done = false;
      willQuit(() => {
        done = true;
      });
      for (let i = 0; i < 100 && !done; i += 1) {
        await new Promise((wait) => setTimeout(wait, 50));
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  /** Joins the core as the app, as main does for each page. */
  const reach = async () => {
    const client = await reachCore({
      file: coreSocketPath(data, tmpdir(), uid)!,
      uid,
      packaged: false,
      version: '2.0.0',
      start: () => {},
      verifyServer: () => true,
      appSecret: async () => null,
    });
    clients.push(client);
    return client;
  };

  test('channels answer from the core, each page on its own connection', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const handle = ipcAdapter({
      ipcMain: {
        handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
          handlers.set(channel, fn),
      } as never,
      registry: methods,
      appOrigin: origin,
    });
    handle(IPC.listJobs, 'dl.list');
    handle(IPC.toolsList, 'jobs.list');
    const invoke = (channel: string, page: number, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url: `${origin}index.html` }, sender: { id: page } },
        ...args,
      );

    assert.deepEqual(await invoke(IPC.listJobs, 4), { ok: true, value: [] });
    assert.deepEqual(await invoke(IPC.toolsList, 4), { ok: true, value: [] });
    assert.equal(methods.size, 1);

    // The app's own code calls for a page the same way.
    const settings = await callForPage<{ downloadDir: string }>(
      methods,
      { id: 4 },
      'settings.get',
    );
    assert.equal(typeof settings.downloadDir, 'string');
    methods.closeAll();
  });

  test('History comes whole however large, a page at a time', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const list = () =>
      historyList(
        (method, params) => callForPage(methods, { id: 4 }, method, params),
        coreCodeOf,
      );
    assert.deepEqual(await list(), []);
    // Sessions whose pictures together are several times what one answer
    // over the socket may carry, as a History soon is.
    const thumbnail = `data:image/jpeg;base64,${'A'.repeat(400 * 1024)}`;
    const ids: string[] = [];
    for (let at = 0; at < 6; at += 1) {
      const id = randomUUID();
      ids.unshift(id);
      await callForPage(methods, { id: 4 }, 'sessions.save', {
        id,
        toolId: 'convert-video',
        title: `Session ${at}`,
        summary: '',
        meta: { thumbnail },
        state: '{}',
      });
    }
    // The whole list in one answer is too large to send…
    await assert.rejects(
      callForPage(methods, { id: 4 }, 'sessions.list'),
      /too large/,
    );
    // …but page by page, every session comes, newest first.
    assert.deepEqual(
      (await list()).map((session) => session.id),
      ids,
    );
    // Clearing answers the page an object, not null: nothing more to say.
    assert.deepEqual(
      await callForPage<Cleared>(methods, { id: 4 }, 'sessions.clear'),
      {},
    );
    methods.closeAll();
  });

  test('what one page began is that page’s alone, and goes with it', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const begin = (page: number) =>
      callForPage<string>(methods, { id: page }, 'recordings.begin', {
        type: 'audio/webm',
      });
    const discard = (page: number, id: string) =>
      call(methods, 'recordings.discard', page, { id });

    // Another page can't throw away a recording it didn't begin.
    const first = await begin(4);
    const refused = await discard(9, first);
    assert.ok('error' in refused, JSON.stringify(refused));
    assert.deepEqual(await discard(4, first), { result: null });

    // Once its page has gone, nobody holds it: a new page of the same
    // number is a new caller to the core.
    const second = await begin(4);
    methods.forgetOwner(localOwner(4));
    const after = await discard(4, second);
    assert.ok('error' in after, JSON.stringify(after));
    methods.closeAll();
  });

  test('a recording’s pieces reach the core in pieces it takes, in order', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const pieced = inPieces(methods);
    const id = await callForPage<string>(
      pieced,
      { id: 4 },
      'recordings.begin',
      {
        type: 'audio/webm',
      },
    );
    // More than one call's worth, as a page's piece can be.
    const piece = Uint8Array.from(
      { length: RECORDING_PIECE_BYTES * 2 + 123 },
      (_, i) => i % 251,
    );
    await callForPage(pieced, { id: 4 }, 'recordings.append', {
      id,
      data: piece.buffer,
    });
    await callForPage(pieced, { id: 4 }, 'recordings.append', {
      id,
      data: new Uint8Array([1, 2, 3]),
    });
    // Another page can't add to it.
    const refused = await pieced.call(
      'recordings.append',
      appContext({ id: 9 }),
      { id, data: new Uint8Array([1]).buffer },
    );
    assert.ok('error' in refused, JSON.stringify(refused));
    const saved = await callForPage<{ size: number; token: string }>(
      pieced,
      { id: 4 },
      'recordings.finish',
      { id },
    );
    assert.equal(saved.size, piece.byteLength + 3);
    methods.closeAll();
  });

  test('a large preview comes whole, and one cancelled between pieces leaves nothing', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const file = path.join(root, 'film.mp4');
    writeFileSync(file, 'x');
    const { token } = await callForPage<{ token: string }>(
      methods,
      { id: 4 },
      'sessions.addFile',
      { path: file, file: { name: 'film.mp4', size: 1, type: 'video/mp4' } },
    );
    const asked: string[] = [];
    let onPiece = () => {};
    const pieced = inPieces({
      has: methods.has,
      call: async (name, ctx, params) => {
        const outcome = await methods.call(name, ctx, params);
        asked.push(name);
        if (name === 'jobs.previewBytes') onPiece();
        return outcome;
      },
    });
    const make = (id: string) =>
      callForPage<{ bytes: Uint8Array; size: number; note?: string }>(
        pieced,
        { id: 4 },
        'jobs.makePreview',
        {
          id,
          toolId: PREVIEW_TOOL,
          media: { source: 'file', token },
          values: {},
          attachments: {},
        },
      );
    const previews = path.join(data, 'previews');
    const left = () => (existsSync(previews) ? readdirSync(previews) : []);

    const made = await make(randomUUID());
    assert.equal(made.size, PREVIEW_BYTES);
    assert.equal(made.note, 'A sample.');
    // Not compared as one, as a failure would print it all.
    assert.ok(previewFile.equals(made.bytes));
    assert.equal(
      asked.filter((name) => name === 'jobs.previewBytes').length,
      3,
    );
    assert.ok(existsSync(previews));
    assert.deepEqual(left(), []);

    const id = randomUUID();
    asked.length = 0;
    let cancelled: Promise<unknown> | undefined;
    onPiece = () => {
      assert.equal(left().length, 1);
      cancelled ??= callForPage(pieced, { id: 4 }, 'jobs.cancelPreview', {
        id,
      });
    };
    await assert.rejects(make(id), { message: 'Cancelled' });
    await cancelled;
    assert.equal(
      asked.filter((name) => name === 'jobs.previewBytes').length,
      1,
    );
    assert.deepEqual(left(), []);
    methods.closeAll();
  });

  test('a page gone between a preview’s pieces leaves nothing, and isn’t reached for again', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const file = path.join(root, 'gone.mp4');
    writeFileSync(file, 'x');
    const { token } = await callForPage<{ token: string }>(
      methods,
      { id: 4 },
      'sessions.addFile',
      { path: file, file: { name: 'gone.mp4', size: 1, type: 'video/mp4' } },
    );
    const previews = path.join(data, 'previews');
    let pieces = 0;
    const pieced = inPieces({
      has: methods.has,
      call: async (name, ctx, params) => {
        const answer = methods.call(name, ctx, params);
        if (name !== 'jobs.previewBytes') return answer;
        pieces += 1;
        // The page goes while its second piece is on the way.
        if (pieces === 2) {
          assert.equal(readdirSync(previews).length, 1);
          methods.forgetOwner(ctx.owner);
        }
        return answer;
      },
    });
    await assert.rejects(
      callForPage(pieced, { id: 4 }, 'jobs.makePreview', {
        id: randomUUID(),
        toolId: PREVIEW_TOOL,
        media: { source: 'file', token },
        values: {},
        attachments: {},
      }),
    );
    assert.equal(pieces, 2);
    // No connection is opened for a page that is no longer there.
    assert.equal(methods.size, 0);
    // The core hears of it a moment later, long before the minute it keeps
    // a preview nobody fetches.
    for (let i = 0; i < 100 && readdirSync(previews).length > 0; i += 1) {
      await new Promise((wait) => setTimeout(wait, 50));
    }
    assert.deepEqual(readdirSync(previews), []);
    methods.closeAll();
  });

  test('a file made playable by the core is served to its page alone', async () => {
    const methods = socketMethods({ api: shipped, open: reach });
    const file = path.join(root, 'clip.mp4');
    const bytes = Buffer.from(
      Array.from({ length: 5000 }, (_, i) => (i * 13) % 256),
    );
    writeFileSync(file, bytes);
    const { token } = await callForPage<{ token: string }>(
      methods,
      { id: 4 },
      'sessions.addFile',
      {
        path: file,
        file: { name: 'clip.mp4', size: bytes.byteLength, type: 'video/mp4' },
      },
    );
    const media = { source: 'file', token };
    const answer = await callForPage(methods, { id: 4 }, 'media.prepare', {
      media,
      track: 0,
      alone: false,
    });
    const served = new ServedMedia();
    const source = served.keep(4, answer);
    assert.equal('path' in source, false);
    assert.equal(source.prepared, 'direct');

    const part = await served.handle(
      new Request(source.url, { headers: { range: 'bytes=100-199' } }),
      4,
    );
    assert.equal(part.status, 206);
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      bytes.subarray(100, 200),
    );
    assert.equal((await served.handle(new Request(source.url), 9)).status, 404);
    // Stopping is answered, as the page's own; nothing waits now.
    assert.equal(
      await callForPage(methods, { id: 4 }, 'media.cancel', { media }),
      null,
    );
    // A path is never a reference the core plays.
    const refused = await methods.call('media.prepare', appContext({ id: 4 }), {
      media: { source: 'file', token: file },
    });
    assert.ok('error' in refused, JSON.stringify(refused));
    methods.closeAll();
  });

  test('the core’s events reach the page under their channel names', async () => {
    const own = await reach();
    const sent: string[] = [];
    await forwardEvents(own, pageTopics(shipped, 'main'), (topic) =>
      sent.push(topic),
    );
    const methods = socketMethods({ api: shipped, open: reach });
    const outcome = await call(methods, 'sessions.clear', 4);
    // With no Offlane folder in use, clearing has nothing more to say.
    assert.deepEqual(outcome, { result: {} });
    for (let i = 0; i < 40 && !sent.includes(IPC.sessionsChanged); i += 1) {
      await new Promise((wait) => setTimeout(wait, 25));
    }
    assert.ok(sent.includes(IPC.sessionsChanged), sent.join(', '));
    methods.closeAll();
  });
});
