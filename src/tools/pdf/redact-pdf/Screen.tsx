// SPDX-License-Identifier: GPL-3.0-or-later
// Redact PDF: a PDF's pages in the Viewer, to mark what is to go. Dragging
// across words marks them; dragging anywhere else on a page draws a box;
// Find and Mark All marks every place some words are, or every email
// address, phone number or card number. The panel lists the marks by page,
// each to go to or remove, and every change can be undone. The preview
// shows the pages as the new file will: black wherever anything is taken,
// a word a mark touches taken whole.
//
// The main button counts the places marked. The copy it saves has
// everything under them taken out for good, and is read through before it
// is kept; the PDF given is never changed. Marks stay on this screen, and
// with the tab, until then: they are never saved into a PDF.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import {
  type ComponentType,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../shared/pdf/grid';
import type { Box, RedactMark } from 'offlane-core/shared/pdf/jobs';
import type { Thing } from 'offlane-core/shared/pdf/place';
import { SPACING_HINTS } from 'offlane-core/shared/pdf/redact';
import { MAX_QUERY, searchFor } from 'offlane-core/shared/pdf/text';
import { shownSize } from 'offlane-core/shared/pdf/view';
import {
  type DeskProps,
  type Documents,
  MainButton,
  PanelSection,
  SaveAs,
  SelectMenu,
  Strip,
  Things,
  type Tool,
  Trash,
  Viewer,
  ViewerBar,
  smallButton,
  useDeskRun,
  useDocuments,
  usePages,
  usePlacing,
  useTabState,
} from '../../pdfParts';
import { MarkLayer } from './MarkLayer';
import { type ReadText, useWords } from './useWords';
import {
  FIND_KINDS,
  type FindKind,
  GONE_FOR_GOOD,
  MARK_CARRIED,
  MOST_MARKS,
  NOTHING,
  alsoGone,
  alsoGoneSaid,
  checkedWords,
  doneWords,
  findOnPage,
  foundSaid,
  isFindKind,
  isMark,
  mainLabel,
  markOf,
  markWords,
  marksByPage,
  marksOf,
  nameFor,
  newMark,
  notMarked,
  runValues,
  saveReason,
  selectionBoxes,
  stemOf,
  takenOn,
  workOf,
} from 'offlane-core/tools/pdf/redact-pdf/work';

type ScreenTool = Pick<Tool, 'id' | 'name' | 'description'>;

export function RedactPdf({
  tool,
  action,
  DeskView,
  readText,
}: {
  tool: ScreenTool;
  /** The verb of its runs: "Redact". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
  /** How a page's words are read: window.pdf.text, or a stand-in. */
  readText?: ReadText;
}) {
  const documents = useDocuments({ single: true });
  // Another file in this one's place starts afresh: what was marked was
  // marked on the one before.
  const key = documents.docs[0]?.key ?? '';
  return (
    <Redacting
      key={key}
      fileKey={key}
      tool={tool}
      action={action}
      documents={documents}
      DeskView={DeskView}
      readText={readText}
    />
  );
}

/** Where Find and Mark All has got to. */
interface Looking {
  done: number;
  of: number;
}

function Redacting({
  fileKey,
  tool,
  action,
  documents,
  DeskView,
  readText,
}: {
  fileKey: string;
  tool: ScreenTool;
  action: string;
  documents: Documents;
  DeskView: ComponentType<DeskProps>;
  readText?: ReadText;
}) {
  const doc = readyDocs(documents.docs)[0];
  const info = doc?.info ?? null;
  const count = info?.pages.length ?? 0;
  const which = info ? `${info.id}@${info.version}` : '';
  // What is marked is kept by the file it was marked on.
  const mark = doc ? markOf(doc.name, doc.info.bytes, count) : '';
  const pages = useMemo<BoardPage[]>(
    () =>
      info
        ? info.pages.map((page, i) => ({
            key: `${fileKey}-${i}`,
            doc: info.id,
            page: i,
            turn: 0,
            size: [page.width, page.height],
          }))
        : [],
    // Made again only when the file opens, or opens again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [which],
  );
  const labels = useMemo(
    () =>
      pages.map((page, place) =>
        numberUnder(info?.pages[page.page]?.label, page.page, place),
      ),
    // As the pages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages],
  );
  const sizes = useMemo(() => pages.map(shownSize), [pages]);

  // Kept with the tab: the view and whether it previews, the marks (with
  // the file they were made on), what was last saved of them, the name,
  // and what Find looks for.
  // The words typed to find are kept only while the tab is open: they may
  // be the very words being redacted.
  const [view, setView] = useTabState<unknown>('view', null);
  const [placed, setPlaced] = useTabState<{
    mark: string;
    things: Thing[];
  } | null>('marks', null);
  const [base, setBase] = useTabState<{ mark: string; work: string } | null>(
    'marks-saved',
    null,
  );
  const [name, setName] = useTabState('name', '');
  const [keptKind, setKind] = useTabState<unknown>('find', 'words');
  const kind: FindKind = isFindKind(keptKind) ? keptKind : 'words';
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useTabState('preview', false);

  const viewer = usePages({
    pages,
    saved: view ?? undefined,
    onView: setView,
  });
  const placing = usePlacing({
    pages,
    saved: placed?.mark === mark ? placed.things : undefined,
    onChange: (things) => setPlaced({ mark, things }),
  });
  const things = useMemo(() => placing.things.filter(isMark), [placing.things]);
  const marks = useMemo(() => marksOf(things), [things]);
  const byPage = useMemo(() => marksByPage(things), [things]);
  const markedPages = useMemo(() => byPage.map(({ page }) => page), [byPage]);
  const words = useWords(
    info?.id ?? null,
    info?.version ?? 0,
    markedPages,
    readText,
  );

  // What the marks take with them, page by page, and the words that go
  // from the rest of the file too.
  const { taken, terms } = useMemo(() => {
    const boxes = new Map<number, Box[]>();
    const texts: string[] = [];
    for (const { page, marks: on } of byPage) {
      const got = takenOn(words.get(page)?.words, on.map((each) => each.box));
      boxes.set(page, got.boxes);
      texts.push(...got.texts);
    }
    return { taken: boxes, terms: alsoGone(texts) };
    // Worked out again as pages' words are read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byPage, words.read]);

  const work = workOf(marks);
  const saved = base?.mark === mark ? base.work : NOTHING;
  const unsaved = marks.length > 0 && work !== saved;
  const desk = useDeskRun({
    tool,
    documents,
    action,
    summary: doneWords(marks.length),
    unsaved,
    work,
    onSaved: (done) => setBase({ mark, work: done }),
  });
  const reason = info ? saveReason(marks.length) : '';
  const checked =
    marks.length > 0 &&
    work === saved &&
    desk.jobs.length > 0 &&
    desk.jobs.every((job) => job.status === 'done');

  // What the actions act on: always the latest, as some come after a wait.
  const latest = useRef({ which, placing, marks, name, words });
  latest.current = { which, placing, marks, name, words };

  /** Marks the places found that aren't marked yet, as one step that can
   *  be undone; says how many were new. */
  const add = (found: readonly RedactMark[]) => {
    const now = latest.current;
    const fresh = notMarked(found, marksOf(now.placing.things));
    const room = Math.max(0, MOST_MARKS - now.placing.things.length);
    const added = now.placing.run({
      do: 'add',
      things: fresh.slice(0, room).map((one) => newMark(one.page, one.box)),
    });
    return {
      added,
      already: found.length - fresh.length,
      capped: fresh.length > room,
    };
  };

  const onDraw = (page: number, box: Box) => {
    const { added } = add([{ page, box }]);
    if (added[0]) latest.current.placing.select(added[0].id);
  };

  // Words selected are marked once their pages' words are read, if the
  // file is still the one they were selected in.
  const onSelect = (picked: Map<number, Set<number>>) => {
    const asked = latest.current.which;
    (async () => {
      const found: RedactMark[] = [];
      for (const [page, chosen] of picked) {
        const text = await latest.current.words.load(page);
        if (!text) continue;
        for (const box of selectionBoxes(text.words, chosen)) {
          found.push({ page, box });
        }
      }
      if (latest.current.which !== asked || found.length === 0) return;
      add(found);
    })().catch((error: unknown) =>
      console.warn('The words selected couldn’t be marked:', error),
    );
  };

  // Find and Mark All: every page read in turn, then every place found
  // marked in one step. Another file, or leaving, stops it.
  const [looking, setLooking] = useState<Looking | null>(null);
  const [said, setSaid] = useState('');
  const stopped = useRef(false);
  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );
  const finding = useRef(false);
  const findAll = async () => {
    // A second press before the first is seen to start is not a second
    // look through the pages.
    if (finding.current || !info) return;
    if (kind === 'words' && !searchFor(query)) {
      setSaid('Type the words to find first.');
      return;
    }
    const asked = which;
    const wanted = query;
    finding.current = true;
    stopped.current = false;
    setSaid('');
    setLooking({ done: 0, of: count });
    const found: RedactMark[] = [];
    const on = new Set<number>();
    let pictures = 0;
    try {
      for (let page = 0; page < count; page++) {
        if (stopped.current || latest.current.which !== asked) return;
        setLooking({ done: page, of: count });
        const text = await latest.current.words.load(page, false);
        if (!text) continue;
        if (text.scanned && text.words.length === 0) pictures += 1;
        for (const box of findOnPage(
          text.words,
          kind,
          wanted,
          MOST_MARKS - found.length,
        )) {
          found.push({ page, box });
        }
        if (found.length >= MOST_MARKS) break;
      }
      if (stopped.current || latest.current.which !== asked) return;
      const result = add(found);
      for (const thing of result.added) on.add(thing.page);
      setSaid(
        foundSaid({
          added: result.added.length,
          already: result.already,
          pages: on.size,
          pictures,
          capped: result.capped || found.length >= MOST_MARKS,
        }),
      );
    } finally {
      finding.current = false;
      setLooking(null);
    }
  };

  const save = async () => {
    const now = latest.current;
    const sent = marksOf(now.placing.things);
    if (saveReason(sent.length)) return;
    setPreview(false);
    await desk.run({
      values: runValues(sent, now.name),
      password: 'password',
      detail: doneWords(sent.length),
    });
  };

  // While a save is starting or under way, what it saves is held.
  const busy = desk.working;

  return (
    <DeskView
      tool={tool}
      documents={documents}
      zoom={info ? <ViewerBar viewer={viewer} labels={labels} /> : undefined}
      history={
        info
          ? {
              undo: placing.history.past.length > 0 ? placing.undoTitle : null,
              redo:
                placing.history.future.length > 0 ? placing.redoTitle : null,
              onUndo: placing.undo,
              onRedo: placing.redo,
            }
          : undefined
      }
      holding={unsaved || busy}
      work={
        info && (
          <Viewer
            viewer={viewer}
            pages={pages}
            docs={documents.infos}
            label={`Pages of ${stemOf(doc?.name ?? 'PDF')}`}
            layer={
              <>
                <MarkLayer
                  viewer={viewer}
                  sizes={sizes}
                  taken={taken}
                  preview={preview}
                  off={placing.carrying !== null || busy}
                  onDraw={onDraw}
                  onSelect={onSelect}
                />
                <Things
                  viewer={viewer}
                  placing={placing}
                  pages={pages}
                  docs={documents.infos}
                  face={() => (
                    <div
                      className={`size-full ${
                        preview
                          ? 'bg-black'
                          : 'border-2 border-red-600 bg-red-600/15'
                      }`}
                    />
                  )}
                />
              </>
            }
          />
        )
      }
      panel={
        info && (
          <>
            <PanelSection title="Mark">
              <p className="text-[12px] leading-snug text-ink-soft">
                Drag across words to mark them, or anywhere else on a page to
                draw a box. ⌥-drag always draws a box.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={smallButton}
                  aria-pressed={placing.carrying !== null}
                  disabled={preview}
                  onClick={() =>
                    placing.carry(placing.carrying ? null : MARK_CARRIED)
                  }
                >
                  {placing.carrying ? 'Cancel Box' : 'Add Box'}
                </button>
              </div>
            </PanelSection>
            <PanelSection title="Find and Mark">
              <SelectMenu
                label="Find"
                hint="What to find on every page"
                value={kind}
                choices={FIND_KINDS.map(([id, label]) => [id, label])}
                disabled={looking !== null}
                onChange={(chosen) => {
                  setKind(chosen);
                  setSaid('');
                }}
                className="h-6.5 w-full cursor-pointer truncate rounded-md px-2 text-left text-[12px] font-medium text-ink ring-1 ring-ink/10 hover:bg-ink/5"
              >
                {FIND_KINDS.find(([id]) => id === kind)?.[1]}
              </SelectMenu>
              {kind === 'words' && (
                <input
                  aria-label="Words to Find"
                  value={query}
                  placeholder="Name, number or phrase"
                  maxLength={MAX_QUERY}
                  spellCheck={false}
                  disabled={looking !== null}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSaid('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    findAll().catch((error: unknown) =>
                      console.warn('Finding didn’t finish:', error),
                    );
                  }}
                  className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent"
                />
              )}
              <div className="flex items-center gap-2">
                {looking ? (
                  <>
                    <span
                      role="status"
                      className="flex-1 text-[12px] text-ink-soft"
                    >
                      Looking at page {Math.min(looking.done + 1, looking.of)}{' '}
                      of {looking.of}…
                    </span>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => {
                        stopped.current = true;
                      }}
                    >
                      Stop
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={smallButton}
                    disabled={busy}
                    onClick={() => {
                      findAll().catch((error: unknown) =>
                        console.warn('Finding didn’t finish:', error),
                      );
                    }}
                  >
                    Mark All
                  </button>
                )}
              </div>
              {said && (
                <p role="status" className="text-[12px] text-ink-soft">
                  {said}
                </p>
              )}
            </PanelSection>
            <MarkList
              byPage={byPage}
              labels={labels}
              wordsOf={(page) => words.get(page)?.words}
              onGo={(thing) => {
                viewer.go(thing.page);
                placing.select(thing.id);
              }}
              onRemove={(ids) => placing.run({ do: 'remove', ids })}
            />
            <PanelSection title="Preview">
              <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="accent-brand"
                  checked={preview}
                  disabled={marks.length === 0 && !preview}
                  onChange={(event) => {
                    setPreview(event.target.checked);
                    placing.carry(null);
                  }}
                />
                Show as Redacted
              </label>
              <p className="text-[12px] leading-snug text-ink-soft">
                {preview
                  ? 'Black is what goes. A word a box touches goes whole.'
                  : 'Words a box touches are tinted: each goes whole.'}
              </p>
              {preview && terms.length > 0 && (
                <p className="text-[12px] leading-snug text-ink-soft">
                  {alsoGoneSaid(terms)}
                </p>
              )}
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={nameFor(doc?.name)}
            />
            <PanelSection title="Save">
              <p className="text-[12px] leading-snug text-ink-soft">
                {GONE_FOR_GOOD} {SPACING_HINTS}
              </p>
              {checked && (
                <p role="status" className="text-[12px] text-ink">
                  {checkedWords(marks.length)}
                </p>
              )}
            </PanelSection>
          </>
        )
      }
      main={
        <MainButton
          label={mainLabel(marks.length)}
          reason={reason}
          onPress={save}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** The marks by page, each with the words it takes: pressing one goes to
 *  it, and its ✕ removes it. */
function MarkList({
  byPage,
  labels,
  wordsOf,
  onGo,
  onRemove,
}: {
  byPage: { page: number; marks: Thing[] }[];
  labels: readonly string[];
  wordsOf: (page: number) => Parameters<typeof markWords>[0];
  onGo: (thing: Thing) => void;
  onRemove: (ids: string[]) => void;
}) {
  const total = byPage.reduce((sum, { marks }) => sum + marks.length, 0);
  return (
    <PanelSection title={total > 0 ? `Marked · ${total}` : 'Marked'}>
      {total === 0 ? (
        <p className="text-[12px] text-ink-soft">Nothing is marked yet.</p>
      ) : (
        <>
          <ul
            aria-label="Places Marked"
            className="-mx-1 flex max-h-56 flex-col gap-2 overflow-y-auto px-1"
          >
            {byPage.map(({ page, marks }) => (
              <li key={page} className="flex flex-col gap-0.5">
                <span className="text-[11px] font-medium text-ink-soft">
                  Page {labels[page] ?? page + 1}
                </span>
                <ul className="flex flex-col">
                  {marks.map((thing) => {
                    const said = markWords(wordsOf(page), thing.box);
                    return (
                      <li
                        key={thing.id}
                        className="group flex items-center gap-1 rounded-md hover:bg-ink/5"
                      >
                        <button
                          type="button"
                          onClick={() => onGo(thing)}
                          className="min-w-0 flex-1 cursor-pointer truncate px-1.5 py-0.5 text-left text-[12px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {said}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${said} on Page ${labels[page] ?? page + 1}`}
                          title="Remove"
                          onClick={() => onRemove([thing.id])}
                          className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-ink-soft outline-none hover:text-red-600 focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Trash size={12} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          <div>
            <button
              type="button"
              className={smallButton}
              onClick={() =>
                onRemove(
                  byPage.flatMap(({ marks }) => marks.map(({ id }) => id)),
                )
              }
            >
              Remove All
            </button>
          </div>
        </>
      )}
    </PanelSection>
  );
}
