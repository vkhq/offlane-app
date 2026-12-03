// The sheet for Qwen3.5 4B on a disk with 1.5 GB free: it says so, and Download is off.

import Page from '../../../src/tools/text/summarize/page';
import { SheetStory } from './download-sheet';

const tool = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

export default function Story() {
  return (
    <SheetStory
      tool={tool}
      Page={Page}
      area="model"
      id="qwen3.5-4b"
      free={1.5 * 1024 ** 3}
    />
  );
}
