// The launcher panel's preload, kept apart from the main window's so the
// panel's page gets only the few functions it needs. As there, it never gets
// ipcRenderer itself, which could call any channel.
import { contextBridge, ipcRenderer } from 'electron';

import type { IpcResult } from '../shared/ipc';
import { LAUNCHER_IPC, type LauncherState } from '../shared/launcher/types';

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
  /** Asks for the panel to be this many pixels tall; main clamps it. */
  resize: (height: number): void =>
    ipcRenderer.send(LAUNCHER_IPC.resize, height),
  /** After will-hide: the page has cleared itself, and that is drawn. */
  ready: (): void => ipcRenderer.send(LAUNCHER_IPC.ready),
  /** Runs an item (opens a tool), picked by its id; main does the rest. */
  run: async (itemId: string): Promise<void> => {
    const answer = (await ipcRenderer.invoke(LAUNCHER_IPC.run, {
      itemId,
    })) as IpcResult<void>;
    if (!answer.ok) throw new Error(answer.error.message);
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
  /** The panel is about to hide: clear the page, then call ready(). */
  onWillHide: (cb: () => void) => on(LAUNCHER_IPC.willHide, cb),
};

/** What the launcher page finds on `window.launcher`. */
export type LauncherApi = typeof launcher;

contextBridge.exposeInMainWorld('launcher', launcher);
