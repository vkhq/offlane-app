// Merge PDFs: a card for each PDF given, in the order they go, each with
// the pages it gives (all, unless a range is typed on its card). Cards are
// put in order by dragging, by ⌥ and the arrow keys, or sorted by name or
// date. A locked PDF is unlocked on its card; one that can't be opened says
// why on its own, and is removed or swapped for another before merging.
// The panel says how many pages the new PDF will have and about how big it
// will be, and whether each file gets a bookmark of its own or starts on an
// odd page. The PDFs given are never changed.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import { type ComponentType, useId, useMemo } from 'react';

import { counted, readyDocs } from '../../../shared/pdf/desk';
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
  useDeskRun,
  useDocuments,
  useTabState,
} from '../../pdfParts';
import {
  CANT_SAVE,
  type MergeFile,
  type SortBy,
  canSortByDate,
  chosenPages,
  estimateBytes,
  keepRange,
  mergeLabel,
  mergeReason,
  moveFile,
  nameFor,
  nudgeFile,
  pageCount,
  rangesFor,
  runOf,
  sortFiles,
} from './work';

/** When a file given was last changed, if the page was told: a file kept
 *  with a session isn't. */
const dateOf = (item: DeskItem | undefined) =>
  item instanceof File ? item.lastModified : undefined;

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
  const files = useMemo<MergeFile[]>(
    () =>
      ready.map((doc) => ({
        key: doc.key,
        id: doc.info.id,
        name: doc.name,
        bytes: doc.info.bytes,
        pages: doc.info.pages,
      })),
    [ready],
  );
  const readyRanges = useMemo(
    () => ready.map((doc) => ranges[docs.indexOf(doc)] ?? ''),
    [ready, ranges, docs],
  );
  const pages = pageCount(files, readyRanges, oddStart);
  const bytes = estimateBytes(files, readyRanges);
  const reason = useMemo(() => {
    const why = mergeReason(files, readyRanges, oddStart);
    if (why) return why;
    return runOf(files, readyRanges, { oddStart }) ? '' : CANT_SAVE;
  }, [files, readyRanges, oddStart]);
  const allValid = files.every(
    (file, place) => chosenPages(readyRanges[place], file).ok,
  );

  const run = useDeskRun({
    tool,
    documents,
    action,
    summary: docs.length > 0 ? counted(docs.length, 'PDF') : '',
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
    const request = runOf(files, readyRanges, {
      name: typeof name === 'string' ? name : '',
      perFile: perFile !== false,
      oddStart,
    });
    if (!request) return;
    await run.run({
      keys: request.keys,
      values: request.values,
      password: 'password',
      detail: counted(pages, 'page'),
    });
  };

  const several = docs.length > 1;
  return (
    <div className="flex h-full min-w-0 flex-1">
      <DeskView
        tool={tool}
        documents={documents}
        several
        cards
        holding={run.working}
        work={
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
        }
        panel={
          <>
            <PanelSection title="Files">
              <p className="text-[13px] text-ink">
                {allValid && files.length > 0
                  ? `${counted(docs.length, 'PDF')} · ${counted(pages, 'page')}`
                  : counted(docs.length, 'PDF')}
              </p>
              {files.length > 0 && (
                <p className="text-[12px] text-ink-soft">
                  About {formatBytes(bytes)}
                </p>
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
              <p className="text-[12px] text-ink-faint">
                {several
                  ? 'Drag files into the order they go, or move one with ⌥ and the arrow keys.'
                  : 'Add another PDF to put after this one.'}
              </p>
            </PanelSection>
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
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                <input
                  type="checkbox"
                  checked={oddStart}
                  onChange={(event) => setOddStart(event.target.checked)}
                  className="size-3.5 cursor-pointer accent-brand"
                />
                Start Each File on an Odd Page
              </label>
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={nameFor(docs[0]?.name)}
            />
          </>
        }
        main={
          <MainButton
            label={mergeLabel(docs.length)}
            reason={reason}
            saveBytes={bytes}
            onPress={press}
          />
        }
        strip={<Strip run={run} toolId={tool.id} />}
      />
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
      <div className="flex h-7 items-center gap-2 rounded-lg bg-group pl-2.5 focus-within:ring-3 focus-within:ring-accent/50">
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
        className={`min-h-4 text-[11px] ${problem ? 'text-red-600' : 'text-ink-faint'}`}
      >
        {problem ??
          (value.trim() === '' ? '' : `${chosen} of ${counted(count, 'page')}`)}
      </p>
    </div>
  );
}
