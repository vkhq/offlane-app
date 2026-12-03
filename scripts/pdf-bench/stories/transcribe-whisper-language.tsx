// Transcribe on a Mac too old for macOS's speech, with Whisper Small
// downloaded: the tool runs on Whisper, and its Language menu, open, lists
// Whisper's own languages with Automatic first, where macOS's list would
// be empty.

import { useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import {
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import Transcribe from '../../../src/tools/text/transcribe/page';
import { madeUpParts, transcribeTool } from './engine-menu';
import { madeUpMac } from './mac-reason';
import { harbourTour, standIn } from './transcribe-language';

const oldMac = madeUpMac((c) => {
  c.macos = '15.5';
  c.speech.available = false;
  c.speech.languages = [];
  c.speech.installed = [];
});

export default function TranscribeWhisperLanguage() {
  useState(() => {
    standIn(oldMac);
    const installed = ['whisper-cpp', 'whisper-small'];
    const view: EngineView = {
      [transcribeTool.id]: engineOffers('speech', transcribeTool.name, {
        mac: oldMac,
        part: (id) => madeUpParts[id] ?? null,
        installed: (id) =>
          installed.includes(id) ? (madeUpParts[id]?.bytes ?? 0) : null,
        toolkit: () => null,
      }),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    Object.assign(window, { engines });
    seedTab('', `/${transcribeTool.id}`, {
      items: [harbourTour],
      values: { engine: '', language: '', format: 'SRT' },
    });
    return null;
  });
  // Opens the Language menu once the page shows it on Whisper.
  useEffect(() => {
    const timer = setInterval(() => {
      const engine = document.querySelector('button[aria-label^="Engine:"]');
      const title = document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Language:"]',
      );
      if (!title || !engine?.getAttribute('aria-label')?.includes('Whisper')) {
        return;
      }
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return (
    <MemoryRouter initialEntries={[`/${transcribeTool.id}`]}>
      <div className="flex h-full">
        <Transcribe tool={transcribeTool as unknown as Tool} />
      </div>
    </MemoryRouter>
  );
}
