// The Desk: the frame every PDF tool's screen sits in, in place of the
// panning canvas other tools have. Empty, it is the drop zone every tool
// starts with. Given files, it is a bar across the top (the file, its
// facts, the page size, Undo and Redo, Add Files, More), the tool's work
// in the middle (a Board, a Viewer, a Sheet), its panel on the right with
// the one main button, and, after a run, a strip along the bottom.
//
// The Desk owns what every PDF tool has in common: opening the files,
// asking for a password, saying what is wrong with one, and noticing that
// one changed on disk. The tool gives what is its own: the work, the
// panel's settings and the main button.
//
// In a narrow window the panel is drawn out over the work from the bar,
// and the main button moves to the foot of the work, so it is always on
// screen.
//
// Around its edges it behaves as every tool's page does: files dropped
// anywhere on it, pasted with ⌘V or given by the launcher come in as they
// would there, and the app's ⌘Z undoes on the Board unless a field has the
// focus, where it undoes the typing.

import {
  type ComponentType,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { refusalNote, splitByKind } from '../../../shared/acceptFiles';
import type { FileKind } from 'offlane-core/shared/fileKinds';
import {
  type DeskDoc,
  deskNotices,
  deskTitle,
  factsLine,
  failedWords,
  panelMode,
  readyDocs,
} from 'offlane-core/shared/pdf/desk';
import { deskTakes } from '../../../shared/pdf/deskRun';
import {
  ChevronDown,
  CircleAlert,
  Ellipsis,
  FileImage,
  FilePdf,
  Info,
  Plus,
  Redo2,
  SlidersHorizontal,
  Undo2,
  X,
} from '../../components/icons';
import { formatBytes } from '../../downloads';
import { OpenSeededContext, useTabState, useTabView } from '../../tabState';
import { DropZone, type Item, nameOf } from '../../toolkit/DropZone';
import { type DropInput, dropImages, dropPdfs } from '../../toolkit/inputs';
import { OVERLAYS } from '../../toolkit/runKeys';
import { iconButton, smallButton } from '../../toolkit/styles';
import type { Tool } from '../../toolkit/types';
import { isTextField, usePageInput } from '../../toolkit/usePageInput';
import { DeskContext, type DeskShared, type NextTool } from './context';
import { LockedCard } from './LockedCard';
import type { DeskItem, Documents } from './useDocuments';

/** What a Desk takes: PDFs, or for a tool that makes one of them, pictures. */
export type DeskKind = 'pdf' | 'image';

/** The drop zone's input for each kind. */
const inputs: Record<DeskKind, DropInput> = {
  pdf: dropPdfs(),
  image: dropImages(),
};

/** Something is over the Desk, so files given aren't added: a dialog, a
 *  menu, a list open. The Board is a list too, but it is the work. */
const overlaid = () =>
  [...document.querySelectorAll(OVERLAYS)].some(
    (found) => found.getAttribute('aria-multiselectable') !== 'true',
  );

type MenuLine = { id: string; label: string; enabled?: boolean } | null;

/** Undo and Redo in the bar, with what each would undo or redo. */
export interface DeskHistory {
  /** "Undo Move 3 Pages", or null when there is nothing to undo. */
  undo: string | null;
  redo: string | null;
  onUndo: () => void;
  onRedo: () => void;
}

/** The tool's own lines in the bar's More menu. */
export interface DeskMore {
  lines: MenuLine[];
  onChoose: (id: string) => void;
}

/** How the files the Desk refused are said, with where else they could
 *  go: the app gives its own, which knows every tool. */
export type RefusalView = ComponentType<{
  note: string;
  files: Item[];
  toolId: string;
}>;

export interface DeskProps {
  tool: Pick<Tool, 'id' | 'name' | 'description'>;
  documents: Documents;
  /** The tool's work, drawn once a file is open: given the open files. */
  work: ReactNode;
  /** The panel's settings, over the main button. */
  panel?: ReactNode;
  /** The main button (MainButton). */
  main?: ReactNode;
  /** Takes several files at once (Merge); others take one. */
  several?: boolean;
  /** The work shows every file itself, each on a card of its own, those
   *  locked or that couldn't be opened too: they aren't put in a row
   *  above it, and the work is there from the first file. */
  cards?: boolean;
  /** What it takes: PDFs, unless told. */
  kind?: DeskKind;
  /** The page size control for the work, in the bar. */
  zoom?: ReactNode;
  history?: DeskHistory;
  more?: DeskMore;
  /** Along the bottom after a run. */
  strip?: ReactNode;
  /** What is here is kept as it is (work not yet saved, or a run under
   *  way): a file given to a one-file Desk is offered a tab of its own
   *  instead of taking this one's place. */
  holding?: boolean;
  /** The tool asks for the passwords of locked files itself, with one
   *  field for all of them (Remove Password): a locked file waits in its
   *  work rather than in a card of its own, and doesn't hold back the main
   *  button, which unlocks it. */
  takesLocked?: boolean;
  Refusal?: RefusalView;
  /** The tools that take files of a kind, for What's Next?. */
  nextTools?: (kind: FileKind) => NextTool[];
}

/** Whether the window is narrow enough that the panel is a drawer;
 *  followed as the window is resized. */
function usePanelMode(): 'side' | 'drawer' {
  const [mode, setMode] = useState(() => panelMode(window.innerWidth));
  useEffect(() => {
    const onResize = () => setMode(panelMode(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return mode;
}

/** Shows a native menu, as the app's tabs and pages have; none on the
 *  bench or in a plain browser, which have no bridge. */
function showMenu(lines: MenuLine[], onChoose: (id: string) => void) {
  window.app
    ?.contextMenu(lines)
    .then((choice) => {
      if (choice) onChoose(choice);
    })
    .catch((error: unknown) =>
      console.warn('The menu could not be shown:', error),
    );
}

export function Desk({
  tool,
  documents,
  work,
  panel,
  main,
  several = false,
  cards = false,
  kind = 'pdf',
  zoom,
  history,
  more,
  strip,
  holding = false,
  takesLocked = false,
  Refusal,
  nextTools = () => [],
}: DeskProps) {
  const { docs } = documents;
  const mode = usePanelMode();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [refusal, setRefusal] = useState<{
    note: string;
    files: Item[];
  } | null>(null);
  // Said of files given in place of the ones here: the page starts over
  // with them, and says it as it shows again.
  const carried = useTabView<string>('notice');
  const [notice, setNotice] = useState(() => carried.read() ?? '');
  useEffect(() => carried.write(''), [carried]);
  /** Files given while what is here is kept: offered a tab of their own. */
  const [offer, setOffer] = useState<Item[] | null>(null);
  const openSeeded = useContext(OpenSeededContext);

  // Files chosen with the picker: added, or put in place of one.
  const picker = useRef<HTMLInputElement>(null);
  const choosing = useRef<{ replace: string | null }>({ replace: null });
  const choose = (replace: string | null) => {
    choosing.current = { replace };
    picker.current?.click();
  };

  const give = (given: Item[], leftOut = '') => {
    if (
      deskTakes({ several, open: docs.length > 0, holding }) === 'offer' &&
      given.length > 0
    ) {
      setRefusal(null);
      setOffer(given);
      if (leftOut) setNotice(leftOut);
      return;
    }
    setOffer(null);
    const { refused, added } = documents.add(given);
    const say = (words: string) => {
      setNotice(words);
      if (!several && docs.length > 0 && added > 0) carried.write(words);
    };
    if (refused.length === 0) {
      setRefusal(null);
      say(leftOut);
      return;
    }
    const note = refusalNote(
      tool.name,
      [kind],
      refused.flatMap((item) => nameOf(item) ?? []),
      added,
    );
    if (added > 0) {
      setRefusal(null);
      say(note);
    } else setRefusal({ note, files: refused });
  };

  const chosen = (files: File[]) => {
    const { replace } = choosing.current;
    choosing.current = { replace: null };
    if (files.length === 0) return;
    if (replace !== null) {
      const [file] = files;
      const { refused } = splitByKind([file], (each) => each.name, [kind]);
      if (refused.length > 0) {
        setNotice(refusalNote(tool.name, [kind], [file.name], 0));
        return;
      }
      setNotice('');
      documents.replace(replace, file);
      return;
    }
    give(files);
  };

  // A drop anywhere on the page, or ⌘V outside a field, gives files as the
  // drop zone does; a file a one-file Desk is holding on to isn't replaced.
  usePageInput({
    files: true,
    links: false,
    overlay: overlaid,
    onItems: (items, note) => give(items, note),
    onLink: () => {},
    onNotice: setNotice,
  });

  // Files the launcher (or another tool) opened this page with are checked
  // as given ones are, once, as it opens: those of another kind are taken
  // out and said, with where they could go instead. A session opened again
  // from History isn't checked: what it worked on stays.
  const [opened, setOpened] = useTabState('opened', false);
  useEffect(() => {
    if (!opened) return;
    setOpened(false);
    const { accepted, refused } = splitByKind<DeskItem>(
      [...documents.items],
      (item) => item.name,
      [kind],
    );
    // A one-file Desk keeps the first; the others are offered a tab of
    // their own.
    const extra = several ? [] : accepted.slice(1);
    if (refused.length > 0 || extra.length > 0) {
      documents.keepOnly(several ? accepted : accepted.slice(0, 1));
    }
    if (extra.length > 0) setOffer(extra);
    if (refused.length === 0) return;
    const note = refusalNote(
      tool.name,
      [kind],
      refused.map((item) => item.name),
      accepted.length,
    );
    if (accepted.length > 0) setNotice(note);
    else setRefusal({ note, files: refused });
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, setOpened]);

  // ⌘Z and ⇧⌘Z undo and redo on the Board wherever the focus is on the
  // page, but in a field, which undoes its own typing, or under a dialog
  // or menu. The Board takes them itself when it has the focus.
  const undoing = useRef(history);
  undoing.current = docs.length > 0 ? history : undefined;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.metaKey) return;
      if (event.altKey || event.ctrlKey || event.key.toLowerCase() !== 'z')
        return;
      if (isTextField(event.target) || overlaid()) return;
      const bar = undoing.current;
      if (!bar) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) {
        if (bar.redo !== null) bar.onRedo();
      } else if (bar.undo !== null) bar.onUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Coming back to the window, the files are looked at again: one changed
  // or moved meanwhile says so before anything is saved from it.
  const check = useRef(documents.check);
  check.current = documents.check;
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible')
        check.current().catch(() => {});
    };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  // The drawer closes with Esc, and when the window grows wide enough for
  // the panel to sit beside the work.
  useEffect(() => {
    if (mode === 'side') setDrawerOpen(false);
  }, [mode]);

  const shared: DeskShared = {
    toolId: tool.id,
    documents,
    kind,
    mode,
    takesLocked,
    onSplit: () =>
      openSeeded('/split-pdf', {
        items: [...documents.items],
        opened: true,
      }),
    choose,
    nextTools,
  };

  /** Files given while what is here is kept: a tab of their own. */
  const offerRow = offer && (
    <NoticeRow
      words={
        offer.length === 1
          ? `“${nameOf(offer[0]) ?? 'That file'}” wasn’t added, so what is here stays as it is.`
          : `These ${offer.length} weren’t added, so what is here stays as it is.`
      }
      quiet
      action={{
        title: 'Open in New Tab',
        run: () => {
          setOffer(null);
          openSeeded(`/${tool.id}`, { items: offer, opened: true });
        },
      }}
      onDismiss={() => setOffer(null)}
    />
  );

  const input = (
    <input
      ref={picker}
      type="file"
      hidden
      multiple={several}
      accept={inputs[kind].accept}
      onChange={(event) => {
        chosen([...(event.target.files ?? [])]);
        event.target.value = '';
      }}
    />
  );

  if (docs.length === 0) {
    return (
      <main className="relative flex min-w-0 flex-1 flex-col overflow-y-auto bg-canvas">
        {input}
        <div className="m-auto flex w-132 max-w-[calc(100%-32px)] flex-col py-10">
          <div className="pb-6 text-center">
            <h1 className="font-serif text-[26px] leading-tight font-bold">
              {tool.name}
            </h1>
            <p className="pt-1 text-[13px] text-ink-soft">{tool.description}</p>
          </div>
          <DropZone
            input={inputs[kind]}
            items={[]}
            single={!several}
            pageDrops
            onItemsChange={(items) => give(items)}
            onNotice={setNotice}
          />
          <p className="pt-3 text-center text-[12px] text-ink-soft">
            Nothing leaves this Mac.
          </p>
          {(refusal || notice) && (
            <div className="pt-4">
              {refusal && Refusal ? (
                <Refusal
                  note={refusal.note}
                  files={refusal.files}
                  toolId={tool.id}
                />
              ) : (
                <p role="status" className="px-1 text-xs text-ink-soft">
                  {refusal?.note ?? notice}
                </p>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  const ready = readyDocs(docs);
  // A tool whose files are cards of their own shows none waiting above.
  const waiting = cards
    ? []
    : docs.filter(
        (doc): doc is Extract<DeskDoc, { state: 'locked' | 'failed' }> =>
          (doc.state === 'locked' && !takesLocked) || doc.state === 'failed',
      );
  // The work is drawn once a file is open, for a tool whose files are
  // cards, or, for a tool that unlocks files itself, while one waits for
  // its password.
  const working =
    ready.length > 0 ||
    Boolean(cards) ||
    (takesLocked && docs.some((doc) => doc.state === 'locked'));
  const notices = deskNotices(docs, dismissed);
  // One file, waiting for its password or failed: it takes the place of
  // its first page, in the middle. With others, each waits in a row above
  // the pages of those that opened.
  const alone = docs.length === 1 && waiting.length === 1;
  const hasPanel = Boolean(panel || main);
  const drawer = mode === 'drawer';

  // Main can show a PDF it opened in the Finder; a picture it never opened.
  const revealable = (doc: DeskDoc) =>
    kind === 'pdf' && (doc.state === 'ready' || doc.state === 'locked');
  const fileMenu = () => {
    const lines: MenuLine[] =
      docs.length === 1
        ? [
            {
              id: `reveal:${docs[0].key}`,
              label: 'Show in Finder',
              enabled: revealable(docs[0]),
            },
            { id: `replace:${docs[0].key}`, label: 'Replace…' },
            null,
            { id: `close:${docs[0].key}`, label: 'Close' },
          ]
        : [
            ...docs.slice(0, 20).map((doc) => ({
              id: `reveal:${doc.key}`,
              label: `Show “${doc.name}” in Finder`,
              enabled: revealable(doc),
            })),
            null,
            { id: 'close-all', label: 'Close All' },
          ];
    showMenu(lines, (choice) => {
      const [what, key] = splitChoice(choice);
      if (what === 'reveal') documents.reveal(key);
      else if (what === 'replace') choose(key);
      else if (what === 'close') documents.close(key);
      else if (what === 'close-all') documents.closeAll();
    });
  };

  return (
    <DeskContext value={shared}>
      <main
        className="relative flex min-w-0 flex-1 flex-col bg-group"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && drawerOpen) {
            event.preventDefault();
            setDrawerOpen(false);
          }
        }}
      >
        {input}
        <Bar
          docs={docs}
          kind={kind}
          onFileMenu={fileMenu}
          zoom={ready.length > 0 ? zoom : undefined}
          history={ready.length > 0 ? history : undefined}
          onAdd={several ? () => choose(null) : undefined}
          more={ready.length > 0 ? more : undefined}
          drawer={drawer && hasPanel}
          drawerOpen={drawerOpen}
          onDrawer={() => setDrawerOpen((open) => !open)}
        />
        <div className="relative flex min-h-0 flex-1">
          <section
            aria-label="Pages"
            className="relative flex min-w-0 flex-1 flex-col"
          >
            {(notices.length > 0 || notice || offer) && (
              <div className="flex shrink-0 flex-col gap-px border-b border-line">
                {offerRow}
                {notice && (
                  <NoticeRow
                    words={notice}
                    onDismiss={() => setNotice('')}
                    quiet
                  />
                )}
                {notices.map((each) => (
                  <NoticeRow
                    key={each.id}
                    words={each.words}
                    quiet={each.dismissible}
                    action={
                      each.action && {
                        title: each.action.title,
                        run: () =>
                          each.action?.does === 'reload'
                            ? void documents.reload(each.key)
                            : choose(each.key),
                      }
                    }
                    onDismiss={
                      each.dismissible
                        ? () => setDismissed((now) => new Set(now).add(each.id))
                        : undefined
                    }
                  />
                ))}
              </div>
            )}
            {waiting.length > 0 && (
              <div
                className={`flex shrink-0 gap-3 overflow-x-auto ${
                  alone
                    ? 'min-h-0 flex-1 items-center justify-center p-6'
                    : `items-start px-6 py-4 ${
                        working ? 'border-b border-line' : ''
                      }`
                }`}
              >
                {waiting.map((doc) =>
                  doc.state === 'locked' ? (
                    <LockedCard
                      key={doc.key}
                      doc={doc}
                      compact={!alone}
                      first={doc === waiting[0]}
                      onUnlock={(password) =>
                        documents.unlock(doc.key, password)
                      }
                      onRemove={
                        docs.length > 1
                          ? () => documents.close(doc.key)
                          : undefined
                      }
                    />
                  ) : (
                    <FailedCard
                      key={doc.key}
                      doc={doc}
                      compact={!alone}
                      onChoose={() => choose(doc.key)}
                      onRetry={() => documents.retry(doc.key)}
                      onRemove={() => documents.close(doc.key)}
                    />
                  ),
                )}
              </div>
            )}
            {working ? (
              <div className="min-h-0 flex-1">{work}</div>
            ) : (
              docs.some((doc) => doc.state === 'opening') && <Opening />
            )}
            {drawer && main && (
              <div className="z-10 shrink-0 border-t border-line bg-canvas px-4 py-2.5">
                {main}
              </div>
            )}
          </section>
          {hasPanel && !drawer && (
            <aside
              aria-label={tool.name}
              className="flex w-66 shrink-0 flex-col border-l border-line bg-canvas"
            >
              <PanelBody tool={tool} panel={panel} />
              {main && <div className="shrink-0 px-4 pt-2 pb-4">{main}</div>}
            </aside>
          )}
          {hasPanel && drawer && drawerOpen && (
            <aside
              aria-label={tool.name}
              className={`absolute top-0 right-0 z-20 flex w-66 flex-col border-l border-line bg-canvas shadow-popup ${
                main ? 'bottom-14' : 'bottom-0'
              }`}
            >
              <PanelBody
                tool={tool}
                panel={panel}
                onClose={() => setDrawerOpen(false)}
              />
            </aside>
          )}
        </div>
        {strip}
      </main>
    </DeskContext>
  );
}

/** "reveal:<key>" as its two parts. */
const splitChoice = (choice: string): [string, string] => {
  const at = choice.indexOf(':');
  return at < 0 ? [choice, ''] : [choice.slice(0, at), choice.slice(at + 1)];
};

/** The bar across the top: what is open, and what every tool needs. */
function Bar({
  docs,
  kind,
  onFileMenu,
  zoom,
  history,
  onAdd,
  more,
  drawer,
  drawerOpen,
  onDrawer,
}: {
  docs: readonly DeskDoc[];
  kind: DeskKind;
  onFileMenu: () => void;
  zoom?: ReactNode;
  history?: DeskHistory;
  onAdd?: () => void;
  more?: DeskMore;
  drawer: boolean;
  drawerOpen: boolean;
  onDrawer: () => void;
}) {
  const facts = factsLine(docs, formatBytes, kind);
  const title = deskTitle(docs);
  const FileIcon = kind === 'image' ? FileImage : FilePdf;
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas px-3">
      <button
        type="button"
        data-first-control
        onClick={onFileMenu}
        title={title}
        aria-label={`${title}: File Menu`}
        className="flex h-7 min-w-0 shrink items-center gap-1.5 rounded-md px-1.5 hover:bg-ink/5"
      >
        <FileIcon size={15} className="shrink-0 text-ink-soft" />
        <span className="truncate text-[13px] font-semibold">{title}</span>
        <ChevronDown size={12} className="shrink-0 text-ink-faint" />
      </button>
      {facts && (
        <span className="hidden shrink-0 text-[12px] text-ink-soft min-[760px]:inline">
          {facts}
        </span>
      )}
      <span className="min-w-2 flex-1" />
      {zoom}
      {history && (
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            title={history.undo ?? 'Undo'}
            aria-label={history.undo ?? 'Undo'}
            disabled={history.undo === null}
            onClick={history.onUndo}
            className={barButton}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            title={history.redo ?? 'Redo'}
            aria-label={history.redo ?? 'Redo'}
            disabled={history.redo === null}
            onClick={history.onRedo}
            className={barButton}
          >
            <Redo2 size={15} />
          </button>
        </div>
      )}
      {onAdd && (
        // It sits in the toolbar, so it keeps the hover a toolbar button has,
        // which the quiet text button elsewhere doesn't.
        <button
          type="button"
          onClick={onAdd}
          className={`${smallButton} hover:bg-ink/5 hover:text-ink`}
        >
          <Plus size={13} />
          Add Files
        </button>
      )}
      {more && more.lines.length > 0 && (
        <button
          type="button"
          title="More"
          aria-label="More"
          onClick={() => showMenu(more.lines, more.onChoose)}
          className={iconButton}
        >
          <Ellipsis size={15} />
        </button>
      )}
      {drawer && (
        <button
          type="button"
          title={drawerOpen ? 'Hide Settings' : 'Show Settings'}
          aria-label={drawerOpen ? 'Hide Settings' : 'Show Settings'}
          aria-expanded={drawerOpen}
          onClick={onDrawer}
          className={`${iconButton} ${drawerOpen ? 'bg-ink/5 text-ink' : ''}`}
        >
          <SlidersHorizontal size={15} />
        </button>
      )}
    </header>
  );
}

const barButton =
  'grid size-6.5 shrink-0 place-items-center rounded-md text-ink-soft hover:bg-ink/5 hover:text-ink disabled:text-ink-faint/60 disabled:hover:bg-transparent';

/** The panel's settings under the tool's name, scrolling if they must. */
function PanelBody({
  tool,
  panel,
  onClose,
}: {
  tool: Pick<Tool, 'name'>;
  panel?: ReactNode;
  onClose?: () => void;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-1">
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
          {tool.name}
        </h2>
        {onClose && (
          <button
            type="button"
            title="Hide Settings"
            aria-label="Hide Settings"
            onClick={onClose}
            className={iconButton}
          >
            <X size={14} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{panel}</div>
    </>
  );
}

/** One line said above the work, with its button and ✕. */
function NoticeRow({
  words,
  action,
  onDismiss,
  quiet = false,
}: {
  words: string;
  action?: { title: string; run: () => void };
  onDismiss?: () => void;
  /** Said as it is, not as something that needs dealing with. */
  quiet?: boolean;
}) {
  const Icon = quiet ? Info : CircleAlert;
  return (
    <div
      role="status"
      className={`flex min-h-10 items-center gap-2.5 px-4 py-1.5 ${
        quiet ? 'bg-canvas' : 'bg-brand-soft'
      }`}
    >
      <Icon
        size={15}
        className={`shrink-0 ${quiet ? 'text-ink-soft' : 'text-brand-text'}`}
      />
      <p className="min-w-0 flex-1 text-[12px] text-ink">{words}</p>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className="h-6.5 shrink-0 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas"
        >
          {action.title}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          title="Dismiss"
          aria-label="Dismiss"
          onClick={onDismiss}
          className={iconButton}
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

/** A file that couldn't be opened: why, and choosing another. */
function FailedCard({
  doc,
  compact,
  onChoose,
  onRetry,
  onRemove,
}: {
  doc: Extract<DeskDoc, { state: 'failed' }>;
  /** In a row with other files, rather than alone in the middle. */
  compact: boolean;
  onChoose: () => void;
  onRetry: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={doc.name}
      className={`flex shrink-0 rounded-xl bg-canvas shadow-float ${
        compact
          ? 'w-72 items-start gap-3 p-3'
          : 'w-64 flex-col items-center gap-3 px-5 py-6 text-center'
      }`}
    >
      <CircleAlert
        size={compact ? 18 : 22}
        className="shrink-0 text-ink-soft"
      />
      <div
        className={`flex min-w-0 flex-col gap-2 ${compact ? '' : 'items-center'}`}
      >
        <p className="text-[13px] text-ink">
          {failedWords(doc.name, doc.reason)}
        </p>
        <div
          className={`flex flex-wrap gap-1 ${compact ? '' : 'justify-center'}`}
        >
          {doc.reason === 'busy' && (
            <button type="button" onClick={onRetry} className={smallButton}>
              Try Again
            </button>
          )}
          <button
            type="button"
            onClick={onChoose}
            className="h-6.5 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas"
          >
            Choose Another
          </button>
          <button type="button" onClick={onRemove} className={smallButton}>
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

/** Before the first file is open: pages in grey, where they will be. */
function Opening() {
  return (
    <div
      role="status"
      aria-label="Opening"
      className="flex min-h-0 flex-1 flex-wrap content-start gap-6 overflow-hidden p-8"
    >
      {[0, 1, 2, 3].map((place) => (
        <div
          key={place}
          className="aspect-[210/297] h-[140px] rounded-[3px] bg-canvas/70 shadow-float motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
