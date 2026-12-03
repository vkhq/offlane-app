// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of the engines each tool offers:
// names, whether each can run, why not, and what a download would take;
// never a path. Each channel is one line naming its method, answered for
// the app's page only (see ipc/adapter.ts and methods/engines.ts).
// Downloads are asked for by engine (area and id), by an engine's
// language (with its code), or by part id, which EngineDownloads checks
// against what the app knows.
import { ENGINE_DOWNLOADS_IPC } from '../../shared/engineDownloads';
import { ENGINE_IPC } from '../../shared/engines';
import type { Registry } from '../api/registry';
import type { ipcAdapter } from '../ipc/adapter';
import { addEngineMethods } from '../methods/engines';
import type { EngineDownloads } from './downloads';
import type { Engines } from './index';

export function registerEngineIpc(deps: {
  registry: Registry;
  ipcHandle: ReturnType<typeof ipcAdapter>;
  engines: Engines;
  downloads: EngineDownloads;
}): void {
  const { ipcHandle } = deps;
  addEngineMethods(deps.registry, {
    engines: deps.engines,
    downloads: deps.downloads,
  });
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
