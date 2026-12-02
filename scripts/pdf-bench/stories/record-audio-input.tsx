// Record Audio's page before a take, its Input menu open, on a Mac whose
// own sound can be recorded: Microphone, System Audio and Both are all
// offered. window.tools' recording calls answer as main would; the
// record-audio-input-old story shows a Mac too old for the Mac's sound.

import { useEffect, useLayoutEffect, useState } from 'react';

import RecordAudio from '../../../src/tools/audio/record-audio/page';
import { ToolStory } from './compress-tool';

export const recordAudio = {
  id: 'record-audio',
  name: 'Record Audio',
  description: 'Capture audio from your microphone or the system.',
};

/** Lists Record Audio, so the page counts it as ready, and stands in for
 *  the window's own call a tool's canvas makes. */
export function useListed() {
  useState(() => {
    const listed = ((globalThis as { benchTools?: unknown[] }).benchTools ??=
      []);
    listed.push(recordAudio);
    Object.assign(window, { app: { setCanvasShown: () => {} } });
    return null;
  });
}

/** window.tools.recording as main would answer, saying `reason` for the
 *  Mac's own sound, with `more` of its calls. */
export function useRecordingCalls(
  reason: string | null,
  more: Record<string, unknown> = {},
) {
  // Before the recorder's own effects ask.
  useLayoutEffect(() => {
    const tools = (window as unknown as { tools: Record<string, unknown> })
      .tools;
    tools.recording = {
      leftover: () => Promise.resolve(null),
      systemAudio: () => Promise.resolve(reason),
      discard: () => Promise.resolve(),
      ...more,
    };
  }, [reason, more]);
}

/** Clicks the first button `selector` finds, once the page shows it. */
export function useClick(selector: string) {
  useEffect(() => {
    const timer = setInterval(() => {
      const button = document.querySelector<HTMLButtonElement>(selector);
      if (!button) return;
      clearInterval(timer);
      button.click();
    }, 50);
    return () => clearInterval(timer);
  }, [selector]);
}

/** The page with its Input menu open, the Mac's sound saying `reason`. */
export function InputStory({ reason }: { reason: string | null }) {
  useListed();
  useRecordingCalls(reason);
  useClick('button[aria-label^="Input:"]');
  return <ToolStory tool={recordAudio} Page={RecordAudio} tokens={[]} />;
}

export default function RecordAudioInput() {
  return <InputStory reason={null} />;
}
