// The Desk around a Board, as a page tool will use it: Lease.pdf's twelve
// pages, the page size and Undo in the bar, and a panel with a name to
// save as and the main button. The other desk-* stories show its other
// states with other files, through `DeskStory`.

import { useEffect, useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import {
  MainButton,
  PanelSection,
  SaveAs,
} from '../../../src/renderer/pdf/desk/Panel';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import { seedTab } from '../../../src/renderer/tabState';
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
import { counted, readyDocs } from '../../../src/shared/pdf/desk';
import { selectPlaces } from '../../../src/shared/pdf/select';
import type { PdfApi } from '../page/fake';

/** The bench's samples by token, with the names it gives them. */
const names: Record<string, string> = {
  'text-3': 'Three Pages.pdf',
  'text-12': 'Lease.pdf',
  locked: 'Locked.pdf',
  truncated: 'Truncated.pdf',
  'not-pdf': 'Notes.pdf',
  'signed-looking': 'Signed.pdf',
  'mixed-sizes': 'Mixed Sizes.pdf',
};

/** A sample as the page holds a file kept with a session: by its token. */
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

/** Changes how the bench's window.pdf answers, for a story that needs a
 *  file to stay opening, or to have changed on disk. */
function patchPdf(change: (pdf: PdfApi) => Partial<PdfApi>) {
  const pdf = (window as unknown as { pdf: PdfApi }).pdf;
  Object.assign(pdf, change({ ...pdf }));
}

export function DeskStory({
  tokens,
  several = false,
  chosen = [],
  patch,
}: {
  tokens: readonly string[];
  several?: boolean;
  /** How window.pdf should answer differently for this story. */
  patch?: (pdf: PdfApi) => Partial<PdfApi>;
  /** Places chosen at the start, from 1. */
  chosen?: readonly number[];
}) {
  // The files are given as a tool is given them by another: seeded into
  // the tab before its page draws.
  useState(() => {
    if (patch) patchPdf(patch);
    seedTab('', `/${tool.id}`, { items: tokens.map(sample) });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host several={several} chosen={chosen} />
    </MemoryRouter>
  );
}

function Host({
  several,
  chosen,
}: {
  several: boolean;
  chosen: readonly number[];
}) {
  const documents = useDocuments({ single: !several });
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
    // Made again only when the files open or open again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids],
  );
  const [history, setHistory] = useState<BoardHistory>(() =>
    historyOf(boardOf([])),
  );
  const picked = chosen.join();
  useEffect(() => {
    const places = picked ? picked.split(',').map(Number) : [];
    setHistory(historyOf(selectPlaces(boardOf(pages), places)));
  }, [pages, picked]);
  const [height, setHeight] = useThumbHeight();
  const [name, setName] = useState('');
  const board = history.now;
  const first = ready[0]?.name.replace(/\.pdf$/i, '') ?? 'PDF';

  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several={several}
        zoom={<SizeSlider height={height} onHeight={setHeight} />}
        history={{
          undo: history.past.length > 0 ? undoTitle(history) : null,
          redo: history.future.length > 0 ? redoTitle(history) : null,
          onUndo: () => setHistory(undo),
          onRedo: () => setHistory(redo),
        }}
        more={{
          lines: [{ id: 'select-odd', label: 'Select Odd Pages' }],
          onChoose: () => {},
        }}
        work={
          <Board
            board={board}
            docs={documents.infos}
            height={height}
            onHeight={setHeight}
            onBoard={(next) => setHistory((now) => withBoard(now, next))}
            onCommand={(command) => setHistory((now) => run(now, command))}
            onUndo={() => setHistory(undo)}
            onRedo={() => setHistory(redo)}
            label={`Pages of ${first}`}
          />
        }
        panel={
          <>
            <PanelSection title="Selected">
              <p className="text-[13px] text-ink-soft">
                {board.selected.length === 0
                  ? 'No pages selected'
                  : `${counted(board.selected.length, 'page')} selected`}
              </p>
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={`${first}-organized`}
            />
          </>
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

export default function DeskTwelve() {
  return <DeskStory tokens={['text-12']} chosen={[3, 4]} />;
}
