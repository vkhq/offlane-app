// Organize PDF's page as the app draws it, put together here from the same
// parts, as the tool's own page.tsx reaches them through the app's list of
// tools, which only the app's bundle can build. Keep the two alike: the
// page below is page.tsx with its imports pointed at the parts directly.
// Lease.pdf's twelve pages; organize-several adds Three Pages.pdf, tinted;
// organize-changed turns and moves a page first and chooses two, so Save
// can be pressed and the panel has a choice to act on.

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  type Board as BoardState,
  type BoardCommand,
  type BoardPage,
  apply,
  commandHeard,
} from '../../../src/shared/pdf/board';
import { leavesNone } from '../../../src/shared/pdf/boardMenu';
import { counted, readyDocs } from '../../../src/shared/pdf/desk';
import {
  type Which,
  selectAll,
  selectNone,
  selectWhich,
  targetsOf,
} from '../../../src/shared/pdf/select';
import { MemoryRouter } from 'react-router-dom';

import {
  Files,
  RotateCcw,
  RotateCw,
  Trash,
} from '../../../src/renderer/components/icons';
import {
  Board,
  SizeSlider,
  useThumbHeight,
} from '../../../src/renderer/pdf/board/Board';
import { MoveTo } from '../../../src/renderer/pdf/board/MoveTo';
import { Closer } from '../../../src/renderer/pdf/desk/Closer';
import { Desk, type DeskMore } from '../../../src/renderer/pdf/desk/Desk';
import {
  MainButton,
  PanelSection,
  SaveAs,
} from '../../../src/renderer/pdf/desk/Panel';
import { Strip } from '../../../src/renderer/pdf/desk/Strip';
import {
  useDeskBoard,
  useDeskRun,
} from '../../../src/renderer/pdf/desk/useDeskRun';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab, useTabState } from '../../../src/renderer/tabState';
import * as styles from '../../../src/renderer/toolkit/styles';
import type { ToolJob } from '../../../src/shared/tools';
import {
  CANT_SAVE,
  type OpenFile,
  filesUsed,
  nameFor,
  runOf,
  saveReason,
  stemOf,
  tintsOf,
} from '../../../src/tools/pdf/organize-pdf/work';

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

function OrganizePdfPage() {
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
        <p className="text-[12px] text-ink-faint">
          Click a page to select it, or drag pages to move them.
        </p>
      )}
    </PanelSection>
  );
}

const tool = {
  id: 'organize-pdf',
  name: 'Organize PDF',
  description: 'Reorder and rotate the pages of a PDF.',
};

/** A sample as the page holds a file kept with a session: by its token. */
const sample = (token: string, name: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name,
  size: 0,
  type: 'application/pdf',
});

/** window.tools and History's store as the bench has them: a run is said
 *  to be done a moment after it starts, as the queue would tell the page. */
function installTools() {
  const listeners = new Set<(job: ToolJob) => void>();
  let next = 0;
  const tools = {
    connected: () => Promise.resolve([tool.id]),
    list: () => Promise.resolve([]),
    onJob: (listener: (job: ToolJob) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onJobRemoved: () => () => {},
    run: (toolId: string) => {
      const job: ToolJob = {
        id: `bench-job-${++next}`,
        toolId,
        input: 'Lease.pdf',
        status: 'running',
        progress: 0,
        outputs: [],
        createdAt: Date.now(),
      };
      setTimeout(() => {
        for (const listener of listeners)
          listener({
            ...job,
            status: 'done',
            progress: 100,
            outputs: ['Lease-organized.pdf'],
          });
      }, 50);
      return Promise.resolve([job]);
    },
    cancel: () => Promise.resolve(),
    reveal: () => Promise.resolve(),
    open: () => Promise.resolve(),
  };
  const sessions = {
    save: (session: { id: string }) => Promise.resolve(session),
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(null),
    preview: () => Promise.resolve({ thumbnail: null, duration: null }),
    onChanged: () => () => {},
  };
  Object.assign(window, { tools, sessions });
}

export function OrganizeStory({
  several = false,
  changed = false,
}: {
  several?: boolean;
  changed?: boolean;
}) {
  useState(() => {
    installTools();
    seedTab('', `/${tool.id}`, {
      items: [
        sample('text-12', 'Lease.pdf'),
        ...(several ? [sample('text-3', 'Three Pages.pdf')] : []),
      ],
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <OrganizePdfPage />
      {changed && <Changes />}
    </MemoryRouter>
  );
}

export default function Story() {
  return <OrganizeStory />;
}

/** Nothing drawn: changes made once on the Board, through the keys a
 *  person would press on it. */
function Changes() {
  useEffect(() => {
    // The second page turned right and moved one place on, then the fourth
    // and fifth chosen: one key at a time, each after the Board has drawn
    // the last.
    const keys: [string, KeyboardEventInit?][] = [
      ['ArrowRight'],
      ['ArrowRight'],
      ['r'],
      ['ArrowRight', { altKey: true }],
      ['ArrowRight'],
      [' '],
      ['ArrowRight', { shiftKey: true }],
    ];
    const timer = setInterval(() => {
      const list = document.querySelector<HTMLElement>('[role=listbox]');
      if (!list) return;
      const next = keys.shift();
      if (!next) return clearInterval(timer);
      list.focus();
      list.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: next[0],
          bubbles: true,
          ...next[1],
        }),
      );
    }, 120);
    return () => clearInterval(timer);
  }, []);
  return null;
}
