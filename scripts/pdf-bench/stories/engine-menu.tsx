// Transcribe's Engine menu, open, on a Mac that can run macOS's engine,
// with Whisper Small downloaded and the other Whisper models offered: each
// row says what it would take. window.engines answers as main would; the
// other engine-* stories show the rest.

import { type ComponentType, useEffect, useState } from 'react';

import {
  type DownloadPart,
  type EngineArea,
  type EngineView,
  type EnginesApi,
  engineOffers,
} from 'offlane-core/shared/engines';
import type { MacState } from 'offlane-core/shared/helper/reasons';
import type { Tool } from '../../../src/renderer/toolkit/types';
import Transcribe from '../../../src/tools/text/transcribe/page';
import { MacStory, madeUpMac } from './mac-reason';

const MB = 1024 * 1024;

const part = (
  id: string,
  name: string,
  mb: number,
  role: DownloadPart['role'],
): DownloadPart => ({
  id,
  name,
  role,
  version: '1',
  bytes: mb * MB,
  licence: { name: 'MIT', url: 'https://opensource.org/license/mit' },
  madeBy: 'its makers',
  sha256: '0'.repeat(64),
});

/** The parts as the releases would publish them, at about their real sizes. */
export const madeUpParts: Record<string, DownloadPart> = {
  'whisper-cpp': part('whisper-cpp', 'whisper.cpp', 5, 'program'),
  'whisper-small': part('whisper-small', 'Whisper Small', 465, 'model'),
  'whisper-large-v3-turbo': part(
    'whisper-large-v3-turbo',
    'Whisper Large v3 Turbo',
    547,
    'model',
  ),
  'whisper-base': part('whisper-base', 'Whisper Base', 141, 'model'),
  'llama-cpp': part('llama-cpp', 'llama.cpp', 15, 'program'),
  'qwen3.5-4b': part('qwen3.5-4b', 'Qwen3.5 4B', 2614, 'model'),
};

export const transcribeTool = {
  id: 'transcribe',
  name: 'Transcribe',
  description: 'Turn speech in audio or video into text.',
  needs: ['speech' as const],
};

/** Opens the Engine menu once the page shows it. */
function useOpenEngineMenu() {
  useEffect(() => {
    const timer = setInterval(() => {
      const title = document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Engine:"]',
      );
      if (!title) return;
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
}

/** `tool`'s page on a Mac in `state`, with `installed` parts downloaded
 *  and `published` offered, its Engine menu open; with `memory` bytes of
 *  memory where that is given. */
export function EngineStory({
  tool,
  Page,
  area,
  state,
  installed,
  published = madeUpParts,
  memory,
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description' | 'needs'>;
  Page: ComponentType<{ tool: Tool }>;
  area: EngineArea;
  state: MacState;
  installed: string[];
  published?: Record<string, DownloadPart>;
  memory?: number;
}) {
  useState(() => {
    const view: EngineView = {
      [tool.id]: engineOffers(area, tool.name, {
        mac: state,
        part: (id) => published[id] ?? null,
        installed: (id) =>
          installed.includes(id) ? (madeUpParts[id]?.bytes ?? 0) : null,
        toolkit: () => null,
        memory,
      }),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    // A media page asks about its file's sound, which the bench can't
    // tell: the asks are left waiting.
    const media = new Proxy({}, { get: () => () => new Promise(() => {}) });
    Object.assign(window, { engines, media });
    return null;
  });
  useOpenEngineMenu();
  return <MacStory tool={tool} Page={Page} state={state} />;
}

export default function EngineMenu() {
  return (
    <EngineStory
      tool={transcribeTool}
      Page={Transcribe}
      area="speech"
      state={madeUpMac()}
      installed={['whisper-cpp', 'whisper-small']}
    />
  );
}
