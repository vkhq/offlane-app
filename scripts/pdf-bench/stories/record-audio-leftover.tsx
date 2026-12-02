// Record Audio's page as it opens after the app stopped mid-recording: the
// recorder offers, once, the recording it didn't finish. window.tools'
// recording calls answer as main would; Keep gives the recording as a file.

import { useLayoutEffect, useState } from 'react';

import RecordAudio from '../../../src/tools/audio/record-audio/page';
import { ToolStory } from './compress-tool';

const recordAudio = {
  id: 'record-audio',
  name: 'Record Audio',
  description: 'Capture audio from your microphone or the system.',
};

export default function RecordAudioLeftover() {
  useState(() => {
    // Listed, so the page counts it as ready (see the bench's build).
    const listed = ((globalThis as { benchTools?: unknown[] }).benchTools ??=
      []);
    listed.push(recordAudio);
    // The window's own call a tool's canvas makes, which does nothing here.
    Object.assign(window, { app: { setCanvasShown: () => {} } });
    return null;
  });
  // Before the recorder's own effect asks for it.
  useLayoutEffect(() => {
    const tools = (window as unknown as { tools: Record<string, unknown> })
      .tools;
    const startedAt = new Date();
    startedAt.setHours(10, 42, 0, 0);
    tools.recording = {
      leftover: () =>
        Promise.resolve({
          id: '00000000-0000-4000-8000-000000000000',
          when: startedAt.getTime(),
        }),
      finish: () =>
        Promise.resolve({
          kind: 'saved-file',
          token: 'recording',
          name: 'Recording 2026-12-02 at 10.42.00.webm',
          size: 480_000,
          type: 'audio/webm',
        }),
      discard: () => Promise.resolve(),
      systemAudio: () => Promise.resolve(null),
    };
  }, []);
  return <ToolStory tool={recordAudio} Page={RecordAudio} tokens={[]} />;
}
