import { useSyncExternalStore } from 'react';

import type { EngineOffer } from 'offlane-core/shared/engines';
import {
  type HelperNeed,
  type Reason,
  languageLabel,
} from 'offlane-core/shared/helper/reasons';
import {
  type SpeechDownload,
  speechLanguageHold,
} from '../../shared/helper/speechDownload';
import type { Options } from 'offlane-core/shared/tools';
import { liveStore } from '../liveStore';
import { chosenEngine, useAreaEngine, useEngineOffers } from './engines';
import { useMacReason, useMacView } from './ready';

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

/** Why speech in `values[language]` can't be transcribed on `engine` yet,
 *  with Download for a language still to come from Apple. */
function useLanguageHold(
  engine: Pick<EngineOffer, 'kind' | 'ready'> | null,
  values: Readonly<Record<string, unknown>>,
  language: string,
) {
  const view = useMacView();
  const all = useSyncExternalStore(downloads.subscribe, downloads.get);
  const code = String(values[language] ?? '');
  const reason = speechLanguageHold({
    engine,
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
  const offers = useEngineOffers(toolId);
  return useLanguageHold(
    chosenEngine(options, values, offers),
    values,
    language,
  );
}

/** Transcribe, as the Mac's reasons name it: what a tool that hears speech
 *  on macOS's engine, outside Transcribe, needs of this Mac. */
const TRANSCRIBE: { id: string; name: string; needs: HelperNeed[] } = {
  id: 'transcribe',
  name: 'Transcribe',
  needs: ['speech'],
};

/**
 * For a tool whose Engine option is for other work but which hears speech,
 * as Burn In Subtitles' Transcribe does, on macOS's engine: why this Mac
 * can't transcribe at all ("Transcribe needs macOS 26 or later…"), else
 * why its Language can't be yet, with Download. Nothing where a Whisper
 * model downloaded hears it instead. Only while `hearing`: a hook, so it
 * is called on every render all the same.
 */
export function useMacSpeechReason(
  values: Readonly<Record<string, unknown>>,
  hearing: boolean,
  language = 'language',
): { reason: Reason; onDownload?: () => void } | null {
  const mac = useMacReason(TRANSCRIBE);
  // macOS's comes first where it can hear; else a Whisper model downloaded
  // does, which needs nothing more.
  const first = useAreaEngine('speech');
  const downloaded = first?.kind === 'download' && first.ready;
  const hold = useLanguageHold(
    { kind: 'macos', ready: mac === null },
    values,
    language,
  );
  if (!hearing || downloaded) return null;
  return mac ? { reason: mac } : hold;
}
