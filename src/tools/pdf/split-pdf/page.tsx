// Split PDF: every page of a PDF on a Board, cut into parts that are saved
// as PDFs of their own, together in one folder. A click between two pages
// cuts there, as does K or the scissors on a page; each part is framed in
// its own tint with its name over it, which a click edits. Split By fills
// in the cuts for you (every page, every few pages, at bookmarks, under a
// size, odd and even pages, at blank pages), and changing one by hand
// keeps the rest as your own. The PDF given is never changed.

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  type Board as BoardState,
  type BoardCommand,
  type BoardPage,
  placesOf,
} from 'offlane-core/shared/pdf/board';
import type { BoardEdit } from '../../../shared/pdf/boardMenu';
import { sizeWords } from 'offlane-core/shared/pdf/compress';
import { counted, readyDocs } from 'offlane-core/shared/pdf/desk';
import type { PdfId } from 'offlane-core/shared/pdf/types';
import type { PageWeights } from 'offlane-core/shared/pdf/weights';
import {
  Board,
  Closer,
  Cuts,
  Desk,
  MainButton,
  PART_TINTS,
  PanelSection,
  SizeSlider,
  Strip,
  type ToolPageProps,
  styles,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useDraft,
  useTabState,
  useThumbHeight,
} from '../../ui';
import {
  ASK_OVER,
  FINDING_BLANKS,
  FIRST_CHOICE,
  LEVELS,
  SPLIT_BY,
  TOO_LONG,
  type Split,
  type SplitBy,
  type SplitChoice,
  choiceFrom,
  mainLabel,
  marksOf,
  namesOf,
  partAtOf,
  partSizes,
  renamed,
  runOf,
  sizeTyped,
  splitOf,
  stemOf,
} from 'offlane-core/tools/pdf/split-pdf/work';

/** All a Split Board may change: where parts start. */
const CUT_ONLY: ReadonlySet<BoardEdit> = new Set(['cut']);

/** No pages, the same each time, while there is no Board yet. */
const NO_PAGES: readonly BoardPage[] = [];

/** How many parts the panel lists; the Board shows them all. */
const LISTED = 100;

/** Said when what a way of splitting needs couldn't be found out. */
const COULDNT_LOOK =
  'This PDF couldn’t be looked through for that. Choose another way.';

/** How many pages are asked at once whether they look blank. */
const BLANK_AT_ONCE = 3;

export default function SplitPdfPage({ tool }: ToolPageProps) {
  const documents = useDocuments({ single: true });
  const board = useDeskBoard({ documents });
  const pages = board.history?.now.pages ?? NO_PAGES;
  const [height, setHeight] = useThumbHeight();
  const [keptChoice, setChoice] = useTabState<SplitChoice>(
    'split',
    FIRST_CHOICE,
  );
  const choice = choiceFrom(keptChoice);
  const [typed, setTyped] = useTabState<Record<string, string>>('names', {});
  const [looking, setLooking] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  // Names typed are for the PDF open: with every file closed, they go.
  const given = documents.items.length > 0;
  useEffect(() => {
    if (!given) setTyped((now) => (Object.keys(now).length > 0 ? {} : now));
  }, [given, setTyped]);

  const doc = readyDocs(documents.docs)[0];
  const id = doc?.info.id ?? null;
  const version = doc?.info.version ?? 0;
  const count = doc?.info.pages.length ?? 0;
  const hasOutline = doc?.info.outline ?? false;

  // What the ways of splitting need to know of the PDF, found out once for
  // each version of it: its bookmarks, its pages' sizes, and, only when
  // asked for, which pages look blank.
  const marks = useFound(id && `${id}:${version}`, async () =>
    hasOutline && id ? marksOf(await window.pdf.outline(id)) : [],
  );
  const weights = useFound<PageWeights>(id && `${id}:${version}`, async () =>
    id ? window.pdf.weights(id) : Promise.reject(new Error()),
  );
  const blank = useBlank(id, version, count, choice.by === 'blank');

  const now = board.history?.now;
  const places = useMemo(() => placesOf(pages), [pages]);
  const ownCuts = useMemo(
    () =>
      (now?.cuts ?? [])
        .map((key) => places.get(key))
        .filter((at): at is number => at !== undefined),
    [now?.cuts, places],
  );
  const split: Split = useMemo(
    () =>
      splitOf(choice, {
        count: pages.length,
        cuts: ownCuts,
        marks: marks.value,
        blank: blank.value,
        weights: weights.value,
      }),
    // The choice is compared by what it holds, as it is made afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      choice.by,
      choice.every,
      choice.level,
      choice.size,
      pages.length,
      ownCuts,
      marks.value,
      blank.value,
      weights.value,
    ],
  );
  const starts = useMemo(
    () => split.parts.map((part) => pages[part.pages[0]]?.key ?? ''),
    [split.parts, pages],
  );
  const names = useMemo(
    () => namesOf(split, doc?.name ?? 'PDF', starts, typed),
    [split, doc?.name, starts, typed],
  );
  const sizes = useMemo(
    () => partSizes(split.parts, weights.value),
    [split.parts, weights.value],
  );
  const partAt = useMemo(
    () => partAtOf(pages.length, split.parts),
    [pages.length, split.parts],
  );
  // The Board as it is shown: with the cuts the way of splitting makes, and
  // the pages it leaves out marked as going.
  const shown = useMemo<BoardState | undefined>(
    () =>
      now && {
        ...now,
        cuts: split.cuts.flatMap((at) => pages[at]?.key ?? []),
      },
    [now, split.cuts, pages],
  );
  const marksShown = useMemo(
    () =>
      split.drop.length > 0
        ? new Map(
            split.drop.flatMap((at) =>
              pages[at] ? [[pages[at].key, 'goes' as const]] : [],
            ),
          )
        : undefined,
    [split.drop, pages],
  );

  const parts = split.parts.length;
  const desk = useDeskRun({
    tool,
    documents,
    choices: [keptChoice, typed],
    action: 'Split',
    summary: board.history ? counted(parts, 'part') : '',
    unsaved: board.unsaved,
    work: board.work,
    onSaved: board.saved,
  });

  // Asking before many parts is for this many: another count asks again.
  useEffect(() => setAsking(false), [parts]);
  // The question takes the keys as it is asked, as the signed PDF's does.
  const makeMany = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) makeMany.current?.focus();
  }, [asking]);

  // The latest of everything, for what a click or key does before the next
  // draw.
  const latest = useRef({ choice, split, shown, pages });
  latest.current = { choice, split, shown, pages };

  const choose = (change: Partial<SplitChoice>) =>
    setChoice({ ...latest.current.choice, ...change });

  // A cut changed by hand: the way's cuts become the person's own, with
  // this change on top, so nothing they saw moves but the cut they changed.
  const command = (change: BoardCommand) => {
    const { choice: was, shown: seen } = latest.current;
    if (change.do !== 'cut' && change.do !== 'uncut') return;
    if (was.by !== 'cuts' && seen) {
      board.setBoard({ ...seen, cuts: [...seen.cuts] });
      setChoice({ ...was, by: 'cuts' });
    }
    board.command(change);
  };
  // Undo and redo are of the person's own cuts, so they show those.
  const toOwn = () => {
    const was = latest.current.choice;
    if (was.by !== 'cuts') setChoice({ ...was, by: 'cuts' });
  };
  const undo = () => {
    toOwn();
    board.bar?.onUndo();
  };
  const redo = () => {
    toOwn();
    board.bar?.onRedo();
  };
  const bar = board.bar && { ...board.bar, onUndo: undo, onRedo: redo };

  const rename = (part: number, name: string) => {
    const start = starts[part];
    if (start) setTyped(renamed(typed, start, name, starts));
  };

  const limit = choice.by === 'size' ? (sizeTyped(choice.size) ?? 0) : 0;
  const request = runOf(split, names, limit);
  // What a way needs that couldn't be found out: said, not waited for.
  const stuck =
    (choice.by === 'size' && weights.failed) ||
    (choice.by === 'outline' && marks.failed) ||
    (choice.by === 'blank' && blank.failed)
      ? COULDNT_LOOK
      : '';
  const reason = !board.history
    ? ''
    : stuck || split.waiting || split.reason || (request ? '' : TOO_LONG);

  const save = async () => {
    if (!request) return;
    if (parts > ASK_OVER && !asking) {
      setAsking(true);
      return;
    }
    setAsking(false);
    await desk.run({
      values: request.values,
      password: 'password',
      detail: counted(parts, 'PDF'),
    });
  };

  const about = (part: number) => {
    const pagesOf = split.parts[part]?.pages ?? [];
    const size = sizes?.[part];
    return [
      names[part],
      pagesWords(pagesOf, pages, documents.infos, id),
      size === undefined ? '' : `about ${sizeWords(size)}`,
    ]
      .filter(Boolean)
      .join(' · ');
  };

  return (
    <Desk
      tool={tool}
      documents={documents}
      zoom={<SizeSlider height={height} onHeight={setHeight} />}
      history={bar}
      holding={board.unsaved || desk.working}
      work={
        shown && (
          <div className="relative h-full">
            <Board
              board={shown}
              docs={documents.infos}
              height={height}
              onHeight={setHeight}
              onBoard={board.setBoard}
              onCommand={command}
              onUndo={undo}
              onRedo={redo}
              onLook={setLooking}
              edits={CUT_ONLY}
              marks={marksShown}
              label={doc ? `Pages of ${stemOf(doc.name)}` : 'Pages'}
              // One part is the PDF as it is: nothing to frame.
              overlay={(view) =>
                (parts > 1 || split.drop.length > 0) && (
                  <Cuts
                    view={view}
                    partAt={partAt}
                    names={names}
                    about={about}
                    onRename={rename}
                  />
                )
              }
            />
            {looking && (
              <Closer
                board={shown}
                docs={documents.infos}
                look={looking}
                onLook={setLooking}
                onBoard={board.setBoard}
                onCommand={command}
                onUndo={undo}
                onRedo={redo}
                edits={CUT_ONLY}
                marks={marksShown}
              />
            )}
          </div>
        )
      }
      panel={
        now && (
          <>
            <SplitBy
              choice={choice}
              hasOutline={hasOutline}
              onChoose={choose}
            />
            <Parts
              split={split}
              names={names}
              sizes={sizes}
              blank={blank}
              sizing={weights.value === null && !weights.failed}
              onRename={rename}
            />
          </>
        )
      }
      main={
        <div className="flex flex-col gap-2">
          {asking && (
            <div
              role="alertdialog"
              aria-label="Many PDFs"
              className="flex flex-col gap-2 rounded-lg bg-group px-3 py-2.5"
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.stopPropagation();
                setAsking(false);
              }}
            >
              <p className="text-[12px] text-ink">
                {`This makes ${parts.toLocaleString('en-GB')} PDFs, in one folder.`}
              </p>
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setAsking(false)}
                  className={styles.smallButton}
                >
                  Cancel
                </button>
                <button
                  ref={makeMany}
                  type="button"
                  // The question is answered by pressing the main button
                  // again, which says what it will do.
                  onClick={() => void save()}
                  className="h-6.5 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas"
                >
                  {`Make ${parts.toLocaleString('en-GB')} PDFs`}
                </button>
              </div>
            </div>
          )}
          <MainButton
            label={now ? mainLabel(parts) : 'Split'}
            reason={reason}
            onPress={save}
          />
        </div>
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** "Pages 1–3", "Page 4", "Pages 1, 3, 5 and 2 more", by their numbers. */
function pagesWords(
  places: readonly number[],
  pages: readonly BoardPage[],
  docs: ReadonlyMap<PdfId, { pages: { label: string }[] }>,
  id: PdfId | null,
): string {
  const info = id === null ? undefined : docs.get(id);
  const number = (place: number) => {
    const page = pages[place]?.page ?? place;
    return info?.pages[page]?.label || String(page + 1);
  };
  if (places.length === 0) return '';
  if (places.length === 1) return `Page ${number(places[0])}`;
  const run = places.every((at, i) => i === 0 || at === places[i - 1] + 1);
  if (run)
    return `Pages ${number(places[0])}–${number(places[places.length - 1])}`;
  const first = places.slice(0, 3).map(number).join(', ');
  return places.length > 3
    ? `Pages ${first} and ${places.length - 3} more`
    : `Pages ${first}`;
}

/** Something found out about the PDF, once for each `key`; null while it
 *  is being found out, or with no key. */
function useFound<T>(
  key: string | null,
  find: () => Promise<T>,
): { value: T | null; failed: boolean } {
  const [found, setFound] = useState<{
    key: string;
    value: T | null;
    failed: boolean;
  } | null>(null);
  const finder = useRef(find);
  finder.current = find;
  useEffect(() => {
    if (key === null) return;
    let live = true;
    finder
      .current()
      .then((value) => {
        if (live) setFound({ key, value, failed: false });
      })
      .catch((error: unknown) => {
        console.warn('The PDF could not be looked through:', error);
        if (live) setFound({ key, value: null, failed: true });
      });
    return () => {
      live = false;
    };
  }, [key]);
  return found && found.key === key
    ? { value: found.value, failed: found.failed }
    : { value: null, failed: false };
}

/** Which pages of the PDF `id` look blank, asked a few pages at a time
 *  once it is `wanted`; null until every page has answered, with how many
 *  have so far. Once found, it is kept for that version of the PDF, so
 *  choosing another way and back doesn't look again. */
function useBlank(
  id: PdfId | null,
  version: number,
  count: number,
  wanted: boolean,
): { value: boolean[] | null; done: number; failed: boolean } {
  const key = id === null ? null : `${id}:${version}:${count}`;
  const [state, setState] = useState<{
    key: string;
    value: boolean[] | null;
    done: number;
    failed: boolean;
  } | null>(null);
  const found = state !== null && state.key === key && state.value !== null;
  useEffect(() => {
    if (!wanted || found || key === null || id === null) return;
    let live = true;
    const blank = Array.from({ length: count }, () => false);
    let next = 0;
    let done = 0;
    let unread = 0;
    setState({ key, value: null, done: 0, failed: false });
    const worker = async () => {
      while (live && next < count) {
        const page = next++;
        // A page that can't be read is kept, as one with words would be.
        const text = await window.pdf.text(id, page).catch(() => null);
        if (text === null) unread += 1;
        blank[page] = text?.blank ?? false;
        done += 1;
        // Told now and then, not at every page.
        if (live && (done % 10 === 0 || done === count))
          setState({ key, value: null, done, failed: false });
      }
    };
    Promise.all(Array.from({ length: Math.min(BLANK_AT_ONCE, count) }, worker))
      .then(() => {
        if (!live) return;
        // No page read at all: the PDF isn't open any more, or can't be read.
        if (unread === count)
          setState({ key, value: null, done, failed: true });
        else setState({ key, value: blank, done: count, failed: false });
      })
      .catch((error: unknown) => {
        console.warn('Blank pages could not be looked for:', error);
        if (live) setState({ key, value: null, done, failed: true });
      });
    return () => {
      live = false;
    };
  }, [wanted, found, key, id, count]);
  return state && state.key === key
    ? { value: state.value, done: state.done, failed: state.failed }
    : { value: null, done: 0, failed: false };
}

/** Split By: the ways of splitting, and what each needs typed. */
function SplitBy({
  choice,
  hasOutline,
  onChoose,
}: {
  choice: SplitChoice;
  hasOutline: boolean;
  onChoose: (change: Partial<SplitChoice>) => void;
}) {
  const everyId = useId();
  const sizeId = useId();
  const field =
    'h-7 w-16 rounded-md bg-group px-2 text-[13px] tabular-nums outline-none select-text focus:ring-3 focus:ring-accent';
  return (
    <PanelSection title="Split By">
      <div role="radiogroup" aria-label="Split By" className="flex flex-col">
        {SPLIT_BY.map(({ id, label }) => {
          const on = choice.by === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChoose({ by: id as SplitBy })}
              className={`flex h-7 items-center gap-2 rounded-md px-1.5 text-left text-[13px] ${
                on ? 'font-medium text-ink' : 'text-ink-soft'
              }`}
            >
              <span
                aria-hidden
                className={`grid size-3.5 shrink-0 place-items-center rounded-full ${
                  on ? 'bg-brand' : 'ring-1 ring-ink-faint ring-inset'
                }`}
              >
                {on && <span className="size-1.5 rounded-full bg-white" />}
              </span>
              {label}
              {id === 'outline' && !hasOutline && (
                <span className="text-[12px] text-ink-soft">None</span>
              )}
            </button>
          );
        })}
      </div>
      {choice.by === 'every' && (
        <div className="flex items-center gap-2 text-[13px] text-ink-soft">
          <label htmlFor={everyId}>Pages in Each</label>
          <input
            id={everyId}
            inputMode="numeric"
            value={choice.every}
            maxLength={6}
            onChange={(event) => onChoose({ every: event.target.value })}
            className={field}
          />
        </div>
      )}
      {choice.by === 'outline' && (
        <div
          role="radiogroup"
          aria-label="How Deep"
          className="flex rounded-lg bg-group p-0.5"
        >
          {LEVELS.map(({ level, label }) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={choice.level === level}
              title={label}
              onClick={() => onChoose({ level })}
              className={`h-6.5 flex-1 rounded-md text-[12px] font-medium ${
                choice.level === level
                  ? 'bg-raised text-ink shadow-float'
                  : 'text-ink-soft'
              }`}
            >
              {level === 1 ? 'Top' : `${level} Levels`}
            </button>
          ))}
        </div>
      )}
      {choice.by === 'size' && (
        <div className="flex items-center gap-2 text-[13px] text-ink-soft">
          <label htmlFor={sizeId}>Each Under</label>
          <input
            id={sizeId}
            inputMode="decimal"
            value={choice.size}
            maxLength={8}
            onChange={(event) => onChoose({ size: event.target.value })}
            className={field}
          />
          <span>MB</span>
        </div>
      )}
      {choice.by !== 'cuts' && (
        <p className="text-[12px] text-ink-soft">
          Change a cut on the pages to make these cuts your own.
        </p>
      )}
    </PanelSection>
  );
}

/** The parts the save will make: each one's tint, name (which can be
 *  typed here too), pages and size. */
function Parts({
  split,
  names,
  sizes,
  blank,
  sizing,
  onRename,
}: {
  split: Split;
  names: readonly string[];
  sizes: number[] | null;
  blank: { done: number; failed: boolean };
  sizing: boolean;
  onRename: (part: number, name: string) => void;
}) {
  const { parts, waiting, reason, over, drop } = split;
  const total = parts.reduce((sum, part) => sum + part.pages.length, 0);
  const listed = parts.slice(0, LISTED);
  return (
    <PanelSection title="Parts">
      {waiting ? (
        <p role="status" className="text-[12px] text-ink-soft">
          {waiting}
          {waiting === FINDING_BLANKS && blank.done > 0 && !blank.failed
            ? ` ${blank.done} pages so far.`
            : ''}
        </p>
      ) : (
        <p className="text-[13px] text-ink">
          {`${counted(parts.length, 'part')} · ${counted(total, 'page')}`}
        </p>
      )}
      {!waiting && drop.length > 0 && (
        <p className="text-[12px] text-ink-soft">
          {`${counted(drop.length, 'blank page')} left out.`}
        </p>
      )}
      {!waiting && over.length > 0 && (
        <p className="text-[12px] text-ink-soft">
          {over.length === 1
            ? 'One page is bigger than that on its own, so its PDF will be too.'
            : `${over.length} pages are bigger than that on their own, so their PDFs will be too.`}
        </p>
      )}
      {!waiting && !reason && parts.length > 1 && (
        <ol
          aria-label="Parts"
          className="flex max-h-64 flex-col gap-1 overflow-y-auto"
        >
          {listed.map((part, i) => (
            <PartRow
              key={`${i}:${part.pages[0]}`}
              part={i}
              name={names[i] ?? ''}
              pages={part.pages.length}
              size={sizes?.[i]}
              sizing={sizing}
              onRename={onRename}
            />
          ))}
          {parts.length > LISTED && (
            <li className="text-[12px] text-ink-soft">
              {`and ${(parts.length - LISTED).toLocaleString('en-GB')} more`}
            </li>
          )}
        </ol>
      )}
    </PanelSection>
  );
}

function PartRow({
  part,
  name,
  pages,
  size,
  sizing,
  onRename,
}: {
  part: number;
  name: string;
  pages: number;
  size: number | undefined;
  sizing: boolean;
  onRename: (part: number, name: string) => void;
}) {
  const [value, setValue] = useState(name);
  const [typing, setTyping] = useState(false);
  // Esc leaves the field without keeping what was typed.
  const dropping = useRef(false);
  // The name as it is, unless it is being typed.
  const shown = typing ? value : name;
  const tint = PART_TINTS[part % PART_TINTS.length];
  const keep = () => {
    setTyping(false);
    if (dropping.current) {
      dropping.current = false;
      return;
    }
    if (value.trim() !== name) onRename(part, value.trim());
  };
  useDraft(typing && value.trim() !== name, keep);
  return (
    <li className="flex items-center gap-2">
      <span
        aria-hidden
        className={`size-2 shrink-0 rounded-full ${tint.label}`}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <input
          value={shown}
          maxLength={200}
          aria-label={`Name of Part ${part + 1}`}
          spellCheck={false}
          onFocus={() => {
            setValue(name);
            setTyping(true);
          }}
          onChange={(event) => {
            setValue(event.target.value);
            // Typed on in, once what was there has been kept.
            setTyping(true);
          }}
          onBlur={keep}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            else if (event.key === 'Escape') {
              event.stopPropagation();
              dropping.current = true;
              event.currentTarget.blur();
            }
          }}
          className="h-6 min-w-0 rounded-md bg-transparent px-1 text-[12px] text-ink outline-none select-text focus:bg-group focus:ring-2 focus:ring-accent"
        />
        <span className="px-1 text-[11px] text-ink-soft tabular-nums">
          {counted(pages, 'page')}
          {size !== undefined
            ? ` · about ${sizeWords(size)}`
            : sizing
              ? ' · …'
              : ''}
        </span>
      </div>
    </li>
  );
}
