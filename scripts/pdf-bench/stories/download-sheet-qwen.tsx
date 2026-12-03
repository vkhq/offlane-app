// The sheet for Qwen3.5 4B, over Summarize: the largest download, with the memory it needs.

import Page from '../../../src/tools/text/summarize/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

export default function Story() {
  return <SheetStory tool={tool} Page={Page} area="model" id="qwen3.5-4b" />;
}
