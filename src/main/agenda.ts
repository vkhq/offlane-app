// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Agenda, for the main window's page: the core's
// settings for the notification before an event and the menu bar line,
// which calendars it reads, and Calendar's permission. Each channel is one
// of the core's methods, asked as the page; what the page sends is checked
// here and again by the core.
//
// macOS is asked for Calendar only by `agenda.allow`, which only the Allow
// Calendar button sends: listing the calendars never asks.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import {
  AGENDA_IPC,
  alertChangeParam,
  calendarChoiceParam,
  privacyPaneParam,
} from '../shared/agenda';
import { type ipcAdapter, screenHandlers } from './ipc/adapter';

export type AgendaIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  appOrigin: string;
  /** Opens a System Settings link. */
  openExternal: (url: string) => Promise<void>;
  /** Told the core's answer to a change, for the menu bar line. */
  changed: (answer: unknown) => void;
};

export function registerAgendaIpc(deps: AgendaIpcDeps): void {
  const { ipcHandle } = deps;
  ipcHandle(AGENDA_IPC.alerts, 'agenda.alerts');
  // The menu bar line is drawn at once as it is turned on or off.
  ipcHandle(
    AGENDA_IPC.setAlerts,
    'agenda.setAlerts',
    alertChangeParam,
    (answer) => {
      deps.changed(answer);
      return answer;
    },
  );
  ipcHandle(AGENDA_IPC.calendars, 'agenda.calendars');
  ipcHandle(AGENDA_IPC.choose, 'agenda.choose', calendarChoiceParam);
  ipcHandle(AGENDA_IPC.allow, 'agenda.allow');
  // The page names a pane from a fixed list, never a link.
  const { handle } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  handle(AGENDA_IPC.openSettings, (pane: unknown) =>
    deps.openExternal(privacyPaneParam(pane)),
  );
}
