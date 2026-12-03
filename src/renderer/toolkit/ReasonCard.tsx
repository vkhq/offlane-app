import { useState } from 'react';

import {
  ACTION_TITLES,
  isSettingsAction,
  type Reason,
} from 'offlane-core/shared/helper/reasons';

/**
 * Why a tool can't run on this Mac, shown in place of its button: the
 * reason in words and the one thing to do about it, if there is one
 * (open the pane of System Settings, ask the Mac again, download a
 * language). Settings are named to main by action, never by address.
 * While the Mac is being asked, only the words, which a screen reader
 * hears as they change. A tool with a second engine offers it too, as a
 * second button saying what it costs (see secondEngine).
 */
export function ReasonCard({
  reason,
  fill = false,
  onDownload,
  second,
}: {
  reason: Reason;
  /** As wide as the step it is in (under a drop zone), not only its words. */
  fill?: boolean;
  /** Downloads the language a reason names; with none, no button. */
  onDownload?: () => void;
  /** The other engine: "Download Whisper Small · 470 MB", and how a
   *  screen reader says it. */
  second?: { shown: string; spoken: string; onPress: () => void };
}) {
  const [pressed, setPressed] = useState(false);
  const { action } = reason;
  const act = () => {
    if (pressed) return;
    if (action === 'download-language') return onDownload?.();
    // Held until main has done it, so a second press doesn't open the
    // pane twice or ask the Mac again over its own ask.
    setPressed(true);
    const done =
      action === 'try-again'
        ? window.mac.recheck()
        : action && isSettingsAction(action)
          ? window.mac.openSettings(action)
          : Promise.resolve();
    done
      .catch((error: unknown) => console.warn(`${action} failed:`, error))
      .finally(() => setPressed(false));
  };
  const shown =
    action !== null && (action !== 'download-language' || !!onDownload);
  return (
    <div
      role="status"
      data-reason={reason.code}
      className={`flex ${fill ? 'w-full' : 'max-w-96'} flex-col items-center gap-3 rounded-[14px] bg-group px-5 py-4 text-center`}
    >
      <p className="text-[13px] leading-5 text-ink">{reason.words}</p>
      {(shown || second) && (
        <div className="flex flex-wrap justify-center gap-2">
          {shown && (
            // Said to be off while held, never made so, which would throw the
            // focus out of the page as it is pressed.
            <button
              type="button"
              aria-disabled={pressed}
              onClick={act}
              className="flex h-8 shrink-0 cursor-pointer items-center rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas hover:opacity-90 aria-disabled:cursor-default aria-disabled:opacity-40"
            >
              {action && ACTION_TITLES[action]}
            </button>
          )}
          {second && (
            <button
              type="button"
              aria-label={second.spoken}
              onClick={second.onPress}
              className={`flex h-8 shrink-0 cursor-pointer items-center rounded-full px-4 text-[13px] font-semibold ${shown ? 'bg-canvas text-ink hover:bg-field' : 'bg-ink text-canvas hover:opacity-90'}`}
            >
              {second.shown}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
