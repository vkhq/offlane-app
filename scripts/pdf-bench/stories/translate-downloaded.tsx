// Translate on Mozilla's engine, on a Mac too old for macOS's own
// translation, with French → English, English → German and German →
// English downloaded: its To menu open, listing the languages of those
// models (French to German goes through English), and "Add Language…" at
// its foot. window.engines answers as main would.

import { useEffect, useState } from 'react';

import {
  type EngineView,
  type EnginesApi,
  engineOffers,
} from 'offlane-core/shared/engines';
import { languagesOf } from 'offlane-core/shared/text/translationRoutes';
import Translate from '../../../src/tools/text/translate/page';
import { MacStory, madeUpMac } from './mac-reason';

const translate = {
  id: 'translate',
  name: 'Translate',
  description: 'Translate documents and subtitles into another language.',
  needs: ['translation' as const],
};

const downloaded = ['fr-en', 'en-de', 'de-en'];

export default function TranslateDownloaded() {
  const state = madeUpMac((c) => {
    c.macos = '15.5';
    c.translation = { available: false, languages: [] };
  });
  useState(() => {
    const offers = engineOffers('translation', translate.name, {
      mac: state,
      part: () => null,
      installed: (id) =>
        id === 'translation-engine' ||
        downloaded.some((one) => id === `translation-${one}`)
          ? 26 * 1024 * 1024
          : null,
      toolkit: () => null,
      languages: (id) =>
        id === 'mozilla-translation' ? languagesOf(downloaded) : null,
    });
    const view: EngineView = { [translate.id]: offers };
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
        'button[aria-label^="To:"]',
      );
      if (!title || title.textContent?.includes('Choose')) return;
      clearInterval(timer);
      title.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return (
    <MacStory
      tool={translate}
      Page={Translate}
      state={state}
      files={['harbour']}
      seed={{
        items: [
          {
            kind: 'saved-file',
            token: 'harbour',
            name: 'Harbour notes.md',
            size: 312,
            type: 'text/markdown',
          },
        ],
        values: { from: 'fr', to: 'de' },
      }}
    />
  );
}
