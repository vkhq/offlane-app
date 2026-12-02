// Record Audio paused part way through a take: the clock held, Resume and
// Stop. The microphone and MediaRecorder are stood in for (the bench has
// neither a microphone nor a person to allow it), and the clock is moved
// on three seconds so it shows a take under way; the recorder's own code
// does the rest.

import { useEffect, useState } from 'react';

import RecordAudio from '../../../src/tools/audio/record-audio/page';
import { ToolStory } from './compress-tool';
import {
  recordAudio,
  useListed,
  useRecordingCalls,
} from './record-audio-input';

/** The page's button that says `words`, if it shows one. */
const buttonSaying = (words: string) =>
  [...document.querySelectorAll('button')].find(
    (button) => button.textContent === words,
  );

/** MediaRecorder as far as the recorder uses it, recording nothing. */
class StandInRecorder {
  static isTypeSupported = (type: string) => type.startsWith('audio/webm');
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = 'recording';
  }
  pause() {
    this.state = 'paused';
  }
  resume() {
    this.state = 'recording';
  }
  requestData() {}
  stop() {
    this.state = 'inactive';
    this.onstop?.();
  }
}

const calls = {
  begin: () => Promise.resolve('00000000-0000-4000-8000-000000000000'),
  append: () => Promise.resolve(),
};

export default function RecordAudioPaused() {
  useListed();
  useState(() => {
    // A silent stream from Web Audio, as the microphone would give one.
    const silent = () =>
      Promise.resolve(new AudioContext().createMediaStreamDestination().stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: silent, getDisplayMedia: silent },
    });
    Object.assign(window, { MediaRecorder: StandInRecorder });
    return null;
  });
  useRecordingCalls(null, calls);
  // Record, three seconds on, then Pause.
  useEffect(() => {
    const now = performance.now.bind(performance);
    let ahead = 0;
    performance.now = () => now() + ahead;
    const timer = setInterval(() => {
      const pause = buttonSaying('Pause');
      if (!pause) {
        buttonSaying('Record')?.click();
        return;
      }
      // Pause reads the clock as it holds it.
      ahead = 3_400;
      clearInterval(timer);
      pause.click();
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return <ToolStory tool={recordAudio} Page={RecordAudio} tokens={[]} />;
}
