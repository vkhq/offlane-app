// Home and the sidebar on a Mac with macOS 15.5: Transcribe and Translate
// can't run on any engine here, so they are dimmed on Home with why, and
// carry a dot in the sidebar; Summarize can't run on macOS's engine either,
// but its downloaded one is offered, so it isn't marked. Remove Background
// and Extract Text run on this Mac.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { HomePage } from '../../../src/renderer/components/HomePage';
import { Sidebar } from '../../../src/renderer/components/Sidebar';
import {
  Captions,
  Eraser,
  Image,
  Languages,
  ScanText,
  TextQuote,
  TextSquare,
} from '../../../src/renderer/components/icons';
import { type Tool, toolGroups, tools } from '../../../src/renderer/tools';
import {
  type EngineArea,
  type EngineView,
  type EnginesApi,
  engineOffers,
} from 'offlane-core/shared/engines';
import {
  type HelperNeed,
  type MacApi,
  macView,
} from 'offlane-core/shared/helper/reasons';
import { madeUpParts } from './engine-menu';
import { madeUpMac } from './mac-reason';

/** The tools, as their manifests say, less their banners (which the bench
 *  doesn't serve): each card shows its colours instead. */
const text: Tool[] = [
  {
    id: 'transcribe',
    name: 'Transcribe',
    description: 'Turn speech in audio or video into text.',
    icon: Captions,
    needs: ['speech'],
    group: 'text',
  },
  {
    id: 'extract-text',
    name: 'Extract Text',
    description: 'Read the text out of images and scanned PDFs.',
    icon: ScanText,
    needs: ['text'],
    group: 'text',
  },
  {
    id: 'translate',
    name: 'Translate',
    description: 'Translate documents and subtitles into another language.',
    icon: Languages,
    needs: ['translation'],
    group: 'text',
  },
  {
    id: 'summarize',
    name: 'Summarize',
    description: 'Get the key points of a long document.',
    icon: TextQuote,
    needs: ['model'],
    group: 'text',
  },
];
const images: Tool[] = [
  {
    id: 'remove-background',
    name: 'Remove Background',
    description: 'Cut the subject out of a photo automatically.',
    icon: Eraser,
    needs: ['subject'],
    group: 'images',
  },
];

/** Each tool's area: the Engine option it has. */
const areas: Record<string, EngineArea> = {
  transcribe: 'speech',
  'extract-text': 'text',
  translate: 'translation',
  summarize: 'model',
  'remove-background': 'subject',
};

const state = madeUpMac((c) => {
  c.macos = '15.5';
  c.speech.available = false;
  c.translation.available = false;
  c.model.availability = 'unsupported-os';
});

/** Only Summarize has a download published, here. */
const published = {
  'llama-cpp': madeUpParts['llama-cpp'],
  'qwen3.5-4b': madeUpParts['qwen3.5-4b'],
};

function install() {
  toolGroups.push(
    { id: 'text', name: 'Text', icon: TextSquare, tools: text },
    { id: 'images', name: 'Images', icon: Image, tools: images },
  );
  tools.push(...text, ...images);
  const all = [...text, ...images];
  const view = macView(
    state,
    all.map(({ id, name, needs }) => ({
      id,
      name,
      needs: (needs ?? []) as HelperNeed[],
    })),
  );
  const engines: EngineView = Object.fromEntries(
    all.map((tool) => [
      tool.id,
      engineOffers(areas[tool.id], tool.name, {
        mac: state,
        part: (id) => published[id as keyof typeof published] ?? null,
        installed: () => null,
        toolkit: () => null,
      }),
    ]),
  );
  const mac: MacApi = {
    view: () => Promise.resolve(view),
    recheck: () => Promise.resolve(),
    openSettings: () => Promise.resolve(),
    installSpeechLanguage: () => Promise.resolve(),
    onChanged: () => () => {},
  };
  const enginesApi: EnginesApi = {
    view: () => Promise.resolve(engines),
    onChanged: () => () => {},
  };
  // The rest of the window's bridges, answering as a new install would.
  Object.assign(window, {
    mac,
    engines: enginesApi,
    tools: { connected: () => Promise.resolve(all.map(({ id }) => id)) },
    toolkits: {
      list: () => Promise.resolve([]),
      onChanged: () => () => {},
    },
    externalTools: {
      status: () => Promise.resolve(null),
      onChanged: () => () => {},
    },
  });
}

export default function HomeMacReasons() {
  useState(() => {
    install();
    return null;
  });
  return (
    <MemoryRouter initialEntries={['/']}>
      <div className="flex h-full">
        <Sidebar
          shown
          onHide={() => {}}
          open
          onOpenChange={() => {}}
          onSearch={() => {}}
          onNew={() => {}}
          onStep={() => {}}
          canBack={false}
          canForward={false}
        />
        <HomePage />
      </div>
    </MemoryRouter>
  );
}
