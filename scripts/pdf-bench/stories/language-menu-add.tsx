// Extract Text on Tesseract, with English and French downloaded, its
// Language menu open: "Add Language…" under a line opens the language
// sheet for Tesseract. window.engines and window.engineDownloads answer
// as main would.

import { useEffect, useState } from 'react';

import { type MacApi, macView } from '../../../src/shared/helper/reasons';
import { DownloadSheetHost } from '../../../src/renderer/engines/DownloadSheet';
import { LanguageSheetHost } from '../../../src/renderer/engines/LanguageSheet';
import ExtractText from '../../../src/tools/text/extract-text/page';
import { ToolStory } from './compress-tool';
import { fakeEngineWindow } from './download-sheet';
import { madeUpMac } from './mac-reason';

const extractText = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Read the text out of images and scanned PDFs.',
  needs: ['text' as const],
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

export default function LanguageMenuAdd() {
  useState(() => {
    const state = madeUpMac();
    fakeEngineWindow({
      tool: extractText,
      area: 'text',
      state,
      installed: ['tesseract', 'tessdata-fast-eng', 'tessdata-fast-fra'],
    });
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
    Object.assign(window, { mac, app: { setCanvasShown: () => {} } });
    ((globalThis as { benchTools?: unknown[] }).benchTools ??= []).push(
      extractText,
    );
    return null;
  });
  useOpenLanguageMenu();
  return (
    <>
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
      <LanguageSheetHost />
      <DownloadSheetHost />
    </>
  );
}
