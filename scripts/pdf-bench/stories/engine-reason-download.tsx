// Summarize with Apple Intelligence turned off: the reason, its pane, and
// the second engine offered beside it with what it costs.

import { useState } from 'react';

import Summarize from '../../../src/tools/text/summarize/page';
import { fakeEngineWindow } from './download-sheet';
import { MacStory, madeUpMac } from './mac-reason';

const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

const off = madeUpMac((c) => {
  c.model.availability = 'not-enabled';
});

export default function EngineReasonDownload() {
  useState(() => {
    fakeEngineWindow({
      tool: summarize,
      area: 'model',
      state: off,
      installed: [],
    });
    return null;
  });
  return <MacStory tool={summarize} Page={Summarize} state={off} />;
}
