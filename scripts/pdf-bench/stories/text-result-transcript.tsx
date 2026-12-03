// A transcript's result card: each line with its time on the left, which
// plays the source from there, in several languages and directions. See
// text-result for a plain text.

import { TextResult } from '../../../src/renderer/toolkit/TextResult';
import { madeOnThisMac } from 'offlane-core/shared/textResult';
import { Column, none } from './text-result';

const lines = [
  'Good morning, and welcome to the harbour tour.',
  'We start at the old customs house, built in 1846.',
  'Le marché ouvre à sept heures, même le dimanche.',
  'مرحبا بكم في جولة الميناء',
  '港口的早晨非常安静。',
  'The boats you can see came in just before dawn.',
  'Most of the catch is sold by eight o’clock.',
  'From here we walk along the pier to the lighthouse.',
  'Mind the steps; they are slippery when it rains.',
  'The lighthouse was automated in 1987.',
  'Before that, a keeper lived here with his family.',
  'Questions are welcome at any point on the way.',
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

export default function Story() {
  return (
    <Column>
      <TextResult
        title="Harbour Tour.srt"
        details="SRT · 1.1 KB"
        text={{ kind: 'srt', text: srt }}
        made={madeOnThisMac('transcribe')}
        onSeek={none}
        onOpen={none}
        onReveal={none}
        onMenu={none}
      />
    </Column>
  );
}
