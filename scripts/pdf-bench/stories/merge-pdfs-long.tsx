// Merge PDFs' Pages with 800 pages from two files, every page of the second
// put after each page of the first until it runs out, as the speed check
// works with it.

import { MergeStory } from './merge-pdfs';

/** The receipt-sized pages the long samples have, in points. */
const [width, height] = [226, 600];

const pages: [string, number, number, number, number, number][] = [];
for (let page = 0; page < 500; page++) {
  pages.push([`a${page}`, 0, page, 0, width, height]);
  if (page < 300) pages.push([`b${page}`, 1, page, 0, width, height]);
}

export default function Story() {
  return (
    <MergeStory
      tokens={['huge-500', 'huge-300']}
      values={{
        shown: 'pages',
        board: {
          v: 1,
          files: [500, 300],
          pages,
          cuts: [],
          selected: [],
          anchor: null,
          focus: null,
        },
      }}
    />
  );
}
