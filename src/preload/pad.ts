// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's preload, kept apart from the other pages' so Pad's page gets only
// the functions it needs, as `window.pad`. As there, it never gets
// ipcRenderer itself, which could call any channel.
import { contextBridge, ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import type { PadApi } from '../shared/pad/api';
import { PAD_IPC, type PadOpen } from '../shared/pad/window';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

// What main asked the window to show, kept until the page listens: it is
// told as the page loads, which may be before React has drawn.
const asked: PadOpen[] = [];
let listener: ((open: PadOpen) => void) | null = null;
ipcRenderer.on(PAD_IPC.open, (_event, open: PadOpen) => {
  if (listener) listener(open);
  else asked.push(open);
});

const pad: PadApi = {
  list: (params) => call(PAD_IPC.list, params),
  search: (params) => call(PAD_IPC.search, params),
  get: (id) => call(PAD_IPC.get, { id }),
  create: (text) => call(PAD_IPC.create, { text }),
  update: (id, text, updated) => call(PAD_IPC.update, { id, text, updated }),
  pin: (id, pinned) => call(PAD_IPC.pin, { id, pinned }),
  remove: (id) => call(PAD_IPC.remove, { id }),
  restore: (id) => call(PAD_IPC.restore, { id }),
  pictureStart: (page, type, size) =>
    call(PAD_IPC.pictureStart, { page, type, size }),
  picturePart: (upload, data) => call(PAD_IPC.picturePart, { upload, data }),
  pictureFinish: (upload) => call(PAD_IPC.pictureFinish, { upload }),
  pictureCancel: (upload) => call(PAD_IPC.pictureCancel, { upload }),
  picture: (id) => call(PAD_IPC.picture, { id }),
  hide: () => call(PAD_IPC.hide),
  openLink: (href) => call(PAD_IPC.openLink, href),
  onOpen: (cb) => {
    listener = cb;
    for (const open of asked.splice(0)) cb(open);
    return () => {
      if (listener === cb) listener = null;
    };
  },
};

contextBridge.exposeInMainWorld('pad', pad);
