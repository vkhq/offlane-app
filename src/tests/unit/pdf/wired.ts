// The PDF handlers as main registers them, over a fake ipcMain: every
// channel answered by a method goes through the app's real channel adapter
// and comes back as the page reads it, its envelope opened. A failure is
// thrown as an Error with the words the page would get; nothing else of
// what main threw reaches here, as nothing else reaches a page.
import type { IpcMainInvokeEvent } from 'electron';

import { Registry } from '../../../main/api/registry';
import { ipcAdapter } from '../../../main/ipc/adapter';
import { addPdfMethods, type PdfMethodsDeps } from '../../../main/methods/pdf';
import {
  type PdfIpcDeps,
  type PdfPage,
  registerPdfIpc,
} from '../../../main/pdf/ipc';
import type { IpcResult } from 'offlane-core/shared/ipc';

/** Where the app's page is loaded from, in these tests. */
const origin = 'app://bundle/main_window';

export type PdfHandler = (page: PdfPage, ...args: unknown[]) => unknown;

/** What tests give: the methods' parts and the screen's, as the core and
 *  the app each give theirs. */
export type WiredDeps = PdfMethodsDeps &
  Omit<
    PdfIpcDeps,
    'registry' | 'ipcHandle' | 'handleFrom' | 'methods' | 'looks' | 'out'
  >;

/** A result's value, or its failure thrown as the page would read it. */
function opened(result: IpcResult<unknown>): unknown {
  if (result.ok) return result.value;
  const { message, ...rest } = result.error;
  throw Object.assign(new Error(message), rest);
}

export function wirePdf(deps: WiredDeps) {
  const registry = new Registry();
  const handlers = new Map<string, PdfHandler>();
  const ipcMain = {
    handle: (
      channel: string,
      fn: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
    ) => {
      handlers.set(channel, async (page, ...args) =>
        opened(
          (await fn(
            {
              senderFrame: { url: `${origin}/pdf` },
              sender: page,
            } as unknown as IpcMainInvokeEvent,
            ...args,
          )) as IpcResult<unknown>,
        ),
      );
    },
  };
  const methods = addPdfMethods(registry, deps);
  const ipc = registerPdfIpc({
    ...deps,
    looks: deps.looks !== undefined,
    out: deps.out !== undefined,
    methods,
    registry,
    ipcHandle: ipcAdapter({ ipcMain, registry, appOrigin: origin }),
    handleFrom: (channel, fn) => handlers.set(channel, fn as PdfHandler),
  });
  /** Calls a channel as `page`, which main watches from its first call. */
  const call = async (channel: string, page: PdfPage, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`No handler for ${channel}`);
    ipc.watch(page);
    return handler(page, ...args);
  };
  return { call, ipc, registry, handlers };
}
