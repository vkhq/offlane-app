// Where the app's pages reach methods. Each channel is answered only for the
// app's own page, as every handler was before, and maps to one method, which
// is called as the app with the page as the owner of what it makes. The
// answer goes back in the envelope the pages already read, so a page can't
// tell a method from the handler it replaced.
//
// Electron's `ipcMain` is passed in, not imported, so tests drive this with
// a fake.
import type { IpcMain, IpcMainInvokeEvent } from 'electron';

import {
  type CallOutcome,
  type CoreError,
  errorData,
  toIpcResult,
} from '../../shared/core/errors';
import { localOwner } from '../../shared/core/owner';
import { type Principal, scopesFor } from '../../shared/core/principal';
import type { IpcResult } from '../../shared/ipc';
import type { CallContext } from '../api/method';
import type { Registry } from '../api/registry';

export type IpcAdapterDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: Registry;
  /** URL prefix the app's page is loaded from. */
  appOrigin: string;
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

export function ipcAdapter(deps: IpcAdapterDeps) {
  const fromApp = (event: IpcMainInvokeEvent) =>
    (event.senderFrame?.url ?? '').startsWith(deps.appOrigin);

  /**
   * Answers `channel` with `method`. A page sends its arguments one by one;
   * `toParams` makes them the method's params, which the method then checks
   * as untrusted. With none, the method gets no params.
   */
  function ipcHandle(
    channel: string,
    method: string,
    toParams: (...args: unknown[]) => unknown = () => undefined,
  ): void {
    if (!deps.registry.has(method)) {
      throw new Error(`Channel ${channel} names no method: ${method}`);
    }
    deps.ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<unknown>> => {
        if (!fromApp(event)) return forbidden;
        const bytes = bytesAfter();
        let ctx: CallContext;
        let params: unknown;
        try {
          ctx = appContext(event.sender, bytes.take);
          params = toParams(...args);
        } catch {
          return forbidden;
        }
        return toIpcResult(
          bytes.answer(await deps.registry.call(method, ctx, params)),
        );
      },
    );
  }

  return ipcHandle;
}
