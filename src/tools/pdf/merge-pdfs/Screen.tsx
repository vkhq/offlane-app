// Merge PDFs: a card for each PDF given, in the order they go, each with
// the pages it gives (all, unless a range is typed on its card). Cards are
// put in order by dragging, by ⌥ and the arrow keys, or sorted by name or
// date. A locked PDF is unlocked on its card; one that can't be opened says
// why on its own, and is removed or swapped for another before merging.
// The panel says how many pages the new PDF will have and about how big it
// will be, and whether each file gets a bookmark of its own or starts on an
// odd page. The PDFs given are never changed.
//
// Pages shows every page of every file on one Board instead (Pages.tsx), to
// be moved across files. Going there starts from the files' order and
// ranges; coming back puts the Board as order and ranges when it can, and
// asks first when it can't, as the order of files no longer says it.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import {
  type ComponentType,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import {
  type ReadyDoc,
  counted,
  readyDocs,
} from 'offlane-core/shared/pdf/desk';
import {
  type DeskProps,
  type DeskItem,
  FileCards,
  MainButton,
  PanelSection,
  SaveAs,
  Strip,
  type Tool,
  formatBytes,
  styles,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useTabState,
} from '../../pdfParts';
import { useMergePages } from './Pages';
import {
  CANT_SAVE,
  CHECK_RANGES,
  MIXED,
  type MergeFile,
  type SortBy,
  boardBytes,
  boardPagesOf,
  boardReason,
  boardRunOf,
  canSortByDate,
  chosenPages,
  estimateBytes,
  filesOfBoard,
  filesOnBoard,
  keepRange,
  keptOf,
  mergeLabel,
  mergeReason,
  moveFile,
  nameFor,
  nudgeFile,
  orderWith,
  pageCount,
  rangesFor,
  runOf,
  sortFiles,
  tintsOf,
} from 'offlane-core/tools/pdf/merge-pdfs/work';

/** When a file given was last changed, if the page was told: a file kept
 *  with a session isn't. */
const dateOf = (item: DeskItem | undefined) =>
  item instanceof File ? item.lastModified : undefined;

/** What a merge needs of an open file. */
const mergeFileOf = (doc: ReadyDoc): MergeFile => ({
  key: doc.key,
  id: doc.info.id,
  name: doc.name,
  bytes: doc.info.bytes,
  pages: doc.info.pages,
});

/** No pages, the same each time, while there is no Board yet. */
const NO_PAGES: readonly BoardPage[] = [];

export function MergePdfs({
  tool,
  action,
  DeskView,
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description'>;
  /** The verb of its runs: "Merge". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
}) {
  const documents = useDocuments();
  const { docs, items } = documents;
  const [kept, setKept] = useTabState<unknown[]>('ranges', []);
  const [name, setName] = useTabState('name', '');
  const [perFile, setPerFile] = useTabState('perFile', true);
  const [odd, setOddStart] = useTabState('oddStart', false);
  // Choices kept with a session come back as they were saved, so are read
  // as what they should be.
  const oddStart = odd === true;

  // Each file's range, by its place among the files given.
  const given = useMemo(
    () => items.map((item) => ({ name: item.name, size: item.size })),
    [items],
  );
  const ranges = useMemo(() => rangesFor(given, kept), [given, kept]);
  const setRange = (place: number, text: string) =>
    setKept((now) => keepRange(given, now, place, text));

  // The open files, and their ranges, in order.
  const ready = useMemo(() => readyDocs(docs), [docs]);
  const files = useMemo<MergeFile[]>(() => ready.map(mergeFileOf), [ready]);
  const readyRanges = useMemo(
    () => ready.map((doc) => ranges[docs.indexOf(doc)] ?? ''),
    [ready, ranges, docs],
  );
  const allValid = files.every(
    (file, place) => chosenPages(readyRanges[place], file).ok,
  );

  // Files or Pages, kept with the tab. What a tab holds comes back from
  // History, so anything but 'pages' is Files.
  const [shown, setShown] = useTabState<unknown>('shown', 'files');
  const onPages = shown === 'pages';
  const [asking, setAsking] = useState(false);
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) backButton.current?.focus();
  }, [asking]);

  // The Board Pages shows, kept with the tab whichever is shown, so the
  // one History opens again is there. A file's pages go on it as its range
  // names them; a file added while on Pages has none typed, so gives all.
  const rangeOf = useRef<(key: string) => string>(() => '');
  rangeOf.current = (key) =>
    ranges[docs.findIndex((doc) => doc.key === key)] ?? '';
  const board = useDeskBoard({
    documents,
    pagesOf: (key, doc) => boardPagesOf(mergeFileOf(doc), rangeOf.current(key)),
  });
  const boardPages = board.history?.now.pages ?? NO_PAGES;
  const tints = useMemo(() => tintsOf(files), [files]);
  const pages = onPages
    ? boardPages.length
    : pageCount(files, readyRanges, oddStart);
  const bytes = onPages
    ? boardBytes(boardPages, files)
    : estimateBytes(files, readyRanges);
  const pagesView = useMergePages({ documents, board, files, tints, bytes });
  const reason = useMemo(() => {
    if (onPages) {
      if (!board.history) return '';
      const why = boardReason(boardPages, files);
      if (why) return why;
      return boardRunOf(boardPages, files) ? '' : CANT_SAVE;
    }
    const why = mergeReason(files, readyRanges, oddStart);
    if (why) return why;
    return runOf(files, readyRanges, { oddStart }) ? '' : CANT_SAVE;
  }, [onPages, board.history, boardPages, files, readyRanges, oddStart]);
  // The files the merge reads: on Pages, those with pages left on it.
  const reading = onPages ? filesOnBoard(boardPages, files) : null;

  const run = useDeskRun({
    tool,
    documents,
    action,
    summary: docs.length > 0 ? counted(docs.length, 'PDF') : '',
    unsaved: onPages && board.unsaved,
    work: onPages ? board.work : null,
    onSaved: board.saved,
  });

  const order = () => docs.map((doc) => doc.key);
  const reorder = (next: readonly string[]) => documents.order?.(next);
  const sortable = docs.map((doc, place) => ({
    key: doc.key,
    name: doc.name,
    date: dateOf(items[place]),
  }));
  const sort = (by: SortBy) => reorder(sortFiles(sortable, by));

  const press = async () => {
    const choices = {
      name: typeof name === 'string' ? name : '',
      perFile: perFile !== false,
    };
    const request = onPages
      ? boardRunOf(boardPages, files, choices)
      : runOf(files, readyRanges, { ...choices, oddStart });
    if (!request) return;
    await run.run({
      keys: request.keys,
      values: request.values,
      password: 'password',
      detail: counted(pages, 'page'),
    });
  };

  // Pages starts from the files as they are now, so what was done on
  // Pages before is let go of: going back said so, or lost nothing.
  const canShowPages = board.history !== null && allValid;
  const showPages = () => {
    if (onPages || !canShowPages) return;
    setAsking(false);
    board.reset();
    setShown('pages');
  };
  // Asked first when the Board can't be put as files, unless the person
  // already said to go back. It is looked at again then, as the pages may
  // have been put back as they were while it asked.
  const showFiles = (asked = false) => {
    if (!onPages) return;
    const asFiles = filesOfBoard(boardPages, files);
    setAsking(!asFiles && !asked);
    if (!asFiles) {
      if (asked) setShown('files');
      return;
    }
    // Each file in the place its pages had, giving those pages; files not
    // open keep their places and ranges.
    const texts = docs.map(
      (doc, place) => asFiles.ranges.get(doc.key) ?? ranges[place] ?? '',
    );
    setKept(keptOf(given, texts));
    reorder(orderWith(order(), asFiles.order));
    setShown('files');
  };

  const several = docs.length > 1;
  const fileCards = (
    <FileCards
      label="PDFs, in the order they go"
      onMove={(key, before) => reorder(moveFile(order(), key, before))}
      onNudge={(key, nudge) => reorder(nudgeFile(order(), key, nudge))}
      extra={(doc) => {
        const place = docs.indexOf(doc);
        const text = ranges[place] ?? '';
        const file = files.find((each) => each.key === doc.key);
        const chosen = file ? chosenPages(text, file) : null;
        return (
          <RangeField
            name={doc.name}
            count={doc.info.pages.length}
            value={text}
            problem={chosen && !chosen.ok ? chosen.message : null}
            chosen={chosen?.ok ? chosen.pages.length : 0}
            onChange={(value) => setRange(place, value)}
          />
        );
      }}
    />
  );
  const filesPanel = (
    <PanelSection title="Files">
      <p className="text-[13px] text-ink">
        {allValid && files.length > 0
          ? `${counted(docs.length, 'PDF')} · ${counted(pages, 'page')}`
          : counted(docs.length, 'PDF')}
      </p>
      {files.length > 0 && (
        <p className="text-[12px] text-ink-soft">About {formatBytes(bytes)}</p>
      )}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          disabled={!several}
          onClick={() => sort('name')}
          className={`${styles.smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
        >
          Sort by Name
        </button>
        <button
          type="button"
          disabled={!several || !canSortByDate(sortable)}
          title={
            several && !canSortByDate(sortable)
              ? 'Add the files again to sort them by date.'
              : undefined
          }
          onClick={() => sort('date')}
          className={`${styles.smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
        >
          Sort by Date
        </button>
      </div>
      <p className="text-[12px] text-ink-soft">
        {several
          ? 'Drag files into the order they go, or move one with ⌥ and the arrow keys.'
          : 'Add another PDF to put after this one.'}
      </p>
    </PanelSection>
  );

  // The merge is named after the first file it reads when nothing is
  // typed, as main names it.
  const firstName = reading
    ? ready.find((doc) => doc.key === reading[0]?.key)?.name
    : docs[0]?.name;
  return (
    <div className="flex h-full min-w-0 flex-1">
      <DeskView
        tool={tool}
        documents={documents}
        several
        cards={!onPages}
        zoom={onPages ? pagesView.zoom : undefined}
        history={onPages ? pagesView.history : undefined}
        more={onPages ? pagesView.more : undefined}
        holding={run.working || (onPages && board.unsaved)}
        work={onPages ? pagesView.work : fileCards}
        panel={
          <>
            {docs.length > 0 && (
              <ShownChoice
                onPages={onPages}
                canPages={canShowPages}
                pagesOff={!onPages && !allValid ? CHECK_RANGES : ''}
                onFiles={() => showFiles()}
                onPagesChosen={showPages}
              />
            )}
            {asking && onPages && (
              <div
                role="alertdialog"
                aria-label="Back to Files"
                className="mx-4 mt-2 flex flex-col gap-2 rounded-lg bg-group px-3 py-2.5"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  event.stopPropagation();
                  setAsking(false);
                }}
              >
                <p className="text-[12px] text-ink">{MIXED}</p>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => setAsking(false)}
                    className={styles.smallButton}
                  >
                    Cancel
                  </button>
                  <button
                    ref={backButton}
                    type="button"
                    onClick={() => showFiles(true)}
                    className="h-6.5 cursor-pointer rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas hover:opacity-90"
                  >
                    Back to Files
                  </button>
                </div>
              </div>
            )}
            {onPages ? pagesView.panel : filesPanel}
            <PanelSection title="More">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                <input
                  type="checkbox"
                  checked={perFile !== false}
                  onChange={(event) => setPerFile(event.target.checked)}
                  className="size-3.5 cursor-pointer accent-brand"
                />
                Bookmark for Each File
              </label>
              {!onPages && (
                <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                  <input
                    type="checkbox"
                    checked={oddStart}
                    onChange={(event) => setOddStart(event.target.checked)}
                    className="size-3.5 cursor-pointer accent-brand"
                  />
                  Start Each File on an Odd Page
                </label>
              )}
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={nameFor(firstName)}
            />
          </>
        }
        main={
          <MainButton
            label={mergeLabel(reading ? reading.length : docs.length)}
            reason={reason}
            saveBytes={bytes}
            onPress={press}
          />
        }
        strip={<Strip run={run} toolId={tool.id} />}
      />
      {onPages && pagesView.dialog}
    </div>
  );
}

/** The arrow keys that go from one choice to the other. */
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/** Files or Pages: a card for each file, or every page on one Board. */
function ShownChoice({
  onPages,
  canPages,
  pagesOff,
  onFiles,
  onPagesChosen,
}: {
  onPages: boolean;
  canPages: boolean;
  /** Why Pages can't be shown, said under the choice, or ''. */
  pagesOff: string;
  onFiles: () => void;
  onPagesChosen: () => void;
}) {
  const choices = [
    { label: 'Files', on: !onPages, off: false, choose: onFiles },
    { label: 'Pages', on: onPages, off: !canPages, choose: onPagesChosen },
  ];
  return (
    <div className="flex flex-col gap-1 px-4 pt-1">
      <div
        role="radiogroup"
        aria-label="Show"
        className="flex rounded-lg bg-group p-0.5"
      >
        {choices.map(({ label, on, off, choose }) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={off}
            tabIndex={on ? 0 : -1}
            onClick={choose}
            onKeyDown={(event) => {
              // The arrows go from one to the other, as in any choice.
              if (!ARROWS.has(event.key)) return;
              event.preventDefault();
              if (onPages) onFiles();
              else onPagesChosen();
            }}
            className={`h-6.5 flex-1 cursor-pointer rounded-md text-[12px] font-medium disabled:cursor-default disabled:text-ink-faint ${
              on
                ? 'bg-canvas text-ink shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {pagesOff && <p className="text-[12px] text-ink-soft">{pagesOff}</p>}
    </div>
  );
}

/** The pages a file gives, typed on its card: every page when empty. */
function RangeField({
  name,
  count,
  value,
  problem,
  chosen,
  onChange,
}: {
  name: string;
  count: number;
  value: string;
  /** Why what is typed can't be read, or null. */
  problem: string | null;
  /** How many pages it names, when it can be read. */
  chosen: number;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 pt-1">
      <div className="flex h-7 items-center gap-2 rounded-lg bg-group pl-2.5 focus-within:ring-3 focus-within:ring-accent">
        <label htmlFor={id} className="text-[12px] text-ink-soft">
          Pages
        </label>
        <input
          id={id}
          value={value}
          placeholder="All"
          title="Pages such as 1-3, 8, last"
          spellCheck={false}
          autoComplete="off"
          maxLength={200}
          aria-label={`Pages of ${name}`}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-said`}
          onChange={(event) => onChange(event.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent pr-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint"
        />
      </div>
      <p
        id={`${id}-said`}
        className={`min-h-4 text-[11px] ${problem ? 'text-red-600' : 'text-ink-soft'}`}
      >
        {problem ??
          (value.trim() === '' ? '' : `${chosen} of ${counted(count, 'page')}`)}
      </p>
    </div>
  );
}
