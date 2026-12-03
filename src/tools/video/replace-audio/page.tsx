import { useEffect, useState } from 'react';

import { previewLine } from 'offlane-core/shared/media/replaceAudio';
import type { MediaRef } from 'offlane-core/shared/types';
import {
  type ToolPreviewProps,
  dropVideos,
  savedFileOf,
  standardTool,
} from '../../ui';
import { options } from 'offlane-core/tools/video/replace-audio/options';

/** The most videos given a line of their own; the rest are counted. */
const shownVideos = 5;

/** A file's length in seconds, as main reads it; null if it can't. */
const lengthOf = (ref: MediaRef) =>
  window.media.audioInfo(ref).then(
    (info) => info.duration,
    () => null,
  );

/**
 * The line before the button: each video's length beside the new audio's,
 * and what happens between them (silence after, repeats, or cut), so the
 * person sees it before anything is made.
 */
function LengthsPreview({ files, attachments, values }: ToolPreviewProps) {
  const audio = attachments.audio;
  const [lengths, setLengths] = useState<{
    videos: (number | null)[];
    audio: number | null;
  } | null>(null);
  // Read again only when the files are others: a new list of the same
  // files comes with every change of an option.
  const filesKey = JSON.stringify(files);
  useEffect(() => {
    let live = true;
    const audioLength = audio
      ? savedFileOf(audio).then(
          ({ token }) => lengthOf({ source: 'file', token }),
          () => null,
        )
      : Promise.resolve(null);
    Promise.all([
      Promise.all(files.slice(0, shownVideos).map(lengthOf)),
      audioLength,
    ])
      .then(([videos, sound]) => {
        if (live) setLengths({ videos, audio: sound });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filesKey, audio]);

  const loop = values.loopToFill === true;
  const lines = lengths
    ? lengths.videos.map((video) => previewLine(video, lengths.audio, loop))
    : [];
  const more = files.length - shownVideos;

  return (
    <div
      role="status"
      className="flex flex-col gap-1 rounded-2xl bg-canvas px-4 py-2.5 text-[13px] text-ink-soft tabular-nums shadow-card"
    >
      {lengths === null ? (
        <p>Reading the lengths…</p>
      ) : (
        lines.map((line, index) => (
          <p key={index}>{line || 'Its length can’t be read.'}</p>
        ))
      )}
      {lengths !== null && more > 0 && (
        <p className="text-ink-soft">
          and {more} more {more === 1 ? 'video' : 'videos'}
        </p>
      )}
    </div>
  );
}

export default standardTool({
  input: dropVideos(),
  options,
  action: 'Replace Audio',
  preview: { label: 'Lengths', view: LengthsPreview },
  blocked: (values) => (values.audio ? null : 'Choose the audio to put in.'),
});
