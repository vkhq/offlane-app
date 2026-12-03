// Transcribe on a Mac whose macOS is too old for it, while Whisper Small
// downloads: its progress, with Cancel, in the reason card's place.

import Transcribe from '../../../src/tools/text/transcribe/page';
import { useState } from 'react';

import { fakeEngineWindow } from './download-sheet';
import { transcribeTool } from './engine-menu';
import { MacStory, madeUpMac } from './mac-reason';

const oldMac = madeUpMac((c) => {
  c.macos = '15.5';
  c.speech.available = false;
});

export default function EngineDownloading() {
  useState(() => {
    fakeEngineWindow({
      tool: transcribeTool,
      area: 'speech',
      state: oldMac,
      installed: [],
      going: {
        'whisper-small': {
          state: 'downloading',
          received: 212 * 1024 * 1024,
          total: 470 * 1024 * 1024,
        },
      },
    });
    return null;
  });
  return <MacStory tool={transcribeTool} Page={Transcribe} state={oldMac} />;
}
