// A page's thumbnail in every state it has, at the two smaller sizes the
// Board shows (page-thumb-large has the other two): chosen, focused, marked
// to go or to keep, picked up, turned each way, pages of odd shapes and a
// page turned by the file itself, a blank page, one still loading, and one
// that couldn't be drawn. Each thumbnail's number is the state it shows.

import { type ReactNode, useEffect, useState } from 'react';

import { PageFrame, PageThumb } from '../../../src/renderer/pdf/PageThumb';
import type { PagePicture } from '../../../src/renderer/pdf/usePagePicture';
import { type ThumbHeight, thumbLayout } from '../../../src/shared/pdf/thumb';
import type { PdfInfo } from '../../../src/shared/pdf/types';
import { pdfApi } from '../page/fake';

/** Opens a sample, and closes it again when the story goes. */
function useSample(token: string) {
  const [info, setInfo] = useState<PdfInfo | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    let id: string | null = null;
    pdfApi()
      .open(token)
      .then((answer) => {
        if (answer.state !== 'ready') throw new Error(`${token} didn’t open.`);
        id = answer.info.id;
        if (live) setInfo(answer.info);
        else pdfApi().close(id);
      })
      .catch((error: unknown) => {
        if (live) setProblem(String((error as Error).message ?? error));
      });
    return () => {
      live = false;
      if (id) pdfApi().close(id);
    };
  }, [token]);
  return { info, problem };
}

/** A picture that is still on its way, or that failed: drawn without
 *  asking for one, so the bench reports no failed request. */
const still = (state: 'loading' | 'failed'): PagePicture => ({
  state,
  standIn: null,
  url: null,
  attempt: 0,
  onLoad: () => {},
  onError: () => {},
  retry: () => {},
});

export function ThumbStates({ heights }: { heights: readonly ThumbHeight[] }) {
  const mixed = useSample('mixed-sizes');
  const turnedByFile = useSample('turned');
  const problem = mixed.problem || turnedByFile.problem;
  if (problem) return <p className="p-6 text-red-600">{problem}</p>;
  if (!mixed.info || !turnedByFile.info)
    return <p className="p-6 text-ink-soft">Opening…</p>;

  const m = mixed.info;
  const t = turnedByFile.info;
  // Mixed Sizes: A4, Letter, A5 across, A3, and a till receipt.
  const of = (info: PdfInfo, page: number) => ({
    doc: info.id,
    page,
    version: info.version,
    size: [info.pages[page].width, info.pages[page].height] as const,
    turn: 0 as const,
  });

  return (
    <main className="h-full overflow-auto bg-group">
      {heights.map((height) => (
        <section key={height} className="px-6 py-4">
          <h2 className="mb-2 text-[12px] font-semibold text-ink-soft">
            {height} px
          </h2>
          <ul className="flex flex-wrap items-end gap-3">
            <Cell>
              <PageThumb {...of(m, 0)} height={height} label="Plain" />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Chosen"
                selected
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Focused"
                focused
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Both"
                selected
                focused
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Goes"
                mark="goes"
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Kept 2nd"
                mark={2}
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                height={height}
                label="Carried"
                carried
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                turn={90}
                height={height}
                label="Turn 90"
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                turn={180}
                height={height}
                label="Turn 180"
              />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 0)}
                turn={270}
                height={height}
                label="Turn 270"
              />
            </Cell>
            <Cell>
              <PageThumb {...of(m, 2)} height={height} label="Across" />
            </Cell>
            <Cell>
              <PageThumb
                {...of(m, 2)}
                turn={90}
                height={height}
                label="Across 90"
              />
            </Cell>
            <Cell>
              <PageThumb {...of(m, 4)} height={height} label="Receipt" />
            </Cell>
            <Cell>
              <PageThumb {...of(t, 1)} height={height} label="File 90" />
            </Cell>
            <Cell>
              <PageThumb
                doc={null}
                page={0}
                version={0}
                size={[595, 842]}
                turn={0}
                height={height}
                label="Blank"
              />
            </Cell>
            <Cell>
              <PageFrame
                layout={thumbLayout([595, 842], 0, height)}
                picture={still('loading')}
                label="Loading"
              />
            </Cell>
            <Cell>
              <PageFrame
                layout={thumbLayout([595, 842], 0, height)}
                picture={still('failed')}
                label="Failed"
              />
            </Cell>
            <Cell>
              <PageFrame
                layout={thumbLayout([842, 595], 0, height)}
                picture={still('failed')}
                label="Failed"
              />
            </Cell>
          </ul>
        </section>
      ))}
    </main>
  );
}

function Cell({ children }: { children: ReactNode }) {
  return <li className="list-none">{children}</li>;
}

export default function PageThumbSmall() {
  return <ThumbStates heights={[96, 140]} />;
}
