// Split PDF's page on Lease.pdf's twelve pages, cut every three pages: four
// parts, each framed in its tint with its name over it, and listed with
// their sizes in the panel. split-mine opens with no cuts yet; split-outline
// cuts Bookmarks.pdf at its bookmarks, two levels down; split-size cuts
// Scan.pdf under a size smaller than one page.

import SplitPdf from '../../../src/tools/pdf/split-pdf/page';
import { ToolStory } from './compress-tool';

export const splitTool = {
  id: 'split-pdf',
  name: 'Split PDF',
  description: 'Break a PDF into separate files by page.',
};

export default function SplitEvery() {
  return (
    <ToolStory
      tool={splitTool}
      Page={SplitPdf}
      tokens={['text-12']}
      state={{ split: { by: 'every', every: '3', level: 1, size: '5' } }}
    />
  );
}
