// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's page and the core's pages. Each channel is one of the core's pad
// methods (see the core's methods/pad.ts), answered for Pad's own page only,
// with an IpcResult; the page sends the method's params, which the method
// checks as untrusted. A picture's bytes come back as the answer itself,
// never as a file. The window's own messages (put it away, open a link)
// are the app's.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import { ipcAdapter, type MethodTable, screenHandlers } from '../ipc/adapter';
import { openableLink, PAD_IPC } from '../../shared/pad/window';

/** Each page channel, and the method it reaches. */
export const PAD_METHODS = {
  [PAD_IPC.list]: 'pad.list',
  [PAD_IPC.search]: 'pad.search',
  [PAD_IPC.get]: 'pad.get',
  [PAD_IPC.create]: 'pad.create',
  [PAD_IPC.update]: 'pad.update',
  [PAD_IPC.pin]: 'pad.pin',
  [PAD_IPC.remove]: 'pad.remove',
  [PAD_IPC.restore]: 'pad.restore',
  [PAD_IPC.pictureStart]: 'pad.pictureStart',
  [PAD_IPC.picturePart]: 'pad.picturePart',
  [PAD_IPC.pictureFinish]: 'pad.pictureFinish',
  [PAD_IPC.pictureCancel]: 'pad.pictureCancel',
  [PAD_IPC.picture]: 'pad.picture',
} as const;

/** The window's own messages, which reach no method. */
export const PAD_SCREEN = [PAD_IPC.hide, PAD_IPC.openLink] as const;

export function registerPadIpc(deps: {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: MethodTable;
  /** What every URL of Pad's page starts with. */
  padOrigin: string;
  hide: () => void;
  openExternal: (url: string) => Promise<void>;
}): void {
  const ipcHandle = ipcAdapter({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    appOrigin: deps.padOrigin,
  });
  for (const [channel, method] of Object.entries(PAD_METHODS)) {
    ipcHandle(channel, method, (params) => params);
  }

  const screen = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.padOrigin,
  });
  screen.handle(PAD_IPC.hide, () => deps.hide());
  screen.handle(PAD_IPC.openLink, (href: unknown) => {
    if (!openableLink(href)) throw new Error('That link can’t be opened.');
    return deps.openExternal(href);
  });
}
