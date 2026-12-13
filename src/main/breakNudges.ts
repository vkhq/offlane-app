// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Break Nudges, for the main window's page: the
// core's settings, and a change to them, checked here and again by the
// core. The core watches the clock and shows each nudge itself.
import { BREAKS_IPC, breakChangeParam } from '../shared/breakNudges';
import type { ipcAdapter } from './ipc/adapter';

export function registerBreakNudgesIpc(
  ipcHandle: ReturnType<typeof ipcAdapter>,
): void {
  ipcHandle(BREAKS_IPC.state, 'breaks.state');
  ipcHandle(BREAKS_IPC.set, 'breaks.set', breakChangeParam);
}
