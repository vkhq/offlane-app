// A finished transcript's card as a run shows it, playing its source: the
// player above the text, and the line being heard marked as it goes. The
// source is a made-up tone of 84 seconds, so the bench plays something; see
// text-result-transcript for the card alone.

import { useState } from 'react';

import { RunTextResult } from '../../../src/renderer/toolkit/TextResult';
import type { PlaybackSource } from 'offlane-core/shared/types';
import type { ToolJob } from 'offlane-core/shared/tools';
import { Column, none } from './text-result';

const lines = [
  'Good morning, and welcome to the harbour tour.',
  'We start at the old customs house, built in 1846.',
  'Le marché ouvre à sept heures, même le dimanche.',
  'The boats you can see came in just before dawn.',
  'Most of the catch is sold by eight o’clock.',
  'From here we walk along the pier to the lighthouse.',
  'Mind the steps; they are slippery when it rains.',
  'The lighthouse was automated in 1987.',
  'Before that, a keeper lived here with his family.',
  'Questions are welcome at any point on the way.',
  'We finish at the café on the corner, where the tour began.',
  'Thank you for coming along this morning.',
];

const stamp = (at: number) => {
  const m = String(Math.floor(at / 60)).padStart(2, '0');
  const s = String(at % 60).padStart(2, '0');
  return `00:${m}:${s},000`;
};

const srt = lines
  .map(
    (line, index) =>
      `${index + 1}\n${stamp(index * 7)} --> ${stamp(index * 7 + 6)}\n${line}\n`,
  )
  .join('\n');

/** A quiet tone, `seconds` long, as an 8 kHz mono WAV. */
function tone(seconds: number): Blob {
  const rate = 8000;
  const count = rate * seconds;
  const data = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, 36 + count * 2, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i += 1) {
    const sample = Math.sin((2 * Math.PI * 220 * i) / rate) * 800;
    data.setInt16(44 + i * 2, sample, true);
  }
  return new Blob([data.buffer], { type: 'audio/wav' });
}

const job: ToolJob = {
  id: 'bench-transcript-1',
  toolId: 'transcribe',
  input: 'Harbour Tour.m4a',
  status: 'done',
  progress: 100,
  outputs: ['Harbour Tour.srt'],
  outputSize: new TextEncoder().encode(srt).byteLength,
  createdAt: Date.now(),
};

export default function Story() {
  useState(() => {
    const url = URL.createObjectURL(tone(84));
    const source: PlaybackSource = {
      url,
      prepared: 'direct',
      aspect: null,
      size: null,
      audioTracks: [],
      audioTrack: 0,
      subtitles: [],
    };
    Object.assign(window, {
      tools: {
        outputText: () => Promise.resolve({ kind: 'srt', text: srt }),
        playSource: () => Promise.resolve(source),
        cancelSource: () => Promise.resolve(),
        onPlaybackProgress: () => () => {},
        open: () => Promise.resolve(),
        reveal: () => Promise.resolve(),
      },
    });
  });
  return (
    <Column>
      <RunTextResult
        job={job}
        details="SRT · 1.1 KB"
        onMenu={none}
        next={null}
      />
    </Column>
  );
}
