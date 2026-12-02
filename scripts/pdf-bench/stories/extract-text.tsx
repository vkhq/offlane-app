// Extract Text with a picture of a two-column page, run once: its options
// (Engine, Language, Format, Keep Line Breaks) and the text it saved, on
// the text result card. The text is laid out here by the tool's own code
// from lines as recognition would find them, so the card shows what the
// tool would write: the title, then the left column, then the right.

import { useEffect, useState } from 'react';

import { type EngineView, engineOffers } from '../../../src/shared/engines';
import type { RecognizedLine } from '../../../src/shared/helper/protocol';
import { type MacApi, macView } from '../../../src/shared/helper/reasons';
import { layoutText } from '../../../src/shared/text/layout';
import type { ToolJob } from '../../../src/shared/tools';
import ExtractText from '../../../src/tools/text/extract-text/page';
import { ToolStory } from './compress-tool';
import { madeUpMac } from './mac-reason';

const extractText = {
  id: 'extract-text',
  name: 'Extract Text',
  description: 'Read the text out of images and scanned PDFs.',
  needs: ['text' as const],
};

/** A line of a made-up page, `h` tall, at `x`, `y`, `w` wide. */
const line = (text: string, x: number, y: number, w = 0.4, h = 0.022) =>
  ({ text, box: [x, y, w, h], confidence: 1 }) satisfies RecognizedLine;

/** A column of lines from `y` down, a paragraph after each blank. */
function column(texts: string[], x: number, y: number): RecognizedLine[] {
  const lines: RecognizedLine[] = [];
  let at = y;
  for (const text of texts) {
    if (!text) at += 0.02;
    else lines.push(line(text, x, at));
    at += 0.03;
  }
  return lines;
}

const lines: RecognizedLine[] = [
  line('The Harbour in Winter', 0.08, 0.06, 0.84, 0.05),
  ...column(
    [
      'The fishing boats come in before',
      'dawn, and the catch is sold by eight.',
      'By nine the quay is quiet again.',
      '',
      'Élodie runs the café on the corner',
      'and knows every regular by name.',
    ],
    0.08,
    0.16,
  ),
  ...column(
    [
      'The market moves indoors in winter,',
      'to the old customs house, where the',
      'stalls keep their summer places.',
      '',
      'Opening times are on the board',
      'by the harbour master’s office.',
    ],
    0.54,
    0.16,
  ),
];

/** Presses the tool's button once the page shows it. */
function useRunOnce() {
  useEffect(() => {
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll('button')].find(
        (one) => one.textContent?.startsWith('Extract Text') && !one.disabled,
      );
      if (!button) return;
      clearInterval(timer);
      button.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
}

export function ExtractTextStory({
  markdown,
  pdf = false,
  searchable = false,
  alsoReady = [],
}: {
  markdown: boolean;
  /** Run on a PDF: two pages read from their text, one recognized. */
  pdf?: boolean;
  /** Run on a scanned PDF, saving a searchable copy of it. */
  searchable?: boolean;
  /** Other tools a story lists, ready as this one is. */
  alsoReady?: string[];
}) {
  const source = pdf || searchable ? 'Harbour.pdf' : 'Harbour.jpg';
  const format = searchable
    ? 'Searchable PDF'
    : markdown
      ? 'Markdown'
      : 'Plain Text';
  useState(() => {
    const state = madeUpMac();
    const view = macView(state, [
      { id: extractText.id, name: extractText.name, needs: ['text'] },
    ]);
    const mac: MacApi = {
      view: () => Promise.resolve(view),
      recheck: () => Promise.resolve(),
      openSettings: () => Promise.resolve(),
      onChanged: () => () => {},
    };
    const engineView: EngineView = {
      [extractText.id]: engineOffers('text', extractText.name, {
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
      extractText,
    );
    const text = layoutText(lines, { format, keepLineBreaks: !markdown });
    const output = searchable
      ? 'Harbour-searchable.pdf'
      : markdown
        ? 'Harbour.md'
        : 'Harbour.txt';
    // Kept over ToolStory's own window.tools whenever it is set: a run
    // that ends with the text above saved, as main would tell the page.
    const listeners = new Set<(job: ToolJob) => void>();
    const ours = {
      connected: () => Promise.resolve([extractText.id, ...alsoReady]),
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      run: (toolId: string) => {
        const job: ToolJob = {
          id: 'bench-text-1',
          toolId,
          input: source,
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
              outputs: [output],
              outputSize: searchable
                ? 1_214_000
                : new TextEncoder().encode(text).byteLength,
              ...(pdf && {
                note: 'Read 2 pages from their text and recognized 1.',
              }),
              ...(searchable && { note: 'Made 3 pages searchable.' }),
            });
          }
        }, 50);
        return Promise.resolve([job]);
      },
      outputText: () =>
        Promise.resolve({ kind: markdown ? 'markdown' : 'plain', text }),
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
  useRunOnce();
  return (
    <ToolStory
      tool={extractText}
      Page={ExtractText}
      tokens={[]}
      state={{
        items: [
          {
            kind: 'saved-file',
            token: 'harbour',
            name: source,
            size: 1_200_000,
            type: pdf || searchable ? 'application/pdf' : 'image/jpeg',
          },
        ],
        values: { format, keepLineBreaks: !markdown },
      }}
    />
  );
}

export default function ExtractTextPlain() {
  return <ExtractTextStory markdown={false} />;
}
