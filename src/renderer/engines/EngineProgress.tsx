import { useState } from 'react';

import {
  type EngineDownload,
  downloadLine,
  downloadPercent,
} from 'offlane-core/shared/engineDownloads';
import type { EngineOffer } from 'offlane-core/shared/engines';
import { languageLabel } from 'offlane-core/shared/helper/reasons';
import { ProgressBar } from '../components/ProgressBar';
import { cancelEngineDownload } from './downloads';

/**
 * An engine's download, shown on a tool's page in place of its reason card
 * (or its button) while it comes in: what is coming, how far it is, and
 * Cancel. The download runs in main, so the page can be left and come back
 * to. Once it is done the page shows the button again, on that engine;
 * nothing runs by itself. If it fails, why, with Try Again and Not Now.
 */
export function EngineProgress({
  offer,
  language,
  download,
  fill = false,
  onTryAgain,
  onDismiss,
}: {
  offer: Pick<EngineOffer, 'id' | 'area' | 'name'>;
  /** The engine's language being downloaded, by its code, if that is
   *  what is coming. */
  language?: string;
  /** Null while main hasn't said it has started. */
  download: EngineDownload | null;
  fill?: boolean;
  onTryAgain: () => void;
  onDismiss: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const failed = download?.state === 'error' ? download : null;
  // "French for Tesseract", or the engine's name.
  const what =
    language === undefined
      ? offer.name
      : `${languageLabel(language)} for ${offer.name}`;
  const cancel = () => {
    if (pressed) return;
    setPressed(true);
    void cancelEngineDownload(offer.area, offer.id, language).finally(() =>
      setPressed(false),
    );
  };
  const button =
    'flex h-8 shrink-0 cursor-pointer items-center rounded-full px-4 text-[13px] font-semibold aria-disabled:cursor-default aria-disabled:opacity-40';
  return (
    <div
      role="status"
      data-engine-download={offer.id}
      className={`flex ${fill ? 'w-full' : 'w-96 max-w-full'} flex-col items-center gap-3 rounded-[14px] bg-group px-5 py-4 text-center`}
    >
      {failed ? (
        <>
          <p className="text-[13px] leading-5 text-ink">
            {what} couldn’t be downloaded. {failed.message}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onDismiss}
              className={`${button} bg-canvas text-ink hover:bg-field`}
            >
              Not Now
            </button>
            <button
              type="button"
              onClick={onTryAgain}
              className={`${button} bg-ink text-canvas hover:opacity-90`}
            >
              Try Again
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[13px] leading-5 font-medium text-ink">
            Downloading {what}…
          </p>
          <ProgressBar
            label={`Downloading ${what}`}
            value={download ? downloadPercent(download) : null}
          />
          <p className="text-[12px] text-ink-soft tabular-nums">
            {download ? downloadLine(download) : 'Starting…'}
          </p>
          <button
            type="button"
            aria-disabled={pressed || download?.state === 'checking'}
            onClick={() => {
              if (download?.state !== 'checking') cancel();
            }}
            className={`${button} bg-canvas text-ink hover:bg-field`}
          >
            Cancel
          </button>
        </>
      )}
    </div>
  );
}
