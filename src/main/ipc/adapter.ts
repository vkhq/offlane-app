// Where the app's pages reach methods. Each channel is answered only for the
// one page the table in pages.ts gives it, and maps to the one method the
// table names, which is called as the app with the page as the owner of
// what it makes. The answer goes back in the envelope the pages already
// read, so a page can't tell a method from the handler it replaced.
//
// The methods are the core's, reached one of two ways: its table in this
// process, or the core's own process over its socket, where each page has a
// connection of its own (see socketMethods). The pages can't tell which.
//
// Electron's `ipcMain` is passed in, not imported, so tests drive this with
// a fake.
import type {
  IpcMain,
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents,
} from 'electron';

import {
  type CallOptions,
  CoreCallError,
  type CoreClient,
  type CoreEvent,
} from 'offlane-core/client';
import {
  type CallOutcome,
  type CoreError,
  errorCodes,
  errorData,
  toIpcResult,
} from 'offlane-core/shared/core/errors';
import {
  LOCAL_CONNECTION,
  localOwner,
  onConnection,
  type OwnerKey,
  pageOf,
} from 'offlane-core/shared/core/owner';
import { type Principal, scopesFor } from 'offlane-core/shared/core/principal';
import { APP_OPEN_TOPIC, type Topic } from 'offlane-core/shared/core/topics';
import type { IpcResult } from 'offlane-core/shared/ipc';
import type { CallContext } from 'offlane-core/dist/core.js';
import { EDGE_TRAY_TOPIC } from '../../shared/launcher/edgeTray';
import { failed } from './errors';
import {
  isUnder,
  PAGE_CHANNELS,
  PAGE_EVENTS,
  pageAt,
  type PageChannel,
  type PageName,
  type PageOrigins,
} from './pages';

/** What registers a page's messages: Electron's `ipcMain`, or a fake. */
export type PageIpcMain = Pick<IpcMain, 'handle' | 'on'>;

/** The table of channels, which tests may replace with their own. */
export type ChannelTable = Readonly<Record<string, PageChannel>>;

/**
 * The methods a page's calls reach: the core's own table, run in this
 * process (its Registry is one), or the core over its socket (see
 * socketMethods). `name` and `params` are the page's, so untrusted.
 */
export interface MethodTable {
  has(name: string): boolean;
  call(name: string, ctx: CallContext, params: unknown): Promise<CallOutcome>;
}

export type IpcAdapterDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: MethodTable;
  /** URL prefix the page these channels answer is loaded from. */
  appOrigin: string;
  /** Which page and method each channel has; pages.ts's by default. */
  channels?: ChannelTable;
};

const app: Principal = Object.freeze({ kind: 'app' });

/** Everything the app holds, made once. */
const appScopes = scopesFor(app);

/** The page an invoke came from, by its window's number. */
type Sender = { id: number };

/**
 * The context for a call the app makes for one of its pages. Nothing the
 * app's pages ask for can be cancelled yet, so the signal never fires.
 * `binary` takes the bytes a method sends after its answer, when the caller
 * can take them.
 */
export function appContext(
  page: Sender,
  binary?: (bytes: Uint8Array) => void,
): CallContext {
  return {
    principal: app,
    scopes: appScopes,
    owner: localOwner(page.id),
    signal: new AbortController().signal,
    ...(binary && { binary }),
    audit: () => {},
  };
}

/**
 * Keeps the bytes a method sends after its answer, so they can be the
 * answer: a page gets them in one piece, as it did before methods.
 */
function bytesAfter() {
  let bytes: Uint8Array | undefined;
  return {
    take: (sent: Uint8Array) => {
      bytes = sent;
    },
    answer: (outcome: CallOutcome): CallOutcome =>
      bytes && 'result' in outcome ? { result: bytes } : outcome,
  };
}

const forbidden: IpcResult<never> = {
  ok: false,
  error: { message: 'Forbidden' },
};

/** An error that carries a failed call's words and the page's buttons. */
function outcomeError(error: CoreError): Error {
  const { code, message, data } = error;
  // The core's code goes with it for the app's own code to read (see
  // coreCodeOf); a page is never sent it, as `failed` reads only the rest.
  return Object.assign(new Error(message), errorData(data), { coreCode: code });
}

/** The core's error code on an error `callForPage` threw, if it has one. */
export const coreCodeOf = (error: unknown): number | undefined => {
  const code = (error as { coreCode?: unknown } | null)?.coreCode;
  return typeof code === 'number' ? code : undefined;
};

/**
 * Calls a method as the app for one of its pages, from the app's own code
 * (a handler that shows a file needs the file first). Gives the result or
 * throws the call's error. `signal`, where given, stops the call: the one
 * way a page's call can be stopped.
 */
export async function callForPage<T>(
  registry: MethodTable,
  page: Sender,
  method: string,
  params?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const bytes = bytesAfter();
  const ctx = appContext(page, bytes.take);
  const outcome = bytes.answer(
    await registry.call(method, signal ? { ...ctx, signal } : ctx, params),
  );
  if ('error' in outcome) throw outcomeError(outcome.error);
  return outcome.result as T;
}

/** The table's entry for `channel`; registering one it lacks is a mistake
 *  in the app, found as it starts. */
function entryOf(channels: ChannelTable, channel: string): PageChannel {
  if (!Object.hasOwn(channels, channel)) {
    throw new Error(`No page sends ${channel}`);
  }
  return channels[channel];
}

/** Whether an event came from a page at `origin`. */
const fromOrigin = (
  event: IpcMainEvent | IpcMainInvokeEvent,
  origin: string,
): boolean => isUnder(event.senderFrame?.url ?? '', origin);

/**
 * Electron's `ipcMain`, letting each channel be registered only if the table
 * gives it a page, and answering it only for that page: a message from the
 * other page, or from one that went elsewhere, is refused (an invoke) or
 * dropped (a one-way message) before its handler sees it. Every channel the
 * app registers goes through this, whatever checks its handler makes too.
 */
export function pageGuard(
  ipcMain: PageIpcMain,
  origins: PageOrigins,
  channels: ChannelTable = PAGE_CHANNELS,
): PageIpcMain {
  /** Whether `event` came from the page the table gives `channel`. */
  const allowed = (channel: string, event: IpcMainEvent | IpcMainInvokeEvent) =>
    pageAt(event.senderFrame?.url, origins) === entryOf(channels, channel).page;

  const guard: PageIpcMain = {
    handle(channel, listener) {
      entryOf(channels, channel);
      ipcMain.handle(channel, (event, ...args) =>
        allowed(channel, event) ? listener(event, ...args) : forbidden,
      );
    },
    on(channel, listener) {
      entryOf(channels, channel);
      ipcMain.on(channel, (event, ...args) => {
        if (allowed(channel, event)) listener(event, ...args);
      });
      return guard as IpcMain;
    },
  };
  return guard;
}

export function ipcAdapter(deps: IpcAdapterDeps) {
  const channels = deps.channels ?? PAGE_CHANNELS;

  /**
   * Answers `channel` with `method`, the one the table names for it. A page
   * sends its arguments one by one; `toParams` makes them the method's
   * params, which the method then checks as untrusted. With none, the method
   * gets no params. `toAnswer` shapes the result as the page has always had
   * it, when that differs from the method's; it is given a way to call
   * other methods for the same page, where the answer needs more than the
   * method says.
   */
  function ipcHandle(
    channel: string,
    method: string,
    toParams: (...args: unknown[]) => unknown = () => undefined,
    toAnswer: (
      result: unknown,
      call: (method: string) => Promise<unknown>,
    ) => unknown = (result) => result,
  ): void {
    if (entryOf(channels, channel).method !== method) {
      throw new Error(`Channel ${channel} doesn’t answer with ${method}`);
    }
    if (!deps.registry.has(method)) {
      throw new Error(`Channel ${channel} names no method: ${method}`);
    }
    deps.ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<unknown>> => {
        if (!fromOrigin(event, deps.appOrigin)) return forbidden;
        const bytes = bytesAfter();
        let ctx: CallContext;
        let params: unknown;
        try {
          ctx = appContext(event.sender, bytes.take);
          params = toParams(...args);
        } catch {
          return forbidden;
        }
        const outcome = bytes.answer(
          await deps.registry.call(method, ctx, params),
        );
        if (!('result' in outcome)) return toIpcResult(outcome);
        const page = event.sender;
        return toIpcResult({
          result: await toAnswer(outcome.result, (more) =>
            callForPage(deps.registry, page, more),
          ),
        });
      },
    );
  }

  return ipcHandle;
}

/**
 * Handlers for the app's own work on a page's behalf (a dialog, the Finder,
 * the clipboard, the player), behind the same checks as a method's channel:
 * the table must list the channel, the page must be the one at `appOrigin`,
 * and the answer is the envelope, failing as a method fails, with the
 * page's buttons kept and any path cut to its file's name.
 */
export function screenHandlers(deps: {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  channels?: ChannelTable;
}) {
  const channels = deps.channels ?? PAGE_CHANNELS;

  /** Registers a handler told which page asked. */
  function handleFrom<A extends unknown[], R>(
    channel: string,
    fn: (sender: WebContents, ...args: A) => R | Promise<R>,
  ): void {
    entryOf(channels, channel);
    deps.ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<Awaited<R>>> => {
        if (!fromOrigin(event, deps.appOrigin)) return forbidden;
        try {
          return { ok: true, value: await fn(event.sender, ...(args as A)) };
        } catch (error) {
          return toIpcResult<Awaited<R>>({ error: failed(error) });
        }
      },
    );
  }

  /** Registers a handler that needn't know which page asked. */
  function handle<A extends unknown[], R>(
    channel: string,
    fn: (...args: A) => R | Promise<R>,
  ): void {
    handleFrom(channel, (_sender, ...args: A) => fn(...args));
  }

  return { handleFrom, handle };
}

// The core over its socket. The core runs as a process of its own, and the
// app's calls for its pages go to it as a client. Each page gets a
// connection of its own: the core names what a caller owns (a PDF it
// opened, a recording it is making, a run it started) by its connection,
// and the wire has no way to name a page on a shared one. When a page goes,
// or loads afresh, its connection is closed, and the core lets go of
// everything it held, as it does for any connection that goes; work the
// person started (jobs, downloads) carries on.

/** Which way the app reaches the core's methods. */
export type CoreMode = 'inproc' | 'socket';

/**
 * The way this run of the app reaches the core: in this process, or the
 * core's own process over its socket. Over its socket is the default, in
 * a packaged app as in development, so quitting the app leaves the core and
 * its work running. `OFFLANE_CORE` (`inproc` or `socket`, exactly) chooses
 * either way instead, in any build: `inproc` is the way back while both
 * are kept, which a packaged app takes only when it is set in the
 * environment it is started with.
 */
export function coreModeOf(
  env: Readonly<Record<string, string | undefined>>,
): CoreMode {
  const asked = env.OFFLANE_CORE?.trim();
  return asked === 'inproc' ? 'inproc' : 'socket';
}

/** The description of the core's API that its build writes beside it. */
export const CORE_API_FILE = 'core-api.schema.json';

/** What the core's API offers, as its build describes it. */
export type CoreApi = {
  methods: ReadonlySet<string>;
  /** The methods whose answer is followed by bytes. */
  binary: ReadonlySet<string>;
  topics: ReadonlySet<string>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The longest method or topic name kept from the description. */
const MAX_NAME = 64;

/** Where the description keeps the shapes several methods share. */
const SHARED_SHAPE = '#/$defs/';

/** An answer's shape, found among the shared ones where the description
 *  only names it. */
function shapeOf(schema: Record<string, unknown>, result: unknown): unknown {
  if (!isRecord(result) || typeof result.$ref !== 'string') return result;
  const { $defs } = schema;
  const { $ref } = result;
  if (!isRecord($defs) || !$ref.startsWith(SHARED_SHAPE)) return undefined;
  const name = $ref.slice(SHARED_SHAPE.length);
  return Object.hasOwn($defs, name) ? $defs[name] : undefined;
}

/**
 * Reads the description of the core's API: the methods it has, those whose
 * answer carries bytes, and the topics it tells of. Anything that isn't one
 * is left out, so a damaged description gives fewer, never more.
 */
export function apiOf(schema: unknown): CoreApi {
  const methods = new Set<string>();
  const binary = new Set<string>();
  const topics = new Set<string>();
  if (isRecord(schema) && isRecord(schema.methods)) {
    for (const [name, method] of Object.entries(schema.methods)) {
      if (name.length > MAX_NAME || !isRecord(method)) continue;
      methods.add(name);
      const result = shapeOf(schema, method.result);
      const said = isRecord(result) && isRecord(result.properties);
      const flag = said ? (result.properties as Record<string, unknown>) : {};
      if (isRecord(flag.binary) && flag.binary.const === true) {
        binary.add(name);
      }
    }
  }
  if (isRecord(schema) && isRecord(schema.topics)) {
    for (const name of Object.keys(schema.topics)) {
      if (name.length <= MAX_NAME) topics.add(name);
    }
  }
  return { methods, binary, topics };
}

/**
 * Topics of the core's that main follows itself, and never hands a page,
 * though a page's channel has the same name: the core's `app:open` asks the
 * app to show its window or open a link or files, while the main window's
 * `app:open` is main asking it to open a page. What the Top-Edge Tray holds
 * is for the tray, which main draws: handed to the panel's page instead, it
 * would never reach it.
 */
const MAINS_OWN: ReadonlySet<string> = new Set([
  APP_OPEN_TOPIC,
  EDGE_TRAY_TOPIC,
]);

/**
 * The topics one page follows that the core tells of, under the channel
 * names the page already listens on. Others the page follows (the launcher
 * telling the main window to open a file, say) are the app's own.
 */
export const pageTopics = (
  api: Pick<CoreApi, 'topics'>,
  page: PageName,
  events: Readonly<Record<string, PageName>> = PAGE_EVENTS,
): Topic[] =>
  Object.keys(events).filter(
    (topic) =>
      events[topic] === page && api.topics.has(topic) && !MAINS_OWN.has(topic),
  ) as Topic[];

/**
 * Follows `topics` on the core and hands each of their events to `send`,
 * as the page has always been sent it. Nothing else the client follows is
 * handed on. Resolves once the core follows them, with a function that
 * stops handing them on.
 */
export async function forwardEvents(
  client: Pick<CoreClient, 'on' | 'subscribe'>,
  topics: readonly Topic[],
  send: (topic: string, data: unknown) => void,
): Promise<() => void> {
  const wanted = new Set<string>(topics);
  const stop = client.on('event', ({ topic, data }: CoreEvent) => {
    if (wanted.has(topic)) send(topic, data);
  });
  try {
    await client.subscribe(topics);
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

/** A page's connection to the core, as the socket mode uses it. */
export type PageClient = Pick<CoreClient, 'call' | 'close' | 'state'>;

export type SocketMethodsDeps = {
  /** What the core offers, from its build's description. */
  api: Pick<CoreApi, 'methods' | 'binary'>;
  /** Opens a connection to the core, let in as the app. */
  open: () => Promise<PageClient>;
  log?: (line: string) => void;
};

/** The core's methods over its socket, each page on its own connection. */
export interface SocketMethods extends MethodTable {
  /** Lets go of the page `owner` names: its connection is closed, and the
   *  core lets go of everything the page held. */
  forgetOwner(owner: OwnerKey): void;
  /** Closes every page's connection, as the app goes, and opens no more.
   *  The core carries on with the work they started. */
  closeAll(): void;
  /** The pages with a connection, made or being made. */
  readonly size: number;
}

/** Said when the core can't be reached for a page's call. */
const unreachable: CoreError = {
  code: errorCodes.failed,
  message: 'Offlane’s background part isn’t answering. Try again in a moment.',
};

const notOurs: CoreError = { code: errorCodes.forbidden, message: 'Forbidden' };

const noMethod: CoreError = {
  code: errorCodes.noMethod,
  message: 'Offlane’s background part can’t do that.',
};

/**
 * The page an owner key names, when it is one of this app's own pages: a
 * window's number, written as the number it is. Null for anything else,
 * which no connection is opened for.
 */
export function localPage(owner: OwnerKey): number | null {
  if (!onConnection(owner, LOCAL_CONNECTION)) return null;
  const written = pageOf(owner);
  const page = Number(written);
  return Number.isSafeInteger(page) && page >= 0 && String(page) === written
    ? page
    : null;
}

const KNOWN_CODES: ReadonlySet<number> = new Set(Object.values(errorCodes));

/**
 * A failed call's error, as the core sent it, kept to what the page may be
 * told: a code the core uses (any other is a failure), its words, and only
 * well-formed buttons.
 */
function fromWire(error: CoreCallError): CoreError {
  const sent = error.toCoreError();
  const data = errorData(sent.data);
  return {
    code: KNOWN_CODES.has(sent.code)
      ? (sent.code as CoreError['code'])
      : errorCodes.failed,
    message: sent.message,
    ...(data && { data }),
  };
}

type PageEntry = { made: Promise<PageClient>; client: PageClient | null };

/**
 * The core's methods, reached over its socket. A call is made on its page's
 * own connection, opened at the page's first call; a method the core
 * doesn't describe is refused here without being sent. The answer is the
 * core's own, error and all, so the page sees what it saw in one process;
 * bytes that follow an answer go to the call's `binary`, as a method in
 * this process sends them.
 */
export function socketMethods(deps: SocketMethodsDeps): SocketMethods {
  const { api, open, log = () => {} } = deps;
  const pages = new Map<number, PageEntry>();
  let closed = false;

  const forget = (page: number): void => {
    const entry = pages.get(page);
    if (!entry) return;
    pages.delete(page);
    entry.made.then(
      (client) => client.close(),
      () => {},
    );
  };

  const clientFor = (page: number): Promise<PageClient> => {
    const found = pages.get(page);
    if (found) return found.made;
    if (closed) return Promise.reject(new Error('The app is going.'));
    const entry: PageEntry = {
      made: open().then((client) => {
        // The page went, or the app began to go, while it was being made:
        // a connection no page will close is never kept.
        if (pages.get(page) !== entry) {
          client.close();
          throw new Error('The page went.');
        }
        entry.client = client;
        return client;
      }),
      client: null,
    };
    pages.set(page, entry);
    entry.made.catch((error: unknown) => {
      if (pages.get(page) !== entry) return;
      pages.delete(page);
      log(`A page couldn't reach the core: ${String(error)}`);
    });
    return entry.made;
  };

  /** The page's connection, made afresh once if the core turned the last
   *  one away for good. */
  const liveClientFor = async (page: number): Promise<PageClient> => {
    const client = await clientFor(page);
    if (client.state !== 'gone') return client;
    if (pages.get(page)?.client === client) forget(page);
    return clientFor(page);
  };

  return {
    has: (name) => api.methods.has(name),
    async call(name, ctx, params): Promise<CallOutcome> {
      if (!api.methods.has(name)) return { error: noMethod };
      const page = localPage(ctx.owner);
      if (page === null) return { error: notOurs };
      let client: PageClient;
      try {
        client = await liveClientFor(page);
      } catch {
        return { error: unreachable };
      }
      const options: CallOptions = { signal: ctx.signal };
      try {
        if (api.binary.has(name)) {
          const { result, bytes } = await client.call(name, params, {
            ...options,
            binary: true,
          });
          if (bytes) ctx.binary?.(bytes);
          return { result };
        }
        return { result: await client.call(name, params, options) };
      } catch (error) {
        return {
          error: error instanceof CoreCallError ? fromWire(error) : unreachable,
        };
      }
    },
    forgetOwner(owner) {
      const page = localPage(owner);
      if (page !== null) forget(page);
    },
    closeAll() {
      closed = true;
      for (const page of pages.keys()) forget(page);
    },
    get size() {
      return pages.size;
    },
  };
}
