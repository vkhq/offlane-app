import { useEffect, useRef, useState } from 'react';

import {
  PlayButton,
  PlayClock,
  Switch,
  type ToolEditorProps,
  useEditorPlayback,
  useEditorVideo,
  VideoWaiting,
} from '../../ui';
import { FOLLOW_WORDS } from 'offlane-core/shared/capture/follow';
import { clock, formatList, parseList } from 'offlane-core/shared/tools';
import type { NotedOfRecording } from 'offlane-core/shared/types';
import { notedWords, turned } from '../../../shared/capture/noted';

/**
 * Make Easier to Follow's editor: the recording as it is, and under it what
 * was noted as it was made and the zooms its clicks make, each with its
 * time, which plays from there, and a switch. The zooms turned off are kept
 * in `zoomsOff`, by number. A video not recorded in Offlane has nothing
 * noted, and says so.
 */
export function FollowEditor({
  media,
  values,
  onChange,
  locked,
}: ToolEditorProps) {
  const { source, failed, mediaKey } = useEditorVideo(media);
  const { time, duration, playing, toggle, videoProps } =
    useEditorPlayback(mediaKey);
  const [noted, setNoted] = useState<NotedOfRecording | null>(null);
  const [problem, setProblem] = useState('');
  const off = parseList(String(values.zoomsOff ?? '')) ?? [];

  useEffect(() => {
    setNoted(null);
    setProblem('');
    if (!media) return;
    let live = true;
    window.media
      .noted(media)
      .then((answer) => {
        if (!live) return;
        setNoted(answer);
        if (!answer) setProblem(FOLLOW_WORDS.notNoted);
      })
      .catch((error: unknown) => {
        if (live) {
          setProblem(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      live = false;
    };
    // Once per file: a new object for the same file is the same file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey]);

  // Another recording's zooms are its own. Not as the page opens, which
  // may be History putting back what was turned off.
  const last = useRef(mediaKey);
  useEffect(() => {
    const before = last.current;
    last.current = mediaKey;
    if (locked || !before || before === mediaKey) return;
    onChange({ zoomsOff: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey]);

  const goTo = (seconds: number) => {
    const element = videoProps.ref.current;
    if (element) element.currentTime = seconds;
  };
  const zooms = values.zoom ? (noted?.zooms ?? []) : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative grid aspect-video place-items-center overflow-hidden rounded-2xl bg-black">
        {source && (
          <video
            {...videoProps}
            src={source.url}
            aria-label="The recording"
            className="size-full object-contain"
          />
        )}
        {!source && <VideoWaiting failed={failed} />}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl bg-canvas px-4 py-1.5 text-[12px] tabular-nums shadow-card">
        <PlayClock time={time} duration={duration} />
        <PlayButton
          playing={playing}
          disabled={!source || !duration}
          onClick={toggle}
        />
        <span className="justify-self-end text-right text-ink-soft">
          {noted && notedWords(noted)}
        </span>
      </div>
      {problem && (
        <p role="status" className="px-2 text-center text-[12px] text-ink-soft">
          {problem}
        </p>
      )}
      {zooms.length > 0 && (
        <ul
          aria-label="Zooms"
          className="max-h-56 overflow-y-auto rounded-2xl bg-canvas px-4 py-1 text-[13px] shadow-card"
        >
          {zooms.map(({ number, from, to }) => (
            <li
              key={number}
              className="flex items-center gap-3 border-line py-2 not-first:border-t"
            >
              <button
                type="button"
                aria-label={`Show zoom ${number}, at ${clock(from)}`}
                onClick={() => goTo(from)}
                className="flex min-w-0 flex-1 items-baseline gap-2 rounded-md text-left hover:opacity-70"
              >
                <span className="font-medium text-ink">Zoom {number}</span>
                <span className="text-ink-soft tabular-nums">
                  {clock(from)} to {clock(to)}
                </span>
              </button>
              <Switch
                label={`Zoom ${number}`}
                checked={!off.includes(number)}
                disabled={locked}
                onChange={(on) =>
                  onChange({ zoomsOff: formatList(turned(off, number, on)) })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
