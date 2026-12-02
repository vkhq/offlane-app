// Transcribe on macOS's engine with French chosen, which this Mac lists but
// hasn't downloaded from Apple: the card in place of the button says so,
// with Download. Pressed, it says it is downloading, then the button comes
// back once the Mac says French is there. transcribe-live shows a run.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import {
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import {
  type MacApi,
  type MacState,
  macView,
} from '../../../src/shared/helper/reasons';
import type { ToolJob } from '../../../src/shared/tools';
import Transcribe from '../../../src/tools/text/transcribe/page';
import { transcribeTool } from './engine-menu';
import { madeUpMac } from './mac-reason';

/** A sound as a session keeps it, by its token. */
export const harbourTour = {
  kind: 'saved-file',
  token: 'harbour',
  name: 'Harbour Tour.m4a',
  size: 6_400_000,
  type: 'audio/mp4',
};

/** window.mac, window.engines, window.tools and window.sessions as main
 *  would answer them for a Mac in `state`, with `jobs` already run. */
export function standIn(state: MacState, jobs: ToolJob[] = []) {
  let now = state;
  const listeners = new Set<(view: ReturnType<typeof macView>) => void>();
  const tools = [
    {
      id: transcribeTool.id,
      name: transcribeTool.name,
      needs: ['speech' as const],
    },
  ];
  const mac: MacApi = {
    view: () => Promise.resolve(macView(now, tools)),
    recheck: () => Promise.resolve(),
    openSettings: () => Promise.resolve(),
    // A moment to download, then the Mac lists it as there.
    installSpeechLanguage: (language) =>
      new Promise((resolve) =>
        setTimeout(() => {
          if (now.status === 'known') {
            const speech = now.capabilities.speech;
            now = {
              ...now,
              capabilities: {
                ...now.capabilities,
                speech: {
                  ...speech,
                  installed: [...speech.installed, language],
                },
              },
            };
          }
          for (const listener of listeners) listener(macView(now, tools));
          resolve();
        }, 3000),
      ),
    onChanged: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const view: EngineView = {
    [transcribeTool.id]: engineOffers('speech', transcribeTool.name, {
      mac: state,
      part: () => null,
      installed: () => null,
      toolkit: () => null,
    }),
  };
  const engines: EnginesApi = {
    view: () => Promise.resolve(view),
    onChanged: () => () => {},
  };
  // Listed, so the page counts it as ready (see the bench's build).
  ((globalThis as { benchTools?: unknown[] }).benchTools ??= []).push(
    transcribeTool,
  );
  Object.assign(window, {
    mac,
    engines,
    app: { setCanvasShown: () => {} },
    // A page asks about its file's sound, which the bench can't tell: the
    // asks are left waiting.
    media: new Proxy({}, { get: () => () => new Promise(() => {}) }),
    tools: {
      connected: () => Promise.resolve([transcribeTool.id]),
      list: () => Promise.resolve(jobs),
      onJob: () => () => {},
      onJobRemoved: () => () => {},
      cancel: () => Promise.resolve(),
      reveal: () => Promise.resolve(),
      open: () => Promise.resolve(),
      preview: () => new Promise(() => {}),
    },
    sessions: {
      save: (session: unknown) => Promise.resolve(session),
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      preview: () => Promise.resolve({ thumbnail: null, duration: null }),
      onChanged: () => () => {},
    },
  });
}

/** Transcribe's page with the tour added, `values` chosen and `state` of
 *  the tab beside. */
export function TranscribeStory({
  values,
  tab = {},
  jobs = [],
}: {
  values: Record<string, unknown>;
  tab?: Record<string, unknown>;
  jobs?: ToolJob[];
}) {
  useState(() => {
    standIn(madeUpMac(), jobs);
    seedTab('', `/${transcribeTool.id}`, {
      items: [harbourTour],
      values,
      ...tab,
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${transcribeTool.id}`]}>
      <div className="flex h-full">
        <Transcribe tool={transcribeTool as unknown as Tool} />
      </div>
    </MemoryRouter>
  );
}

export default function TranscribeLanguage() {
  return (
    <TranscribeStory
      values={{ engine: 'macos', language: 'fr-FR', format: 'SRT' }}
    />
  );
}
