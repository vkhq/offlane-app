// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Save as Project, for the main window's page: the
// browsers whose tabs Save as Project may read, which the core keeps. Each
// channel is one of its methods, asked as the page. A page can only stop
// one being read: a browser is allowed only from Save as Project itself,
// where the person sees what it reads.
import { PROJECTS_IPC, stopReadingParams } from '../shared/projects';
import type { ipcAdapter } from './ipc/adapter';

export function registerProjectsIpc(
  ipcHandle: ReturnType<typeof ipcAdapter>,
): void {
  ipcHandle(PROJECTS_IPC.browsers, 'projects.browsers');
  ipcHandle(
    PROJECTS_IPC.stopReading,
    'projects.allowBrowser',
    stopReadingParams,
  );
}
