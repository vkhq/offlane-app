// Where the app's pages reach methods. Each channel is answered only for the
// one page the table in pages.ts gives it, and maps to the one method the
// table names, which is called as the app with the page as the owner of
// what it makes. The answer goes back in the envelope the pages already
// read, so a page can't tell a method from the handler it replaced.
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
  type CallOutcome,
  type CoreError,
  errorData,
  toIpcResult,
} from 'offlane-core/shared/core/errors';
import { localOwner } from 'offlane-core/shared/core/owner';
import { type Principal, scopesFor } from 'offlane-core/shared/core/principal';
import type { IpcResult } from 'offlane-core/shared/ipc';
import { failed } from '../api/errors';
import type { CallContext } from '../api/method';
import type { Registry } from '../api/registry';
import {
  isUnder,
  PAGE_CHANNELS,
  pageAt,
  type PageChannel,
  type PageOrigins,
} from './pages';

/** What registers a page's messages: Electron's `ipcMain`, or a fake. */
export type PageIpcMain = Pick<IpcMain, 'handle' | 'on'>;

/** The table of channels, which tests may replace with their own. */
export type ChannelTable = Readonly<Record<string, PageChannel>>;

export type IpcAdapterDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: Registry;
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
  const { message, data } = error;
  return Object.assign(new Error(message), errorData(data));
}

/**
 * Calls a method as the app for one of its pages, from the app's own code
 * (a handler that shows a file needs the file first). Gives the result or
 * throws the call's error.
 */
export async function callForPage<T>(
  registry: Registry,
  page: Sender,
  method: string,
  params?: unknown,
): Promise<T> {
  const bytes = bytesAfter();
  const outcome = bytes.answer(
    await registry.call(method, appContext(page, bytes.take), params),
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
   * it, when that differs from the method's.
   */
  function ipcHandle(
    channel: string,
    method: string,
    toParams: (...args: unknown[]) => unknown = () => undefined,
    toAnswer: (result: unknown) => unknown = (result) => result,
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
        return toIpcResult(
          'result' in outcome ? { result: toAnswer(outcome.result) } : outcome,
        );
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
