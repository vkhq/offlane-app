// Summarize with a long report added, run once as bullet points: its options
// (Engine, Length, Style), the button, and the result card with the summary
// and, under it, that it was made on this Mac and should be checked. The
// summary is tidied by the tool's own code from what a model might write,
// so the card shows what the tool would save. See summarize-ready for the
// page before it runs, and summarize-off for a Mac with Apple Intelligence
// turned off.

import { useEffect, useState } from 'react';

import { type EngineView, engineOffers } from '../../../src/shared/engines';
import {
  type MacApi,
  type MacState,
  macView,
} from '../../../src/shared/helper/reasons';
import type { ToolJob } from '../../../src/shared/tools';
import { tidySummary } from '../../../src/tools/text/summarize/instructions';
import Summarize from '../../../src/tools/text/summarize/page';
import { ToolStory } from './compress-tool';
import { madeUpMac } from './mac-reason';

const summarize = {
  id: 'summarize',
  name: 'Summarize',
  description: 'Get the key points of a long document.',
  needs: ['model' as const],
};

/** What a model might write, marks and all, before the tool tidies it. */
const written = [
  '• The harbour market moves indoors from November to March, in the old fish hall on Quay Street.',
  '• Stalls open at 8:00 on Saturdays and close at 14:00; the Wednesday market stops for the winter.',
  '* Thirty-two traders have taken pitches, six of them new this year, mostly bakers and cheesemakers.',
  '• Card payments now work at every stall, but the council asks visitors to bring some cash in case the network fails.',
  '– Parking on the quay is free after 12:00; the 14 bus stops at the hall’s north door every twenty minutes.',
  '• The summer market returns outdoors on 5 April, with a longer row of food stalls by the water.',
].join('\n');

const made = tidySummary(written, 'Bullet Points');

/** Presses the tool's button once the page shows it. */
function useRunOnce(run: boolean) {
  useEffect(() => {
    if (!run) return;
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll('button')].find(
        (one) => one.textContent?.startsWith('Summarize') && !one.disabled,
      );
      if (!button) return;
      clearInterval(timer);
      button.click();
    }, 50);
    return () => clearInterval(timer);
  }, [run]);
}

/** The page with the report added, on a Mac in `state`; `run` presses its
 *  button once. */
export function SummarizeStory({
  run,
  state = madeUpMac(),
}: {
  run: boolean;
  state?: MacState;
}) {
  useState(() => {
    const view = macView(state, [
      { id: summarize.id, name: summarize.name, needs: ['model'] },
    ]);
    const mac: MacApi = {
      view: () => Promise.resolve(view),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    const engineView: EngineView = {
      [summarize.id]: engineOffers('model', summarize.name, {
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
      summarize,
    );
    // Kept over ToolStory's own window.tools whenever it is set: a run
    // that ends with the summary saved, as main would tell the page.
    const listeners = new Set<(job: ToolJob) => void>();
    const ours = {
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      run: (toolId: string) => {
        const job: ToolJob = {
          id: 'bench-summarize-1',
          toolId,
          input: 'Harbour market report.pdf',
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
              outputs: ['Harbour market report-summary.md'],
              outputSize: new TextEncoder().encode(made).byteLength,
              note: '1 part of 14 couldn’t be summarized.',
            });
          }
        }, 50);
        return Promise.resolve([job]);
      },
      outputText: () => Promise.resolve({ kind: 'markdown', text: made }),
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
  return (
    <ToolStory
      tool={summarize}
      Page={Summarize}
      tokens={[]}
      state={{
        items: [
          {
            kind: 'saved-file',
            token: 'report',
            name: 'Harbour market report.pdf',
            size: 184_220,
            type: 'application/pdf',
          },
        ],
        values: { length: 'Medium', style: 'Bullet Points' },
      }}
    />
  );
}

export default function SummarizeRun() {
  return <SummarizeStory run />;
}
