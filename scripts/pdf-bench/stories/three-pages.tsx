// Three pages of different shapes, drawn by the engine, as thumbnails on
// the work area's grey: the smallest check that the bench shows real pages.

import { useEffect, useState } from 'react';

import { pageUrl, widthFor } from '../../../src/shared/pdf/pageUrl';
import type { PdfOpened } from '../../../src/shared/pdf/types';
import { pdfApi } from '../page/fake';

/** How tall each thumbnail is, in CSS pixels. */
const rowHeight = 200;

export default function ThreePages() {
  const [opened, setOpened] = useState<PdfOpened | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    let id: string | null = null;
    pdfApi()
      .open('mixed-sizes')
      .then((answer) => {
        if (answer.state === 'ready') id = answer.info.id;
        if (live) setOpened(answer);
        else if (id) pdfApi().close(id);
      })
      .catch((error: unknown) => {
        if (live) setProblem(String((error as Error).message ?? error));
      });
    return () => {
      live = false;
      if (id) pdfApi().close(id);
    };
  }, []);

  if (problem) return <p className="p-6 text-red-600">{problem}</p>;
  if (opened?.state !== 'ready')
    return <p className="p-6 text-ink-soft">Opening…</p>;

  const { info } = opened;
  return (
    <main className="flex h-full flex-col bg-group">
      <header className="flex h-12 shrink-0 items-center border-b border-line bg-canvas px-4">
        <span className="truncate font-medium">{info.name}</span>
        <span className="ml-2 text-ink-soft">· {info.pages.length} pages</span>
      </header>
      <ol className="flex flex-wrap items-end gap-8 overflow-auto p-8">
        {info.pages.slice(0, 3).map((page, index) => {
          const shown = (rowHeight * page.width) / page.height;
          return (
            <li key={index} className="flex flex-col items-center gap-2">
              <img
                className="h-[200px] bg-white shadow-float"
                style={{ aspectRatio: `${page.width} / ${page.height}` }}
                alt={`Page ${page.label}`}
                src={pageUrl({
                  id: info.id,
                  page: index,
                  width: widthFor(shown, window.devicePixelRatio),
                  version: info.version,
                  priority: 'visible',
                })}
              />
              <span className="text-ink-soft">{page.label}</span>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
