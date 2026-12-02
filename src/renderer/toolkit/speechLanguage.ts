import { useSyncExternalStore } from 'react';

import { languageLabel } from '../../shared/helper/reasons';
import {
  type SpeechDownload,
  speechLanguageHold,
} from '../../shared/helper/speechDownload';
import type { Options } from '../../shared/tools';
import { liveStore } from '../liveStore';
import { chosenEngine, useEngineOffers } from './engines';
import { useMacView } from './ready';

/** Each speech language's download from this window, by code: kept while
 *  the page is left and come back to. */
const downloads = liveStore<Readonly<Record<string, SpeechDownload>>>(
  {},
  () => {},
);

/** Has main download `language` from Apple, once at a time. */
function download(language: string) {
  if (downloads.get()[language]?.state === 'downloading') return;
  const set = (state: SpeechDownload) =>
    downloads.set({ ...downloads.get(), [language]: state });
  set({ state: 'downloading' });
  window.mac
    .installSpeechLanguage(language)
    .then(() => set({ state: 'done', at: Date.now() }))
    .catch((error: unknown) =>
      set({
        state: 'failed',
        words:
          error instanceof Error && /[.!?]$/.test(error.message)
            ? error.message
            : `${languageLabel(language)} speech couldn’t be downloaded from Apple. Try again.`,
      }),
    );
}

/**
 * Why a tool that transcribes can't run on its Language yet (see
 * speechLanguageHold), with Download for a language still to come from
 * Apple: for a tool's `useReason`. `language` is the key of its option.
 */
export function useSpeechLanguageReason(
  toolId: string,
  options: Options,
  values: Readonly<Record<string, unknown>>,
  language = 'language',
) {
  const view = useMacView();
  const offers = useEngineOffers(toolId);
  const all = useSyncExternalStore(downloads.subscribe, downloads.get);
  const code = String(values[language] ?? '');
  const reason = speechLanguageHold({
    engine: chosenEngine(options, values, offers),
    language: code,
    view,
    download: all[code],
  });
  if (!reason) return null;
  return {
    reason,
    ...(reason.action === 'download-language' && {
      onDownload: () => download(code),
    }),
  };
}
