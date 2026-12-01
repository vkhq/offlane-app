// The Board over Lease.pdf's twelve pages, with two chosen, in a plain bar
// that has what the Board needs around it: the size slider, Undo and Redo.
// The other board-* stories show it with other documents.

import { useEffect, useState } from 'react';

import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import {
  type BoardHistory,
  type BoardPage,
  boardOf,
  historyOf,
  redo,
  redoTitle,
  run,
  undo,
  undoTitle,
  withBoard,
} from '../../../src/shared/pdf/board';
import { selectPlaces } from '../../../src/shared/pdf/select';
import type { PdfId, PdfInfo } from '../../../src/shared/pdf/types';
import { pdfApi } from '../page/fake';

/** Opens the samples, and closes them when the story goes. */
export function useSamples(tokens: readonly string[]) {
  const [infos, setInfos] = useState<PdfInfo[] | null>(null);
  const [problem, setProblem] = useState('');
  const joined = tokens.join(',');
  useEffect(() => {
    let live = true;
    const ids: string[] = [];
    Promise.all(
      joined.split(',').map(async (token) => {
        const answer = await pdfApi().open(token);
        if (answer.state !== 'ready') throw new Error(`${token} didn’t open.`);
        ids.push(answer.info.id);
        return answer.info;
      }),
    )
      .then((opened) => live && setInfos(opened))
      .catch((error: unknown) => {
        if (live) setProblem(String((error as Error).message ?? error));
      });
    return () => {
      live = false;
      for (const id of ids) pdfApi().close(id);
    };
  }, [joined]);
  return { infos, problem };
}

export const pagesOf = (
  infos: readonly PdfInfo[],
  only?: number,
): BoardPage[] =>
  infos.flatMap((info, file) =>
    info.pages.slice(0, only).map((page, i) => ({
      key: `${file}-${i}`,
      doc: info.id,
      page: i,
      turn: 0 as const,
      size: [page.width, page.height] as [number, number],
    })),
  );

export function BoardStory({
  tokens,
  chosen = [],
  only,
}: {
  tokens: readonly string[];
  /** Places chosen at the start, from 1. */
  chosen?: readonly number[];
  /** How many of each file's pages to show, when not all. */
  only?: number;
}) {
  const { infos, problem } = useSamples(tokens);
  if (problem) return <p className="p-6 text-red-600">{problem}</p>;
  if (!infos) return <p className="p-6 text-ink-soft">Opening…</p>;
  return <Host infos={infos} chosen={chosen} only={only} />;
}

function Host({
  infos,
  chosen,
  only,
}: {
  infos: readonly PdfInfo[];
  chosen: readonly number[];
  only?: number;
}) {
  const [history, setHistory] = useState<BoardHistory>(() =>
    historyOf(selectPlaces(boardOf(pagesOf(infos, only)), chosen)),
  );
  const [height, setHeight] = useThumbHeight();
  const docs = new Map<PdfId, PdfInfo>(infos.map((info) => [info.id, info]));
  const board = history.now;
  const name = infos.map((info) => info.name).join(', ');
  const button =
    'h-6.5 cursor-pointer rounded-md px-2 text-[12px] font-medium text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint';

  return (
    <main className="flex h-full flex-col bg-group">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span className="shrink-0 text-ink-soft">
          {board.pages.length} pages · {board.selected.length} selected
        </span>
        <span className="flex-1" />
        <SizeSlider height={height} onHeight={setHeight} />
        <button
          type="button"
          className={button}
          title={undoTitle(history)}
          disabled={history.past.length === 0}
          onClick={() => setHistory(undo)}
        >
          Undo
        </button>
        <button
          type="button"
          className={button}
          title={redoTitle(history)}
          disabled={history.future.length === 0}
          onClick={() => setHistory(redo)}
        >
          Redo
        </button>
      </header>
      <div className="min-h-0 flex-1">
        <Board
          board={board}
          docs={docs}
          height={height}
          onHeight={setHeight}
          onBoard={(next) => setHistory((now) => withBoard(now, next))}
          onCommand={(command) => setHistory((now) => run(now, command))}
          onUndo={() => setHistory(undo)}
          onRedo={() => setHistory(redo)}
          onLook={() => {}}
          label={`Pages of ${name}`}
        />
      </div>
    </main>
  );
}

export default function BoardTwelve() {
  return <BoardStory tokens={['text-12']} chosen={[3, 4]} />;
}
