// Compress PDF with several files: no comparison, a list with each file's
// size now and likely after, and the presets' sizes added up.

import CompressPdf from '../../../src/tools/pdf/compress-pdf/page';
import { ToolStory, compressTool } from './compress-tool';

export default function CompressSeveral() {
  return (
    <ToolStory
      tool={compressTool}
      Page={CompressPdf}
      tokens={['scan-3', 'text-12', 'pictures']}
    />
  );
}
