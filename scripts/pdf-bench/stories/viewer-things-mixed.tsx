// Things on pages of every size and turn: initials placed in the bottom
// right corner of the first page and repeated on every page, so each sits
// as far from the same corner whatever the page's size; a signature on a
// turned page; and a box too large for a small page, kept on it.

import type { Thing } from '../../../src/shared/pdf/place';
import { ThingsStory } from './viewer-things';

const things: Thing[] = [
  {
    id: 't1',
    kind: 'picture',
    picture: 'initials',
    name: 'Initials',
    page: 0,
    box: [10_000, 10_000, 36, 24],
  },
  {
    id: 't2',
    kind: 'picture',
    picture: 'signature',
    name: 'Signature',
    page: 3,
    box: [40, 40, 150, 50],
  },
  { id: 't3', kind: 'box', page: 1, box: [20, 20, 5_000, 80] },
];

export default function Story() {
  return (
    <ThingsStory
      tokens={['mixed-sizes', 'turned']}
      things={things}
      saved={{ zoom: 0.5, place: { page: 0, y: -1, x: 0.5 }, strip: true }}
      then={(placing) =>
        placing.run({
          do: 'repeat',
          id: 't1',
          pages: placing.sizes.map((_, i) => i),
        })
      }
    />
  );
}
