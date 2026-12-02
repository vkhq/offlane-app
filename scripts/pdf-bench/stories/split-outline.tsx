// Split PDF cutting a PDF at its bookmarks, two levels down: each part is
// named after the bookmark it starts at.

import SplitPdf from '../../../src/tools/pdf/split-pdf/page';
import { ToolStory } from './compress-tool';
import { splitTool } from './split';

export default function SplitOutline() {
  return (
    <ToolStory
      tool={splitTool}
      Page={SplitPdf}
      tokens={['with-outline']}
      state={{ split: { by: 'outline', every: '2', level: 2, size: '5' } }}
    />
  );
}
