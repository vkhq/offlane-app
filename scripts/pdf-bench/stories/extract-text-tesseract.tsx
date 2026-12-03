// Extract Text on Tesseract, with English, Welsh and French downloaded: its
// Language menu, open, lists those three after Automatic, the person's own
// first, then "Add Language…" under a line. window.engines answers as main
// would.

import { useEffect, useState } from 'react';

import {
  type DownloadPart,
  type EngineView,
  type EnginesApi,
  engineOffers,
} from '../../../src/shared/engines';
import { type MacApi, macView } from '../../../src/shared/helper/reasons';
import ExtractText from '../../../src/tools/text/extract-text/page';
import { ToolStory } from './compress-tool';
import { madeUpMac } from './mac-reason';

const extractText = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Read the text out of images and scanned PDFs.',
  needs: ['text' as const],
};

const MB = 1024 * 1024;

/** Tesseract and its English file, at about their real sizes. */
const sizes: Record<string, number> = {
  tesseract: 5.3 * MB,
  'tessdata-fast-eng': 3.9 * MB,
};

/** Opens the Language menu once the page shows it. */
function useOpenLanguageMenu() {
  useEffect(() => {
    const timer = setInterval(() => {
      const title = document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Language:"]',
      );
      if (!title) return;
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
}

export default function ExtractTextTesseract() {
  useState(() => {
    const state = madeUpMac();
    const mac: MacApi = {
      view: () =>
        Promise.resolve(
          macView(state, [
            { id: extractText.id, name: extractText.name, needs: ['text'] },
          ]),
        ),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      installSpeechLanguage: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    const view: EngineView = {
      [extractText.id]: engineOffers('text', extractText.name, {
        mac: state,
        part: (): DownloadPart | null => null,
        installed: (id) => sizes[id] ?? null,
        toolkit: () => null,
        languages: (id) => (id === 'tesseract' ? ['en', 'cy', 'fr'] : null),
      }),
    };
    const engines: EnginesApi = {
      view: () => Promise.resolve(view),
      onChanged: () => () => {},
    };
    Object.assign(window, {
      mac,
      engines,
      app: { setCanvasShown: () => {} },
    });
    ((globalThis as { benchTools?: unknown[] }).benchTools ??= []).push(
      extractText,
    );
    return null;
  });
  useOpenLanguageMenu();
  // A picture added, and Tesseract chosen.
  return (
    <ToolStory
      tool={extractText}
      Page={ExtractText}
      tokens={[]}
      state={{
        items: [
          {
            kind: 'saved-file',
            token: 'sign',
            name: 'Arwydd.jpg',
            size: 840_000,
            type: 'image/jpeg',
          },
        ],
        values: { engine: 'tesseract', format: 'Plain Text' },
      }}
    />
  );
}
