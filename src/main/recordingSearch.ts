// SPDX-License-Identifier: GPL-3.0-or-later
// Search Recordings, for the main window's page: its switches and the
// recordings left out, in Settings › Launcher, and a recording left out or
// put back from the Recordings page. The core keeps the words and searches
// them; each channel here is one of its methods, asked as the page, with
// what the page sent checked first and again by the core.
import {
  leaveOutParam,
  putBackParam,
  RECORDING_SEARCH_IPC,
  saidChangeParam,
} from '../shared/recordingSearch';
import type { ipcAdapter } from './ipc/adapter';

export function registerRecordingSearchIpc(
  ipcHandle: ReturnType<typeof ipcAdapter>,
): void {
  ipcHandle(RECORDING_SEARCH_IPC.state, 'recordingSearch.state');
  // Off, the core deletes every word it kept.
  ipcHandle(RECORDING_SEARCH_IPC.set, 'recordingSearch.set', saidChangeParam);
  ipcHandle(
    RECORDING_SEARCH_IPC.leaveOut,
    'recordingSearch.leaveOut',
    leaveOutParam,
  );
  ipcHandle(RECORDING_SEARCH_IPC.leftOut, 'recordingSearch.leftOut');
  ipcHandle(
    RECORDING_SEARCH_IPC.putBack,
    'recordingSearch.putBack',
    putBackParam,
  );
}
