// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of the engines each tool offers:
// names, whether each can run, why not, and what a download would take;
// never a path. Only the main window's page may ask, checked by its URL;
// each request is answered with an IpcResult. Downloads are asked for by
// engine (area and id), by an engine's language (with its code), or by
// part id, which EngineDownloads checks against what the app knows.
import { ENGINE_DOWNLOADS_IPC } from '../../shared/engineDownloads';
import { ENGINE_IPC, type EngineView } from '../../shared/engines';
import { fromOrigin } from '../launcher/ipc';
import { type EngineDownloads, pageMessage } from './downloads';
import type { Engines } from './index';

export function registerEngineIpc(deps: {
  appOrigin: string;
  engines: Engines;
  downloads: EngineDownloads;
}): void {
  const { handle } = fromOrigin(deps.appOrigin);
  const { downloads } = deps;
  /** Answers with `work`'s result; a failure's words never name a path
   *  (a system error from the disk would). */
  const safe = async <T>(work: () => T | Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw new Error(
        pageMessage(error instanceof Error ? error.message : String(error)),
      );
    }
  };
  handle(ENGINE_IPC.view, (): EngineView => deps.engines.view());
  handle(ENGINE_DOWNLOADS_IPC.view, () => downloads.view());
  handle(ENGINE_DOWNLOADS_IPC.languages, (area: unknown, id: unknown) =>
    safe(() => downloads.languages(area, id)),
  );
  handle(
    ENGINE_DOWNLOADS_IPC.sheet,
    (area: unknown, id: unknown, language?: unknown) =>
      safe(() => downloads.sheet(area, id, language)),
  );
  handle(
    ENGINE_DOWNLOADS_IPC.start,
    (area: unknown, id: unknown, language?: unknown) =>
      safe(() => downloads.start(area, id, language)),
  );
  handle(
    ENGINE_DOWNLOADS_IPC.cancel,
    (area: unknown, id: unknown, language?: unknown) =>
      safe(() => downloads.cancel(area, id, language)),
  );
  handle(ENGINE_DOWNLOADS_IPC.remove, (id: unknown) =>
    safe(() => downloads.remove(id)),
  );
  handle(ENGINE_DOWNLOADS_IPC.update, (program: unknown) =>
    safe(() => downloads.update(program)),
  );
}
