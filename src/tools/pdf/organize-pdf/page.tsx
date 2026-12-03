// Organize PDF: every page of a PDF on a Board, to be moved, turned,
// duplicated, removed, and given blank pages between, then saved as a new
// PDF. Files added put their pages at the end, so pages of several PDFs can
// be organized into one; their pages are then tinted by file. The PDFs
// given are never changed.

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  type Board as BoardState,
  type BoardCommand,
  type BoardPage,
  apply,
  commandHeard,
} from 'offlane-core/shared/pdf/board';
import { leavesNone } from '../../../shared/pdf/boardMenu';
import { counted, readyDocs } from 'offlane-core/shared/pdf/desk';
import {
  type Which,
  selectAll,
  selectNone,
  selectWhich,
  targetsOf,
} from '../../../shared/pdf/select';
import {
  Board,
  Closer,
  Desk,
  type DeskMore,
  Files,
  MainButton,
  MoveTo,
  PanelSection,
  RotateCcw,
  RotateCw,
  SaveAs,
  SizeSlider,
  Strip,
  type ToolPageProps,
  Trash,
  styles,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useTabState,
  useThumbHeight,
} from '../../ui';
import {
  CANT_SAVE,
  type OpenFile,
  filesUsed,
  nameFor,
  runOf,
  saveReason,
  stemOf,
  tintsOf,
} from 'offlane-core/tools/pdf/organize-pdf/work';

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

/** No pages, the same each time, while there is no Board yet. */
const NO_PAGES: readonly BoardPage[] = [];

export default function OrganizePdfPage({ tool }: ToolPageProps) {
  const documents = useDocuments();
  const board = useDeskBoard({ documents });
  const pages = board.history?.now.pages ?? NO_PAGES;
  const count = pages.length;
  const desk = useDeskRun({
    tool,
    documents,
    action: 'Save',
    summary: board.history ? counted(count, 'page') : '',
    unsaved: board.unsaved,
    work: board.work,
    onSaved: board.saved,
  });
  const [height, setHeight] = useThumbHeight();
  const [name, setName] = useTabState('name', '');
  const [looking, setLooking] = useState<string | null>(null);
  const [moving, setMoving] = useState<string[] | null>(null);
  const [heard, setHeard] = useState('');

  const ready = useMemo(() => readyDocs(documents.docs), [documents.docs]);
  const files = useMemo<OpenFile[]>(
    () =>
      ready.map((doc) => ({
        key: doc.key,
        id: doc.info.id,
        pages: doc.info.pages.length,
      })),
    [ready],
  );
  const used = useMemo(() => filesUsed(pages, files), [pages, files]);
  const firstName = ready.find((doc) => doc.key === used[0]?.key)?.name;
  const tints = useMemo(() => tintsOf(files), [files]);
  const reason = useMemo(() => {
    if (!board.history) return '';
    const why = saveReason(pages, files);
    if (why) return why;
    return runOf(pages, files, '') ? '' : CANT_SAVE;
  }, [board.history, pages, files]);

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

  const more: DeskMore = {
    lines: SELECT,
    onChoose: (id) => {
      const now = latest.current;
      if (!now) return;
      if (id === 'all') board.setBoard(selectAll(now));
      else if (id === 'none') board.setBoard(selectNone(now));
      else board.setBoard(selectWhich(now, id as Which));
    },
  };

  const save = async () => {
    const now = latest.current;
    if (!now) return;
    const request = runOf(now.pages, files, name);
    if (!request) return;
    await desk.run({
      keys: request.keys,
      values: request.values,
      password: 'password',
      detail: counted(now.pages.length, 'page'),
    });
  };

  const now = board.history?.now;
  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several
        zoom={<SizeSlider height={height} onHeight={setHeight} />}
        history={board.bar}
        more={now ? more : undefined}
        holding={board.unsaved || desk.working}
        work={
          now && (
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
                label={
                  ready.length === 1
                    ? `Pages of ${stemOf(ready[0].name)}`
                    : `Pages of ${ready.length} PDFs`
                }
              />
              {looking && (
                <Closer
                  board={now}
                  docs={documents.infos}
                  look={looking}
                  onLook={setLooking}
                  onBoard={board.setBoard}
                  onCommand={board.command}
                  onUndo={() => board.bar?.onUndo()}
                  onRedo={() => board.bar?.onRedo()}
                />
              )}
            </div>
          )
        }
        panel={
          now && (
            <>
              <Selected board={now} onCommand={command} onMoveTo={setMoving} />
              <SaveAs
                value={name}
                onChange={setName}
                placeholder={nameFor(firstName)}
              />
              <div role="status" aria-live="polite" className="sr-only">
                {heard}
              </div>
            </>
          )
        }
        main={
          <MainButton
            label={now ? `Save ${counted(count, 'Page')}` : 'Save'}
            reason={reason}
            onPress={save}
          />
        }
        strip={<Strip run={desk} toolId={tool.id} />}
      />
      {now && moving && moving.length > 0 && (
        <MoveTo
          board={now}
          keys={moving}
          onCommand={command}
          onClose={() => setMoving(null)}
        />
      )}
    </div>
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
          Click a page to select it, or drag pages to move them.
        </p>
      )}
    </PanelSection>
  );
}
