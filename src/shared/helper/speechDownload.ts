// SPDX-License-Identifier: GPL-3.0-or-later
// Whether a tool that transcribes on macOS's engine is held back by its
// Language: a language this Mac can't do, one still to be downloaded from
// Apple (which the person may then download), or one being
// downloaded now. Pure, so the page and its tests work it out the same.
// No Electron, Node or React imports.
import type { EngineOffer } from 'offlane-core/shared/engines';
import {
  type MacView,
  type Reason,
  languageLabel,
  speechLanguageReason,
} from 'offlane-core/shared/helper/reasons';

/** How a download of a speech language from Apple stands, on this page's
 *  side: under way, ended without it (and why), or done. */
export type SpeechDownload =
  | { state: 'downloading' }
  | { state: 'failed'; words: string }
  | { state: 'done'; at: number };

/** How long a download just done holds nothing back, in milliseconds:
 *  until this Mac, asked again, lists the language as there. */
const SETTLING_MS = 60_000;

/**
 * Why speech in `language` can't be transcribed yet on macOS's engine:
 * not a language this Mac has, or not downloaded from Apple yet (with
 * Download), or being downloaded now; null when it can, or when another
 * engine is chosen, or nothing is known yet (the run is checked again
 * anyway). A download that failed says so, with Download to try again; one
 * just done holds nothing back while this Mac is asked again.
 */
export function speechLanguageHold({
  engine,
  language,
  view,
  download,
  now = Date.now(),
}: {
  engine: Pick<EngineOffer, 'kind' | 'ready'> | null;
  language: string;
  view: MacView | null;
  download: SpeechDownload | undefined;
  now?: number;
}): Reason | null {
  if (!engine || engine.kind !== 'macos' || !engine.ready) return null;
  if (!language || view?.status !== 'known') return null;
  const reason = speechLanguageReason(language, {
    languages: [...(view.choices['speech-languages'] ?? [])],
    installed: [...view.speechInstalled],
  });
  if (!reason || reason.code !== 'language-missing') return reason;
  switch (download?.state) {
    case 'downloading':
      return {
        code: 'language-missing',
        words: `Downloading ${languageLabel(language)} speech from Apple… Nothing of yours is sent.`,
        action: null,
      };
    case 'failed':
      return { ...reason, words: download.words };
    case 'done':
      return now - download.at < SETTLING_MS ? null : reason;
    default:
      return reason;
  }
}
