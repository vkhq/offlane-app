// SPDX-License-Identifier: GPL-3.0-or-later
// What Cut by Words' page asks of a file, exposed to the main window's page
// as `window.cutWords`: its words and their times, never the file's path.
import { ipcRenderer } from 'electron';

import type { IpcResult } from 'offlane-core/shared/ipc';
import {
  CUT_WORDS_IPC,
  type CutWordsApi,
  type WordsPage,
} from '../shared/cutWords';

export const cutWords: CutWordsApi = {
  words: async (ref, from, hear, ticket) => {
    const result = (await ipcRenderer.invoke(
      CUT_WORDS_IPC.words,
      ref,
      from,
      hear,
      ticket,
    )) as IpcResult<WordsPage | null>;
    if (result.ok) return result.value;
    throw new Error(result.error.message);
  },
  stop: async (ticket) => {
    await ipcRenderer.invoke(CUT_WORDS_IPC.stop, ticket);
  },
};
