// Extract Pages on its Desk: Lease.pdf's twelve pages, none marked yet.
// extract-pages-marked marks some in an order of their own, with a copy
// without them; extract-pages-separate saves each page of a labelled PDF
// on its own.

import ExtractPages from '../../../src/tools/pdf/extract-pages/page';
import { ToolStory } from './compress-tool';

export const extractTool = {
  id: 'extract-pages',
  name: 'Extract Pages',
  description: 'Save selected pages of a PDF as a new file.',
};

export default function ExtractPagesStory() {
  return (
    <ToolStory tool={extractTool} Page={ExtractPages} tokens={['text-12']} />
  );
}
