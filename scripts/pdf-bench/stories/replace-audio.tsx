// Replace Audio with a video and a shorter song chosen: the lengths line
// before the button says what happens between them. window.media answers
// each file's length as main would; the replace-audio-* stories show more.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import type { MediaRef } from '../../../src/shared/types';
import ReplaceAudio from '../../../src/tools/video/replace-audio/page';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
const replaceAudio = {
  id: 'replace-audio',
  name: 'Replace Audio',
  description: "Swap a video's soundtrack for another audio file.",
};

/** A file as a session keeps it, by its token. */
const saved = (token: string, name: string, type: string) => ({
  kind: 'saved-file',
  token,
  name,
  size: 48_000_000,
  type,
});

/** `videos` (name and seconds) with `song` chosen, Loop to Fill `loop`. */
export function ReplaceAudioStory({
  videos,
  song,
  loop = false,
}: {
  videos: [string, number][];
  song: [string, number];
  loop?: boolean;
}) {
  useState(() => {
    const lengths: Record<string, number> = Object.fromEntries([
      ...videos.map(([name, seconds]) => [name, seconds]),
      [song[0], song[1]],
    ]);
    // Listed, so the page counts it as ready (see the bench's build).
    ((globalThis as { benchTools?: unknown[] }).benchTools ??= []).push(
      replaceAudio,
    );
    Object.assign(window, {
      tools: {
        connected: () => Promise.resolve([replaceAudio.id]),
        list: () => Promise.resolve([]),
        onJob: () => () => {},
        onJobRemoved: () => () => {},
      },
      sessions: {
        save: (session: unknown) => Promise.resolve(session),
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
        preview: (token: string) =>
          Promise.resolve({ thumbnail: null, duration: lengths[token] }),
        onChanged: () => () => {},
      },
      media: {
        audioInfo: (ref: MediaRef) =>
          Promise.resolve({
            tracks: [],
            size: null,
            duration: ref.source === 'file' ? lengths[ref.token] : null,
            tags: { title: null, artist: null, album: null },
          }),
      },
      app: { setCanvasShown: () => {} },
    });
    seedTab('', `/${replaceAudio.id}`, {
      items: videos.map(([name]) => saved(name, name, 'video/mp4')),
      attachments: { audio: saved(song[0], song[0], 'audio/mpeg') },
      values: {
        audio: song[0],
        loopToFill: loop,
        volume: 'Same',
        keepOriginal: false,
      },
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${replaceAudio.id}`]}>
      <div className="flex h-full">
        <ReplaceAudio tool={replaceAudio as Tool} />
      </div>
    </MemoryRouter>
  );
}

export default function ReplaceAudioOne() {
  return (
    <ReplaceAudioStory
      videos={[['Beach Day.mp4', 185]]}
      song={['Summer Song.mp3', 130]}
    />
  );
}
