// Split PDF before any cut is made: the main button says how to make one.

import SplitPdf from '../../../src/tools/pdf/split-pdf/page';
import { ToolStory } from './compress-tool';
import { splitTool } from './split';

export default function SplitMine() {
  return <ToolStory tool={splitTool} Page={SplitPdf} tokens={['text-12']} />;
}
