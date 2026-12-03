// Burn In Subtitles with a video and a subtitle file chosen: its options,
// and the preview frame before the button. window.tools.makePreview answers
// with a frame drawn here, standing in for the one FFmpeg draws in the app
// (white letters with a dark edge, centred near the foot), after a moment,
// as main would.

import { useState } from 'react';

import { type MacApi, macView } from 'offlane-core/shared/helper/reasons';
import { SAMPLE_NOTE } from 'offlane-core/shared/media/subtitles';
import type { SavedFile } from 'offlane-core/shared/types';
import BurnIn from '../../../src/tools/video/burn-in-subtitles/page';
import { ToolStory } from './compress-tool';
import { madeUpMac } from './mac-reason';
import { useMediaEngines } from './media-engine-unreadable';

/** The tool, as its manifest says (a manifest brings its banner, which
 *  the bench doesn't serve). */
export const burnInTool = {
  id: 'burn-in-subtitles',
  name: 'Burn In Subtitles',
  description: 'Add permanent captions from a transcript or a file.',
};

/** A saved file as a tab holds one. */
const saved = (token: string, name: string, type: string): SavedFile => ({
  kind: 'saved-file',
  token,
  name,
  size: 0,
  type,
});

/** A frame of a made-up video with `lines` of a subtitle on it, as JPEG
 *  bytes. */
async function madeUpFrame(
  lines: readonly string[] = [
    'Nous arrivons à la gare dans cinq minutes,',
    'préparez vos bagages.',
  ],
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext('2d')!;
  const sky = context.createLinearGradient(0, 0, 0, 720);
  sky.addColorStop(0, '#5b8fc7');
  sky.addColorStop(0.6, '#d9b38c');
  sky.addColorStop(1, '#6b5a48');
  context.fillStyle = sky;
  context.fillRect(0, 0, 1280, 720);
  context.font = '40px "Noto Sans", sans-serif';
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.lineWidth = 6;
  context.strokeStyle = '#000';
  context.fillStyle = '#fff';
  for (const [i, line] of lines.entries()) {
    const y = 660 - 50 * (lines.length - 1 - i);
    context.strokeText(line, 640, y);
    context.fillText(line, 640, y);
  }
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((made) => resolve(made!), 'image/jpeg', 0.85),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** The run's values with the subtitles heard from the video, in
 *  `language`. */
export const transcribing = (language: string) => ({
  engine: 'macos',
  subtitles: 'Transcribe',
  language,
  textSize: 'Medium',
  style: 'Outline',
});

export function BurnInStory({
  chosen,
  heard,
}: {
  chosen: boolean;
  /** With Transcribe chosen, its values in place of a file's. */
  heard?: Record<string, unknown>;
}) {
  // Its Engine option: macOS's own, or FFmpeg.
  useMediaEngines(burnInTool, madeUpMac());
  useState(() => {
    // A Mac that can do everything, and the window's own calls a tool's
    // canvas makes, which do nothing here.
    const view = macView(madeUpMac(), []);
    const mac: MacApi = {
      view: () => Promise.resolve(view),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    Object.assign(window, { mac, app: { setCanvasShown: () => {} } });
    // Listed, so the page counts it as ready (see the bench's build).
    const listed = ((globalThis as { benchTools?: unknown[] }).benchTools ??=
      []);
    listed.push(burnInTool);
    // After ToolStory's own window.tools is in place, its preview too.
    queueMicrotask(() => {
      const tools = (window as unknown as { tools: Record<string, unknown> })
        .tools;
      Object.assign(tools, {
        makePreview: async () => {
          // Heard subtitles are previewed with a sample line, as the
          // handler draws it, and its note.
          const bytes = await madeUpFrame(
            heard
              ? ['The words heard in the video will look', 'like this.']
              : undefined,
          );
          await new Promise((resolve) => setTimeout(resolve, 300));
          return {
            bytes,
            size: bytes.byteLength,
            ...(heard && { note: SAMPLE_NOTE }),
          };
        },
        cancelPreview: () => Promise.resolve(),
        onPreviewProgress: () => () => {},
      });
    });
    return null;
  });
  return (
    <ToolStory
      tool={burnInTool}
      Page={BurnIn}
      tokens={[]}
      state={{
        items: [saved('holiday', 'Holiday.mp4', 'video/mp4')],
        ...(heard && { values: heard }),
        ...(chosen && {
          values: {
            subtitles: 'From File',
            subtitleFile: 'Holiday.fr.srt',
            textSize: 'Medium',
            style: 'Outline',
          },
          attachments: {
            subtitleFile: saved('words', 'Holiday.fr.srt', 'text/plain'),
          },
        }),
      }}
    />
  );
}

export default function BurnInSubtitles() {
  return <BurnInStory chosen />;
}
