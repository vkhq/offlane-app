// Translate with a Markdown file, run once: its options (Engine, From, To),
// the button naming the language, and the result card with the original
// beside the translation (one above the other in a narrow window). The
// translation is put together by the tool's own code from a made-up
// translator, so the card shows what the tool would write: the markup, the
// code and the link's target as they were, the words in French.

import { useEffect, useState } from 'react';

import { type EngineView, engineOffers } from 'offlane-core/shared/engines';
import { type MacApi, macView } from 'offlane-core/shared/helper/reasons';
import { translateDocument } from 'offlane-core/shared/text/translateJoin';
import type { ToolJob } from 'offlane-core/shared/tools';
import Translate from '../../../src/tools/text/translate/page';
import { ToolStory } from './compress-tool';
import { madeUpMac } from './mac-reason';

const translate = {
  id: 'translate',
  name: 'Translate',
  description: 'Translate documents into another language.',
  needs: ['translation' as const],
};

const original = [
  '# Harbour notes',
  '',
  'The market moves indoors in winter. See [the timetable](https://example.com/market) before you go.',
  '',
  '## What to bring',
  '',
  '- A warm coat',
  '- Cash for the stalls',
  '',
  'Run `make map` to print the map.',
  '',
].join('\n');

/** The French a translator would give, sentence by sentence; the marks
 *  that stand for markup are kept where they are. */
const french: Record<string, string> = {
  'Harbour notes': 'Notes sur le port',
  'The market moves indoors in winter. See ⟦0⟧the timetable⟦1⟧ before you go.':
    'Le marché s’installe à l’intérieur en hiver. Consultez ⟦0⟧les horaires⟦1⟧ avant de partir.',
  'What to bring': 'À apporter',
  'A warm coat': 'Un manteau chaud',
  'Cash for the stalls': 'De la monnaie pour les étals',
  'Run ⟦0⟧ to print the map.': 'Lancez ⟦0⟧ pour imprimer le plan.',
};

/** The translation, once made, for the run's card. */
let made = '';

/** Presses the tool's button once the page shows it. */
function useRunOnce(run: boolean) {
  useEffect(() => {
    if (!run) return;
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll('button')].find(
        (one) => one.textContent?.startsWith('Translate to') && !one.disabled,
      );
      if (!button) return;
      clearInterval(timer);
      button.click();
    }, 50);
    return () => clearInterval(timer);
  }, [run]);
}

/** The page with the file added; `run` presses its button once. */
export function TranslateStory({ run }: { run: boolean }) {
  const [translated, setTranslated] = useState<string | null>(null);
  useEffect(() => {
    void translateDocument(original, 'markdown', async (texts) =>
      texts.map((text) => french[text] ?? text),
    ).then((text) => {
      made = text ?? '';
      setTranslated(text);
    });
  }, []);
  useState(() => {
    const state = madeUpMac();
    const view = macView(state, [
      { id: translate.id, name: translate.name, needs: ['translation'] },
    ]);
    const mac: MacApi = {
      view: () => Promise.resolve(view),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    const engineView: EngineView = {
      [translate.id]: engineOffers('translation', translate.name, {
        mac: state,
        part: () => null,
        installed: () => null,
        toolkit: () => null,
      }),
    };
    Object.assign(window, {
      mac,
      engines: {
        view: () => Promise.resolve(engineView),
        onChanged: () => () => {},
      },
      app: { setCanvasShown: () => {} },
    });
    ((globalThis as { benchTools?: unknown[] }).benchTools ??= []).push(
      translate,
    );
    // Kept over ToolStory's own window.tools whenever it is set: a run
    // that ends with the translation saved, as main would tell the page.
    const listeners = new Set<(job: ToolJob) => void>();
    const ours = {
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      run: (toolId: string) => {
        const job: ToolJob = {
          id: 'bench-translate-1',
          toolId,
          input: 'Harbour notes.md',
          status: 'running',
          progress: 0,
          outputs: [],
          createdAt: Date.now(),
        };
        setTimeout(() => {
          for (const listener of listeners) {
            listener({
              ...job,
              status: 'done',
              progress: 100,
              outputs: ['Harbour notes-fr.md'],
              outputSize: new TextEncoder().encode(made).byteLength,
            });
          }
        }, 50);
        return Promise.resolve([job]);
      },
      outputText: () => Promise.resolve({ kind: 'markdown', text: made }),
      originalText: () => Promise.resolve({ kind: 'markdown', text: original }),
      preview: () => Promise.resolve({ thumbnail: null, duration: null }),
    };
    let tools: unknown = {};
    Object.defineProperty(window, 'tools', {
      configurable: true,
      get: () => tools,
      set: (value: object) => {
        tools = Object.assign(value, ours);
      },
    });
    return null;
  });
  useRunOnce(run);
  if (translated === null) return null;
  return (
    <ToolStory
      tool={translate}
      Page={Translate}
      tokens={[]}
      state={{
        items: [
          {
            kind: 'saved-file',
            token: 'harbour',
            name: 'Harbour notes.md',
            size: 312,
            type: 'text/markdown',
          },
        ],
        values: { from: 'en', to: 'fr' },
      }}
    />
  );
}

export default function TranslateRun() {
  return <TranslateStory run />;
}
