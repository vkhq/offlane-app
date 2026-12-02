// Summarize's Engine menu as the app ships until downloads are published:
// macOS's alone, and Manage Engines… under it.

import Summarize from '../../../src/tools/text/summarize/page';
import { EngineStory } from './engine-menu';
import { madeUpMac } from './mac-reason';

const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

export default function EngineMenuOnly() {
  return (
    <EngineStory
      tool={summarize}
      Page={Summarize}
      area="model"
      state={madeUpMac()}
      installed={[]}
      published={{}}
    />
  );
}
