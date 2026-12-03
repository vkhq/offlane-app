// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of the engines each tool offers:
// names, whether each can run, why not, and what a download would take;
// never a path. Each channel is one line naming its method, answered for
// the app's page only (see ipc/adapter.ts and the core's methods/engines.ts, which the
// core registers).
// Downloads are asked for by engine (area and id), by an engine's
// language (with its code), or by part id, which EngineDownloads checks
// against what the app knows.
import { ENGINE_DOWNLOADS_IPC } from 'offlane-core/shared/engineDownloads';
import { ENGINE_IPC } from 'offlane-core/shared/engines';
import type { ipcAdapter } from '../ipc/adapter';

export function registerEngineIpc(deps: {
  ipcHandle: ReturnType<typeof ipcAdapter>;
}): void {
  const { ipcHandle } = deps;
  const engine = (area: unknown, id: unknown, language?: unknown) => ({
    area,
    id,
    language,
  });
  const part = (id: unknown) => ({ id });
  ipcHandle(ENGINE_IPC.view, 'engines.view');
  ipcHandle(ENGINE_DOWNLOADS_IPC.view, 'engines.downloads');
  ipcHandle(ENGINE_DOWNLOADS_IPC.languages, 'engines.languages', (area, id) =>
    engine(area, id),
  );
  ipcHandle(ENGINE_DOWNLOADS_IPC.sheet, 'engines.sheet', engine);
  ipcHandle(ENGINE_DOWNLOADS_IPC.start, 'engines.download', engine);
  ipcHandle(ENGINE_DOWNLOADS_IPC.cancel, 'engines.cancel', engine);
  ipcHandle(ENGINE_DOWNLOADS_IPC.remove, 'engines.remove', part);
  ipcHandle(ENGINE_DOWNLOADS_IPC.update, 'engines.update', part);
}
