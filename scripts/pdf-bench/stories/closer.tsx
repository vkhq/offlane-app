// Looking closely, over the Desk: Lease.pdf's third page drawn big, with
// the Board under it, as a page tool will show it after ↵ or a double
// click. Esc goes back to the Board, and ↵ or a double click there opens
// it again. `closer-turned` shows a turned, selected page of mixed sizes.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import { Closer } from '../../../src/renderer/pdf/desk/Closer';
import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { MainButton } from '../../../src/renderer/pdf/desk/Panel';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import {
  type BoardCommand,
  type BoardHistory,
  type BoardPage,
  apply,
  boardOf,
  historyOf,
  redo,
  redoTitle,
  run,
  undo,
  undoTitle,
  withBoard,
} from '../../../src/shared/pdf/board';
import { counted, readyDocs } from '../../../src/shared/pdf/desk';
import { selectPlaces } from '../../../src/shared/pdf/select';

const names: Record<string, string> = {
  'text-12': 'Lease.pdf',
  'mixed-sizes': 'Mixed Sizes.pdf',
};

const sample = (token: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name: names[token] ?? `${token}.pdf`,
  size: 0,
  type: 'application/pdf',
});

const tool = {
  id: 'organize-pdf',
  name: 'Organize PDF',
  description: 'Reorder and rotate the pages of a PDF.',
};

export function CloserStory({
  token,
  look,
  chosen = [],
  turns = [],
}: {
  token: string;
  /** The place looked at, from 1. */
  look: number;
  /** Places chosen at the start, from 1. */
  chosen?: readonly number[];
  /** Places turned right at the start, from 1. */
  turns?: readonly number[];
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, { items: [sample(token)] });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host look={look} chosen={chosen} turns={turns} />
    </MemoryRouter>
  );
}

function Host({
  look,
  chosen,
  turns,
}: {
  look: number;
  chosen: readonly number[];
  turns: readonly number[];
}) {
  const documents = useDocuments({ single: true });
  const ready = readyDocs(documents.docs);
  const ids = ready.map((doc) => `${doc.info.id}@${doc.info.version}`).join();
  const pages = useMemo<BoardPage[]>(
    () =>
      ready.flatMap((doc) =>
        doc.info.pages.map((page, i) => ({
          key: `${doc.key}-${i}`,
          doc: doc.info.id,
          page: i,
          turn: 0 as const,
          size: [page.width, page.height] as [number, number],
        })),
      ),
    // Made again only when the file opens or opens again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids],
  );
  const [history, setHistory] = useState<BoardHistory>(() =>
    historyOf(boardOf([])),
  );
  const [looking, setLooking] = useState<string | null>(null);
  const picked = chosen.join();
  const turned = turns.join();
  useEffect(() => {
    if (pages.length === 0) return;
    let board = selectPlaces(
      boardOf(pages),
      picked ? picked.split(',').map(Number) : [],
    );
    const keys = turned
      ? turned.split(',').flatMap((at) => pages[Number(at) - 1]?.key ?? [])
      : [];
    if (keys.length > 0) board = apply(board, { do: 'turn', keys, by: 90 });
    setHistory(historyOf(board));
    setLooking(pages[look - 1]?.key ?? null);
  }, [pages, picked, turned, look]);
  const [height, setHeight] = useThumbHeight();
  const board = history.now;
  const first = ready[0]?.name.replace(/\.pdf$/i, '') ?? 'PDF';
  const onBoard = useCallback(
    (next: typeof board) => setHistory((now) => withBoard(now, next)),
    [],
  );
  const onCommand = useCallback(
    (command: BoardCommand) => setHistory((now) => run(now, command)),
    [],
  );

  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        zoom={<SizeSlider height={height} onHeight={setHeight} />}
        history={{
          undo: history.past.length > 0 ? undoTitle(history) : null,
          redo: history.future.length > 0 ? redoTitle(history) : null,
          onUndo: () => setHistory(undo),
          onRedo: () => setHistory(redo),
        }}
        work={
          <div className="relative h-full">
            <Board
              board={board}
              docs={documents.infos}
              height={height}
              onHeight={setHeight}
              onBoard={onBoard}
              onCommand={onCommand}
              onUndo={() => setHistory(undo)}
              onRedo={() => setHistory(redo)}
              onLook={setLooking}
              label={`Pages of ${first}`}
            />
            {looking && (
              <Closer
                board={board}
                docs={documents.infos}
                look={looking}
                onLook={setLooking}
                onBoard={onBoard}
                onCommand={onCommand}
                onUndo={() => setHistory(undo)}
                onRedo={() => setHistory(redo)}
              />
            )}
          </div>
        }
        main={
          <MainButton
            label={`Save ${counted(board.pages.length, 'Page')}`}
            reason={board.pages.length === 0 ? 'There are no pages.' : ''}
            onPress={() => {}}
          />
        }
      />
    </div>
  );
}

export default function CloserLease() {
  return <CloserStory token="text-12" look={3} chosen={[5]} />;
}
