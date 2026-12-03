// Transcribe while it runs: the run's card with its bar and Cancel, and
// under it the words heard so far, the newest at the foot. See
// transcribe-language for a language still to download.

import { liveText } from 'offlane-core/shared/text/subtitles';
import type { ToolJob } from 'offlane-core/shared/tools';
import { TranscribeStory } from './transcribe-language';

const heard = [
  'Good morning, and welcome to the harbour tour.',
  'We start at the old customs house, built in 1846.',
  'Le marché ouvre à sept heures, même le dimanche.',
  'مرحبا بكم في جولة الميناء',
  '港口的早晨非常安静。',
  'The boats you can see came in just before dawn.',
  'Most of the catch is sold by eight o’clock.',
  'From here we walk along the pier to the lighthouse.',
  'Mind the steps; they are slippery when it rains.',
].map((text, i) => ({ start: i * 6, end: i * 6 + 5, text }));

const running: ToolJob = {
  id: 'bench-job-1',
  toolId: 'transcribe',
  input: 'Harbour Tour.m4a',
  status: 'running',
  progress: 46,
  outputs: [],
  createdAt: Date.now(),
  partial: liveText(heard),
};

export default function TranscribeLive() {
  return (
    <TranscribeStory
      values={{ engine: 'macos', language: 'en-US', format: 'SRT' }}
      tab={{
        jobs: [running.id],
        rounds: [{ ids: [running.id], settings: 'macOS · English (US) · SRT' }],
      }}
      jobs={[running]}
    />
  );
}
