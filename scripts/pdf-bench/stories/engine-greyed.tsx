// A media tool on macOS's engine, its Format menu open: MP3, which only
// FFmpeg makes, is greyed with the words why, never changed for another.
// A made-up page, as the media tools take their Engine option later.

import { useEffect, useState } from 'react';

import type { EngineView, EnginesApi } from '../../../src/shared/engines';
import { engineOffers } from '../../../src/shared/engines';
import { defineOptions, engine, select } from '../../../src/shared/tools';
import { dropFiles, standardTool } from '../../../src/tools/ui';
import { MacStory, madeUpMac } from './mac-reason';

const options = defineOptions({
  engine: engine('media'),
  format: {
    ...select('Format', ['M4A', 'WAV', 'MP3']),
    only: { MP3: ['download' as const] },
  },
});

const Page = standardTool({
  input: dropFiles(),
  options,
  action: 'Save Recording',
});

const tool = {
  id: 'engine-greyed',
  name: 'Record Audio',
  description: 'Record from the microphone.',
  needs: [],
};

export default function EngineGreyed() {
  useState(() => {
    const state = madeUpMac();
    const view: EngineView = {
      [tool.id]: engineOffers('media', tool.name, {
        mac: state,
        part: () => null,
        installed: () => null,
        toolkit: () => ({ installed: 52 * 1024 * 1024, offered: null }),
      }),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    Object.assign(window, { engines });
    return null;
  });
  useEffect(() => {
    const timer = setInterval(() => {
      const title = document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Format:"]',
      );
      if (!title) return;
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return <MacStory tool={tool} Page={Page} state={madeUpMac()} />;
}
