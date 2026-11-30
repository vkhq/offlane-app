// The launcher panel's preload, kept apart from the main window's so the
// panel's page gets only the few functions it needs. As there, it never gets
// ipcRenderer itself, which could call any channel.
import { contextBridge, ipcRenderer } from 'electron';

import type { IpcResult } from '../shared/ipc';
import {
  type ActionDescriptor,
  LAUNCHER_IPC,
  type LauncherContext,
  type LauncherState,
  type ResultsChunk,
  type RunRequest,
  type RunResult,
  type SearchRequest,
  type SearchResponse,
} from '../shared/launcher/types';

/** Listens for a message from main; returns a function that stops it. */
function on(channel: string, cb: () => void): () => void {
  const listener = () => cb();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const launcher = {
  /** Asks main to hide the panel (it first sends will-hide). */
  hide: async (): Promise<void> => {
    await ipcRenderer.invoke(LAUNCHER_IPC.hide);
  },
  /** After will-hide: the page has cleared itself, and that is drawn. */
  ready: (): void => ipcRenderer.send(LAUNCHER_IPC.ready),
  /** After shown: the page's first fresh frame is drawn. */
  painted: (): void => ipcRenderer.send(LAUNCHER_IPC.painted),
  /** Does something to an item (opens a tool, runs a command), named by
   *  its id; main checks it and does the rest. */
  run: async (request: RunRequest): Promise<RunResult> => {
    const answer = (await ipcRenderer.invoke(
      LAUNCHER_IPC.run,
      request,
    )) as IpcResult<RunResult>;
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  },
  /** Every action for an item, for the ⌘K panel. */
  actions: async (itemId: string): Promise<ActionDescriptor[]> => {
    const answer = (await ipcRenderer.invoke(LAUNCHER_IPC.actions, {
      itemId,
    })) as IpcResult<ActionDescriptor[]>;
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  },
  /** The apps main finds for a query (an empty one: those used most),
   *  scored to merge with the page's own results. */
  search: async (request: SearchRequest): Promise<SearchResponse> => {
    const answer = (await ipcRenderer.invoke(
      LAUNCHER_IPC.search,
      request,
    )) as IpcResult<SearchResponse>;
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  },
  /** Files for a search, as main finds them; returns a function that stops
   *  listening. */
  onResults: (cb: (chunk: ResultsChunk) => void): (() => void) => {
    const listener = (_event: unknown, chunk: ResultsChunk) => cb(chunk);
    ipcRenderer.on(LAUNCHER_IPC.results, listener);
    return () => ipcRenderer.removeListener(LAUNCHER_IPC.results, listener);
  },
  /** Stops the file search under way. */
  cancel: (): void => ipcRenderer.send(LAUNCHER_IPC.cancel),
  /** Icons by key (at most 30), as data: URLs; a key with no icon is
   *  left out. */
  icons: async (keys: string[]): Promise<Record<string, string>> => {
    const answer = (await ipcRenderer.invoke(
      LAUNCHER_IPC.icons,
      keys,
    )) as IpcResult<Record<string, string>>;
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  },
  /** What to list now: which hidden-until-enabled tools are on. */
  state: async (): Promise<LauncherState> => {
    const answer = (await ipcRenderer.invoke(
      LAUNCHER_IPC.state,
    )) as IpcResult<LauncherState>;
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  },
  /** The panel is about to show. */
  onShown: (cb: () => void) => on(LAUNCHER_IPC.shown, cb),
  /** Just after it: what main noticed, if anything (a copied link). */
  onContext: (cb: (context: LauncherContext) => void): (() => void) => {
    const listener = (_event: unknown, context: LauncherContext) => cb(context);
    ipcRenderer.on(LAUNCHER_IPC.context, listener);
    return () => ipcRenderer.removeListener(LAUNCHER_IPC.context, listener);
  },
  /** The panel is about to hide: clear the page, then call ready(). */
  onWillHide: (cb: () => void) => on(LAUNCHER_IPC.willHide, cb),
};

/** What the launcher page finds on `window.launcher`. */
export type LauncherApi = typeof launcher;

contextBridge.exposeInMainWorld('launcher', launcher);
