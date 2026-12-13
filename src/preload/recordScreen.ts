// SPDX-License-Identifier: GPL-3.0-or-later
// Record Screen, exposed to the main window's page as `window.recordScreen`.
// The page says what to record and with what sound; the core records, and
// main tells the page only how the recording stands.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  RECORD_SCREEN_IPC,
  type RecordingView,
  type RecordScreenApi,
} from '../shared/recordScreen';

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  throw new Error(result.error.message);
}

export const recordScreen: RecordScreenApi = {
  state: () => call(RECORD_SCREEN_IPC.state),
  setSound: (change) => call(RECORD_SCREEN_IPC.setOptions, change),
  // Only the choices there are go on, whatever else the page passed.
  start: (target, { systemAudio, microphone, camera, shortcuts }) =>
    call(RECORD_SCREEN_IPC.start, target, {
      systemAudio,
      microphone,
      camera,
      shortcuts,
    }),
  cancel: () => call(RECORD_SCREEN_IPC.cancel),
  // A channel for each, so a page never names a method.
  act: (act) =>
    act === 'pause'
      ? call(RECORD_SCREEN_IPC.pause)
      : act === 'resume'
        ? call(RECORD_SCREEN_IPC.resume)
        : act === 'stop'
          ? call(RECORD_SCREEN_IPC.stop)
          : Promise.reject(new Error('Invalid request')),
  onChanged: (cb) => {
    const listener = (_event: unknown, view: RecordingView) => cb(view);
    ipcRenderer.on(RECORD_SCREEN_IPC.changed, listener);
    return () =>
      ipcRenderer.removeListener(RECORD_SCREEN_IPC.changed, listener);
  },
};
