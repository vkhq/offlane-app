// The Board over Lease.pdf's twelve pages for moving them: drag pages (⌥
// to copy), ⌥ and the arrows, Move To… from the bar as the panel will have
// it, and files from the Finder, which the bench only names, as it can't
// open them. `?moving` opens Move To… at once, for its pictures.

import { useState } from 'react';

import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import { MoveTo } from '../../../src/renderer/pdf/board/MoveTo';
import {
  type BoardHistory,
  boardOf,
  historyOf,
  redo,
  redoTitle,
  run,
  undo,
  undoTitle,
  withBoard,
} from 'offlane-core/shared/pdf/board';
import { selectPlaces, targetsOf } from '../../../src/shared/pdf/select';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';
import { pagesOf, useSamples } from './board';

export default function BoardMove() {
  const { infos, problem } = useSamples(['text-12']);
  if (problem) return <p className="p-6 text-red-600">{problem}</p>;
  if (!infos) return <p className="p-6 text-ink-soft">Opening…</p>;
  return <Host infos={infos} />;
}

function Host({ infos }: { infos: readonly PdfInfo[] }) {
  const [history, setHistory] = useState<BoardHistory>(() =>
    historyOf(selectPlaces(boardOf(pagesOf(infos)), [3, 4])),
  );
  const [height, setHeight] = useThumbHeight();
  const [moving, setMoving] = useState(() =>
    new URLSearchParams(location.search).has('moving'),
  );
  const [dropped, setDropped] = useState('');
  const docs = new Map<PdfId, PdfInfo>(infos.map((info) => [info.id, info]));
  const board = history.now;
  const targets = targetsOf(board);
  const button =
    'h-6.5 cursor-pointer rounded-md px-2 text-[12px] font-medium text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint';

  return (
    <main className="flex h-full flex-col bg-group">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
        <span className="min-w-0 truncate font-medium">{infos[0].name}</span>
        <span className="shrink-0 text-ink-soft">
          {board.pages.length} pages · {board.selected.length} selected
        </span>
        <span className="min-w-0 flex-1 truncate text-ink-soft">{dropped}</span>
        <SizeSlider height={height} onHeight={setHeight} />
        <button
          type="button"
          className={button}
          disabled={targets.length === 0}
          onClick={() => setMoving(true)}
        >
          Move To…
        </button>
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
          onFiles={(files, before) => {
            const at = board.pages.findIndex(({ key }) => key === before);
            setDropped(
              `${files.map((file) => file.name).join(', ')} → ${
                before === null ? 'the end' : `before page ${at + 1}`
              }`,
            );
          }}
          label={`Pages of ${infos[0].name}`}
        />
      </div>
      {moving && targets.length > 0 && (
        <MoveTo
          board={board}
          keys={targets}
          onCommand={(command) => setHistory((now) => run(now, command))}
          onClose={() => setMoving(false)}
        />
      )}
    </main>
  );
}
