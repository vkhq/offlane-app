// Merge PDFs' Pages: every page of three files on one Board, tinted by
// file and named in the panel, some moved across files and one turned, as
// History would open it again.

import { MergeStory } from './merge-pdfs';

/** Pages of the three files, by place, as a kept Board names them: key,
 *  file, page, turn, width and height. */
const pages = [
  ['a0', 0, 0, 0, 595, 842],
  ['b0', 1, 0, 0, 595, 842],
  ['a1', 0, 1, 0, 595, 842],
  ['c0', 2, 0, 0, 595, 842],
  ['b1', 1, 1, 90, 595, 842],
  ['a2', 0, 2, 0, 595, 842],
  ['b2', 1, 2, 0, 595, 842],
  ['c1', 2, 1, 0, 595, 842],
  ['a3', 0, 3, 0, 595, 842],
  ['b3', 1, 3, 0, 595, 842],
  ['c2', 2, 2, 0, 595, 842],
  ['b11', 1, 11, 0, 595, 842],
];

export default function Story() {
  return (
    <MergeStory
      tokens={['with-outline', 'text-12', 'with-links']}
      values={{
        shown: 'pages',
        board: {
          v: 1,
          files: [4, 12, 3],
          pages,
          cuts: [],
          selected: ['b1', 'c1'],
          anchor: 'c1',
          focus: 'c1',
        },
      }}
    />
  );
}
