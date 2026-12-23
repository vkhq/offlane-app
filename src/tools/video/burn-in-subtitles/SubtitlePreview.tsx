import { useMemo } from 'react';

import { Captions, LoaderCircle, previewError, useToolPreview } from '../../ui';
import type { ToolPreviewProps } from '../../ui';

/** Bytes as base64, a part at a time, so a large picture never overflows
 *  the call that turns them into characters. */
function base64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/**
 * Burn In Subtitles' preview step: one frame of the first video, from a
 * little into its first subtitle, with the subtitles drawn on it by the
 * tool's own filter, so the size, the style and the wrapping are seen
 * before the whole video is encoded. Made again once the options rest
 * after a change; the last one stays on show, dimmed, until the next is
 * ready. Until a subtitle file is chosen, it says to choose one. When the
 * subtitles are to be heard from the video, a sample line stands in for
 * them, as nothing is transcribed before the run.
 */
export function SubtitlePreview({
  toolId,
  media,
  values,
  attachments,
}: ToolPreviewProps) {
  const heard = values.subtitles === 'Transcribe';
  const chosen =
    heard || (values.subtitles === 'From File' && !!attachments.subtitleFile);
  const { preview, busy, percent, ...made } = useToolPreview(
    toolId,
    chosen ? media : null,
    values,
    chosen && !heard ? { subtitleFile: attachments.subtitleFile } : {},
  );
  const error = previewError(made.error, 'video');
  // Drawn as a data: address, which the page's policy allows for pictures.
  const picture = useMemo(
    () => (preview ? `data:image/jpeg;base64,${base64(preview.bytes)}` : null),
    [preview],
  );
  const making =
    percent === null
      ? 'Making the preview…'
      : `Making the preview… ${Math.round(percent)}%`;
  const failed = error && !busy;
  const shown = chosen && picture;

  return (
    <div className="flex flex-col gap-2">
      <div
        className={`relative grid place-items-center overflow-hidden rounded-2xl bg-black ${
          shown ? '' : 'aspect-video'
        }`}
      >
        {shown && (
          <img
            src={picture}
            alt="A frame of the video with its subtitles"
            className={`max-h-112 w-full object-contain transition-opacity duration-200 ${
              busy || failed ? 'opacity-50' : ''
            }`}
          />
        )}
        {/* Nothing to show yet: what is needed, what is happening, or why
            it couldn't be made. */}
        {!shown && (
          <span className="absolute inset-0 grid place-items-center px-6 text-center text-[13px] text-white/70">
            {!chosen ? (
              <span className="flex flex-col items-center gap-2">
                <Captions size={20} />
                Choose a subtitle file to see how its lines will look.
              </span>
            ) : failed ? (
              error
            ) : (
              <span className="flex items-center gap-2">
                <LoaderCircle size={14} className="motion-safe:animate-spin" />
                {making}
              </span>
            )}
          </span>
        )}
        {/* A newer one on its way, over the last. */}
        {shown && busy && (
          <span className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium text-white backdrop-blur-sm">
            <LoaderCircle size={12} className="motion-safe:animate-spin" />
            Updating…
          </span>
        )}
      </div>
      {shown && (failed || preview?.note) && (
        <p role="status" className="px-1 text-[12px] text-ink-soft">
          {failed ? error : preview?.note}
        </p>
      )}
    </div>
  );
}
