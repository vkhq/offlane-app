// Summarize with Apple Intelligence turned off and Qwen3.5 4B offered but
// not downloaded: macOS's engine stays chosen, its reason in place of the
// button, and the menu shows the download beside it.

import Summarize from '../../../src/tools/text/summarize/page';
import { EngineStory } from './engine-menu';
import { madeUpMac } from './mac-reason';

const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

export default function EngineMenuReason() {
  return (
    <EngineStory
      tool={summarize}
      Page={Summarize}
      area="model"
      state={madeUpMac((c) => {
        c.model.availability = 'not-enabled';
      })}
      installed={[]}
    />
  );
}
