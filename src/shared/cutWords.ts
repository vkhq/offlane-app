// SPDX-License-Identifier: GPL-3.0-or-later
// Cut by Words' page, as the main window's page and the app's main speak of
// it: the words of the file it shows, a page of them at a time, and
// stopping a hearing the person asked for. The page names the file as
// editors do, never by its path; the words and their times are all it is
// given.
//
// No Electron, Node or React here: both sides load it.
import type { MediaRef } from 'offlane-core/shared/types';
import type { WordsPage } from 'offlane-core/dist/types/src/methods/cutWords.js';

export type { WordsPage };

export const CUT_WORDS_IPC = {
  words: 'cutWords:words',
  stop: 'cutWords:stop',
} as const;

/** The API the preload exposes as `window.cutWords`. */
export type CutWordsApi = {
  /**
   * One page of the words of the file `ref` names, from the word at
   * `from`: those kept beside it or heard already, else null, unless
   * `hear` says the person asked for it to be heard now. `ticket` (letters,
   * digits, - and _, at most 64) names the call for `stop`. Throws the
   * core's own words where it can't be heard, or the hearing was stopped.
   */
  words(
    ref: MediaRef,
    from: number,
    hear: boolean,
    ticket: string,
  ): Promise<WordsPage | null>;
  /** Stops the call for words that `ticket` names, if it is under way. */
  stop(ticket: string): Promise<void>;
};
