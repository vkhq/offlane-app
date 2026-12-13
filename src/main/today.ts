// SPDX-License-Identifier: GPL-3.0-or-later
// The Today page of the main window. The core reads Calendar and Reminders
// and does each thing (`today.*`, `agenda.join`, `agenda.record`); each
// channel here is one of its methods, asked as the page, with what the page
// sent checked first.
//
// Join and Record This Meeting are effects the core answers with, carried
// out here: a call link only once it is checked again against the table of
// known services, and the meeting recorder, which waits for the person.
// Anything else in the answer is left undone. macOS is asked for Reminders
// only by Allow Reminders: reading the day never asks.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import {
  eventIdParam,
  focusParams,
  idParam,
  joinLinks,
  opensRecorder,
  tickParams,
  TODAY_IPC,
} from '../shared/today';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

export type TodayIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** Opens a checked call link in the browser, or the app it belongs to. */
  openUrl: (url: string) => Promise<void>;
  /** Opens the meeting recorder's window, which doesn't start recording. */
  openRecorder: () => void;
};

export function registerTodayIpc(deps: TodayIpcDeps): void {
  const { ipcHandle, registry } = deps;
  ipcHandle(TODAY_IPC.day, 'today.day');
  ipcHandle(TODAY_IPC.tick, 'today.tick', tickParams);
  ipcHandle(TODAY_IPC.move, 'today.moveToTomorrow', idParam);
  ipcHandle(TODAY_IPC.focus, 'today.focus', focusParams);
  ipcHandle(TODAY_IPC.allowReminders, 'today.allowReminders');
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  handleFrom(TODAY_IPC.join, async (page, id: unknown) => {
    const answer = await callForPage(
      registry,
      page,
      'agenda.join',
      eventIdParam(id),
    );
    const links = joinLinks(answer);
    if (links.length === 0) throw new Error('That call can’t be joined');
    for (const url of links) await deps.openUrl(url);
  });
  handleFrom(TODAY_IPC.record, async (page) => {
    const answer = await callForPage(registry, page, 'agenda.record', {});
    if (opensRecorder(answer)) deps.openRecorder();
  });
}
