// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window's pages are told of the engines each tool offers:
// names, whether each can run, why not, and what a download would take;
// never a path. Only the main window's page may ask, checked by its URL;
// each request is answered with an IpcResult.
import { ENGINE_IPC, type EngineView } from '../../shared/engines';
import { fromOrigin } from '../launcher/ipc';
import type { Engines } from './index';

export function registerEngineIpc(deps: {
  appOrigin: string;
  engines: Engines;
}): void {
  const { handle } = fromOrigin(deps.appOrigin);
  handle(ENGINE_IPC.view, (): EngineView => deps.engines.view());
}
