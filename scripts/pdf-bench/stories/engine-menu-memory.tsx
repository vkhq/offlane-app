// Summarize's Engine menu on a Mac with 4 GB of memory: macOS's engine
// chosen, and Qwen3.5 4B greyed, saying it needs 8 GB, never offered to
// download.

import Summarize from '../../../src/tools/text/summarize/page';
import { EngineStory } from './engine-menu';
import { madeUpMac } from './mac-reason';

const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

export default function EngineMenuMemory() {
  return (
    <EngineStory
      tool={summarize}
      Page={Summarize}
      area="model"
      state={madeUpMac()}
      installed={[]}
      memory={4 * 1024 ** 3}
    />
  );
}
