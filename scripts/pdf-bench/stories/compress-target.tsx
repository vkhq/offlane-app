// Compress PDF aiming under a size, with a document of text, which hardly
// gets smaller: the bar says why.

import CompressPdf from '../../../src/tools/pdf/compress-pdf/page';
import { ToolStory, compressTool } from './compress-tool';

export default function CompressTarget() {
  return (
    <ToolStory
      tool={compressTool}
      Page={CompressPdf}
      tokens={['text-12']}
      state={{ aiming: true, target: '200 KB' }}
    />
  );
}
