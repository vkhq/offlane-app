// Split PDF cutting Scan.pdf under a size smaller than any of its pages:
// each page is a part of its own, and the panel says they will be over.

import SplitPdf from '../../../src/tools/pdf/split-pdf/page';
import { ToolStory } from './compress-tool';
import { splitTool } from './split';

export default function SplitSize() {
  return (
    <ToolStory
      tool={splitTool}
      Page={SplitPdf}
      tokens={['scan-3']}
      state={{ split: { by: 'size', every: '2', level: 1, size: '0.1' } }}
    />
  );
}
