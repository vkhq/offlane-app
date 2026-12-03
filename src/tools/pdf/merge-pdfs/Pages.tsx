// Merge PDFs' Pages: every page of every file on one Board, tinted by the
// file it comes from, to be moved across files, turned, duplicated,
// removed, and given blank pages between. The panel names each file beside
// its tint, so the tints are never all that tells them apart, and says how
// many of its pages are on the Board.
//
// The Board itself is the screen's (see Screen.tsx), as it is kept with the
// tab and goes back to Files from there; here is what Pages shows of it.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import {
  type Board as BoardState,
  type BoardCommand,
  type BoardPage,
  apply,
  commandHeard,
} from 'offlane-core/shared/pdf/board';
import { leavesNone } from '../../../shared/pdf/boardMenu';
import { counted } from 'offlane-core/shared/pdf/desk';
import {
  type Which,
  selectAll,
  selectNone,
  selectWhich,
  targetsOf,
} from '../../../shared/pdf/select';
import {
  BOARD_TINTS,
  Board,
  Closer,
  type DeskBoard,
  type DeskHistory,
  type DeskMore,
  type Documents,
  Files,
  MoveTo,
  PanelSection,
  RotateCcw,
  RotateCw,
  SizeSlider,
  Trash,
  formatBytes,
  styles,
  useThumbHeight,
} from '../../pdfParts';
import { type MergeFile, stemOf } from 'offlane-core/tools/pdf/merge-pdfs/work';

/** The Select lines of the bar's More menu. */
const SELECT: DeskMore['lines'] = [
  { id: 'all', label: 'Select All' },
  { id: 'none', label: 'Select None' },
  null,
  { id: 'odd', label: 'Select Odd Pages' },
  { id: 'even', label: 'Select Even Pages' },
  { id: 'landscape', label: 'Select Landscape Pages' },
  { id: 'portrait', label: 'Select Portrait Pages' },
];

/** How long after a change from the panel a screen reader is told of it,
 *  as the Board waits after its own. */
const HEARD_AFTER = 100;

/** What Pages puts in the Desk: its size control, Undo and Redo, the More
 *  menu's lines, the Board, the panel's part, and Move To… when open. */
export interface MergePagesView {
  zoom: ReactNode;
  history: DeskHistory | undefined;
  more: DeskMore | undefined;
  work: ReactNode;
  panel: ReactNode;
  dialog: ReactNode;
}

export function useMergePages({
  documents,
  board,
  files,
  tints,
  bytes,
}: {
  documents: Documents;
  board: DeskBoard;
  /** The open files, in the Desk's order. */
  files: readonly MergeFile[];
  tints: ReadonlyMap<string, number>;
  /** About how big the merge will be. */
  bytes: number;
}): MergePagesView {
  const [height, setHeight] = useThumbHeight();
  const [looking, setLooking] = useState<string | null>(null);
  const [moving, setMoving] = useState<string[] | null>(null);
  const [heard, setHeard] = useState('');

  // Told a moment after a change made from the panel, as the Board tells
  // its own.
  const hearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hearTimer.current), []);
  const latest = useRef(board.history?.now);
  latest.current = board.history?.now;
  const command = (change: BoardCommand) => {
    const before = latest.current;
    if (!before) return;
    const after = apply(before, change);
    if (after === before) return;
    board.command(change);
    clearTimeout(hearTimer.current);
    const words = commandHeard(change, before, after);
    hearTimer.current = setTimeout(() => setHeard(words), HEARD_AFTER);
  };

  const now = board.history?.now;
  // A page looked at closely, or pages being moved, that are no longer on
  // the Board (undone, or their file closed) close what showed them.
  const keys = new Set(now?.pages.map(({ key }) => key));
  const lookingAt = looking !== null && keys.has(looking) ? looking : null;
  const movingNow = moving?.filter((key) => keys.has(key)) ?? [];

  const more: DeskMore | undefined = now && {
    lines: SELECT,
    onChoose: (id) => {
      const current = latest.current;
      if (!current) return;
      if (id === 'all') board.setBoard(selectAll(current));
      else if (id === 'none') board.setBoard(selectNone(current));
      else board.setBoard(selectWhich(current, id as Which));
    },
  };

  return {
    zoom: <SizeSlider height={height} onHeight={setHeight} />,
    history: board.bar,
    more,
    work: now && (
      <div className="relative h-full">
        <Board
          board={now}
          docs={documents.infos}
          height={height}
          onHeight={setHeight}
          onBoard={board.setBoard}
          onCommand={board.command}
          onUndo={() => board.bar?.onUndo()}
          onRedo={() => board.bar?.onRedo()}
          onLook={setLooking}
          tints={tints}
          label={`Pages of ${counted(files.length, 'PDF')}`}
        />
        {lookingAt && (
          <Closer
            board={now}
            docs={documents.infos}
            look={lookingAt}
            onLook={setLooking}
            onBoard={board.setBoard}
            onCommand={board.command}
            onUndo={() => board.bar?.onUndo()}
            onRedo={() => board.bar?.onRedo()}
          />
        )}
      </div>
    ),
    panel: now && (
      <>
        <FromFiles
          pages={now.pages}
          files={files}
          tints={tints}
          bytes={bytes}
        />
        <Selected board={now} onCommand={command} onMoveTo={setMoving} />
        <div role="status" aria-live="polite" className="sr-only">
          {heard}
        </div>
      </>
    ),
    dialog: now && movingNow.length > 0 && (
      <MoveTo
        board={now}
        keys={movingNow}
        onCommand={command}
        onClose={() => setMoving(null)}
      />
    ),
  };
}

/** Each file by its tint and name, with how many of its pages are on the
 *  Board. */
function FromFiles({
  pages,
  files,
  tints,
  bytes,
}: {
  pages: readonly BoardPage[];
  files: readonly MergeFile[];
  tints: ReadonlyMap<string, number>;
  bytes: number;
}) {
  const counts = new Map<string | null, number>();
  for (const { doc } of pages) counts.set(doc, (counts.get(doc) ?? 0) + 1);
  const blank = counts.get(null) ?? 0;
  return (
    <PanelSection title="Files">
      <p className="text-[13px] text-ink">
        {`${counted(files.length, 'PDF')} · ${counted(pages.length, 'page')}`}
      </p>
      <p className="text-[12px] text-ink-soft">About {formatBytes(bytes)}</p>
      <ul className="flex flex-col gap-1.5">
        {files.map((file) => {
          const tint = tints.get(file.id) ?? 0;
          const used = counts.get(file.id) ?? 0;
          return (
            <li key={file.key} className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className={`h-3 w-1.5 shrink-0 rounded-full ${BOARD_TINTS[tint % BOARD_TINTS.length]}`}
              />
              <span
                className="min-w-0 flex-1 truncate text-[13px] text-ink"
                title={file.name}
              >
                {stemOf(file.name)}
              </span>
              <span className="shrink-0 text-[12px] text-ink-soft tabular-nums">
                {used === file.pages.length
                  ? counted(used, 'page')
                  : `${used} of ${file.pages.length}`}
              </span>
            </li>
          );
        })}
      </ul>
      {blank > 0 && (
        <p className="text-[12px] text-ink-soft">
          {`and ${counted(blank, 'blank page')}`}
        </p>
      )}
    </PanelSection>
  );
}

/** What is selected, and what can be done to it: turn, duplicate, remove
 *  and Move To…. With nothing selected, they act on the page with the
 *  focus, as the Board's keys do. */
function Selected({
  board,
  onCommand,
  onMoveTo,
}: {
  board: BoardState;
  onCommand: (command: BoardCommand) => void;
  onMoveTo: (keys: string[]) => void;
}) {
  const keys = targetsOf(board);
  const chosen = board.selected.length;
  const none = keys.length === 0;
  const lastOnes = !none && leavesNone(board, { do: 'remove', keys });
  const buttons: {
    title: string;
    Icon: typeof RotateCw;
    command: BoardCommand;
    off?: boolean;
  }[] = [
    {
      title: 'Turn Left',
      Icon: RotateCcw,
      command: { do: 'turn', keys, by: -90 },
    },
    {
      title: 'Turn Right',
      Icon: RotateCw,
      command: { do: 'turn', keys, by: 90 },
    },
    {
      title:
        keys.length > 1 ? `Duplicate ${keys.length} Pages` : 'Duplicate Page',
      Icon: Files,
      command: { do: 'duplicate', keys },
    },
    {
      title: keys.length > 1 ? `Remove ${keys.length} Pages` : 'Remove Page',
      Icon: Trash,
      command: { do: 'remove', keys },
      off: lastOnes,
    },
  ];
  return (
    <PanelSection title="Pages">
      <p className="text-[13px] text-ink">
        {chosen > 0
          ? `${chosen} selected`
          : none
            ? 'None selected'
            : 'The page with the focus'}
      </p>
      <div className="flex items-center gap-1">
        {buttons.map(({ title, Icon, command, off }) => (
          <button
            key={title}
            type="button"
            title={title}
            aria-label={title}
            disabled={none || off}
            onClick={() => onCommand(command)}
            className={`${styles.iconButton} disabled:cursor-default disabled:text-ink-faint/60 disabled:hover:bg-transparent`}
          >
            <Icon size={15} />
          </button>
        ))}
      </div>
      <div>
        <button
          type="button"
          disabled={none}
          onClick={() => onMoveTo(keys)}
          className={`${styles.smallButton} disabled:cursor-default disabled:text-ink-faint`}
        >
          Move To…
        </button>
      </div>
      {lastOnes && (
        <p className="text-[12px] text-ink-soft">
          A PDF needs at least one page.
        </p>
      )}
      {none && (
        <p className="text-[12px] text-ink-soft">
          Drag pages to move them, across files too.
        </p>
      )}
    </PanelSection>
  );
}
