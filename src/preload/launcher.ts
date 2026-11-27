// The launcher panel's preload, kept apart from the main window's so the
// panel's page gets only the few functions it needs. As there, it never gets
// ipcRenderer itself, which could call any channel.
import { contextBridge } from 'electron';

const launcher = {};

/** What the launcher page finds on `window.launcher`. */
export type LauncherApi = typeof launcher;

contextBridge.exposeInMainWorld('launcher', launcher);
