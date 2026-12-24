// SPDX-License-Identifier: GPL-3.0-or-later
// Crop Pages: the pages to crop laid on each other, with one box over them
// to keep. All the pages, the odd or even ones, or those typed, are
// cropped. The box is dragged, or set from the panel by how far in from
// each edge it is, or trimmed to what the pages have on them; every change
// can be undone. The copy saved shows only the part in the box; the part
// outside is hidden, not removed, which the panel says. The PDF given is
// never changed.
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

import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../shared/pdf/grid';
import type { Box } from 'offlane-core/shared/pdf/jobs';
import { parseRanges } from 'offlane-core/shared/pdf/ranges';
import type { PdfId } from 'offlane-core/shared/pdf/types';
import {
  type DeskProps,
  type Documents,
  MainButton,
  PanelSection,
  SaveAs,
  Strip,
  type Tool,
  smallButton,
  useDeskRun,
  useDocuments,
  useDraft,
  useTabState,
} from '../../pdfParts';
import { Stack } from './Stack';
import { useTrim } from './useTrim';
import {
  ALL_BLANK,
  type BoxHistory,
  HIDDEN,
  SIDES,
  type Side,
  type Size,
  STACK_MOST,
  WHICH,
  type Which,
  changed,
  doneWords,
  isWhich,
  keptIn,
  mainLabel,
  marginsOf,
  markOf,
  nameFor,
  pagesOf,
  readHistory,
  redo,
  redoTitle,
  runValues,
  saveReason,
  stackOf,
  stackSize,
  undo,
  undoTitle,
  wholeOf,
  withMargin,
  workOf,
} from 'offlane-core/tools/pdf/crop-pdf/work';

type ScreenTool = Pick<Tool, 'id' | 'name' | 'description'>;

export function CropPdf({
  tool,
  action,
  DeskView,
  ink,
}: {
  tool: ScreenTool;
  /** The verb of its runs: "Crop". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
  /** Where a page has ink: window.pdf.ink, or a stand-in. */
  ink?: (id: PdfId, page: number) => Promise<Box | null>;
}) {
  const documents = useDocuments({ single: true });
  // Another file in this one's place starts afresh: the box was drawn
  // over the one before.
  const key = documents.docs[0]?.key ?? '';
  return (
    <Cropping
      key={key}
      tool={tool}
      action={action}
      documents={documents}
      DeskView={DeskView}
      ink={ink}
    />
  );
}

function Cropping({
  tool,
  action,
  documents,
  DeskView,
  ink,
}: {
  tool: ScreenTool;
  action: string;
  documents: Documents;
  DeskView: ComponentType<DeskProps>;
  ink?: (id: PdfId, page: number) => Promise<Box | null>;
}) {
  const doc = readyDocs(documents.docs)[0];
  const info = doc?.info ?? null;
  const count = info?.pages.length ?? 0;
  const which = info ? `${info.id}@${info.version}` : '';
  // The box is kept by the file it was drawn on.
  const mark = doc ? markOf(doc.name, doc.info.bytes, count) : '';
  const sizes = useMemo<Size[]>(
    () => info?.pages.map((page) => [page.width, page.height] as Size) ?? [],
    // Made again only when the file opens, or opens again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [which],
  );
  const ownLabels = useMemo(
    () => info?.pages.map((page) => page.label) ?? [],
    // As the sizes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [which],
  );
  const labels = useMemo(
    () => ownLabels.map((label, page) => numberUnder(label, page, page)),
    [ownLabels],
  );

  // Kept with the tab: which pages, those typed, the box (with the file
  // it was drawn on), what was last saved of it, and the name.
  const [keptWhich, setWhich] = useTabState<unknown>('which', 'all');
  const chosenWhich: Which = isWhich(keptWhich) ? keptWhich : 'all';
  const [typed, setTyped] = useTabState('pages', '');
  const [kept, setKept] = useTabState<{ mark: string; box: unknown } | null>(
    'box',
    null,
  );
  const [base, setBase] = useTabState<{ mark: string; work: string } | null>(
    'box-saved',
    null,
  );
  const [name, setName] = useTabState('name', '');

  const range = useMemo(
    () => parseRanges(typed, { count, labels: ownLabels }),
    [typed, count, ownLabels],
  );
  const rangeOk = chosenWhich !== 'chosen' || range.ok;
  const pages = useMemo(
    () => pagesOf(chosenWhich, count, range.ok ? range.pages : []),
    [chosenWhich, count, range],
  );
  // With none chosen, the box is still drawn over every page.
  const stack = useMemo(
    () => stackOf(pages.length > 0 ? pages : pagesOf('all', count)),
    [pages, count],
  );
  const size = useMemo(
    () => stackSize(stack.map((page) => sizes[page])),
    [stack, sizes],
  );

  // Undo and Redo, for this file only.
  const [held, setHeld] = useState<{ mark: string; history: BoxHistory }>();
  const history =
    held?.mark === mark
      ? held.history
      : readHistory(
          kept?.mark === mark ? { now: kept.box } : null,
          wholeOf(size),
        );
  const box = keptIn(history.now, size);
  // What is there now, for changes that come after a wait (a trim), so
  // they build on the latest box, not the one when they began.
  const now = useRef({ mark, history, size, pages });
  now.current = { mark, history, size, pages };
  const keep = (next: BoxHistory) => {
    const { mark: at } = now.current;
    setHeld({ mark: at, history: next });
    setKept({ mark: at, box: [...next.now] });
  };
  const change = (next: Box, words: string) => {
    const { history: was, size: within } = now.current;
    keep(changed(was, keptIn(next, within), words));
  };

  const work = workOf(pages, box);
  const saved = base?.mark === mark ? base.work : '';
  const reason = info ? saveReason(pages, box, sizes, labels, rangeOk) : '';
  const unsaved = reason === '' && work !== saved;
  const desk = useDeskRun({
    tool,
    documents,
    choices: [keptWhich, typed, kept, name],
    action,
    summary: doneWords(pages.length),
    unsaved,
    work,
    onSaved: (done) => setBase({ mark, work: done }),
  });

  const trim = useTrim(info?.id ?? null, info?.version ?? 0, ink);
  const [trimNote, setTrimNote] = useState('');
  const trimMargins = async () => {
    setTrimNote('');
    const looked = pages.length > 0 ? pages : stack;
    const asked = `${mark}\n${looked.join()}`;
    const found = await trim.run(looked);
    if (found === undefined) return;
    // Other pages chosen, or another file, meanwhile: this trim was of
    // pages that aren't these.
    const after = now.current;
    const lookedNow = after.pages.length > 0 ? after.pages : looked;
    if (asked !== `${after.mark}\n${lookedNow.join()}`) return;
    if (found === null) {
      setTrimNote(ALL_BLANK);
      return;
    }
    change(found, 'Trim Margins');
  };

  const latest = useRef({ pages, box, name, reason });
  latest.current = { pages, box, name, reason };
  const save = async () => {
    const now = latest.current;
    if (now.reason) return;
    await desk.run({
      values: runValues(now.pages, now.box, now.name),
      password: 'password',
      detail: doneWords(now.pages.length),
    });
  };

  const shown =
    stack.length < (pages.length || count)
      ? `${stack.length} of ${pages.length || count} pages, laid on each other`
      : stack.length > 1
        ? `${stack.length} pages, laid on each other`
        : '';
  const pagesLabel =
    pages.length === 1
      ? `Page ${labels[pages[0]]}`
      : `${stack.length} pages laid on each other`;

  return (
    <DeskView
      tool={tool}
      documents={documents}
      history={
        info
          ? {
              undo: undoTitle(history),
              redo: redoTitle(history),
              onUndo: () => keep(undo(now.current.history)),
              onRedo: () => keep(redo(now.current.history)),
            }
          : undefined
      }
      holding={unsaved || desk.working}
      work={
        info && (
          <Stack
            doc={info.id}
            version={info.version}
            pages={stack}
            sizes={sizes}
            size={size}
            box={box}
            onChange={change}
            label={pagesLabel}
            caption={shown}
          />
        )
      }
      panel={
        info && (
          <>
            <PanelSection title="Pages">
              <Choices
                label="Pages to Crop"
                options={WHICH}
                value={chosenWhich}
                onChoose={setWhich}
              />
              {chosenWhich === 'chosen' && (
                <PagesField
                  value={typed}
                  onChange={setTyped}
                  problem={range.ok ? '' : range.problem.message}
                />
              )}
              <p className="text-[12px] text-ink-soft">
                {pages.length === 1
                  ? '1 page'
                  : `${pages.length} of ${count} pages`}
                {pages.length > STACK_MOST &&
                  ` · ${STACK_MOST} shown, laid on each other`}
              </p>
            </PanelSection>
            <PanelSection title="Keep">
              <Margins box={box} size={size} onChange={change} />
              <div className="flex flex-wrap gap-2">
                {trim.looking ? (
                  <>
                    <span
                      role="status"
                      className="flex-1 text-[12px] text-ink-soft"
                    >
                      Looking at page{' '}
                      {Math.min(trim.looking.done + 1, trim.looking.of)} of{' '}
                      {trim.looking.of}…
                    </span>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={trim.stop}
                    >
                      Stop
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => {
                        trimMargins().catch((error: unknown) =>
                          console.warn('Trimming didn’t finish:', error),
                        );
                      }}
                    >
                      Trim White Margins
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => change(wholeOf(size), 'Reset Box')}
                    >
                      Whole Page
                    </button>
                  </>
                )}
              </div>
              {(trim.error || trimNote) && (
                <p role="status" className="text-[12px] text-ink-soft">
                  {trim.error || trimNote}
                </p>
              )}
              <p className="text-[12px] leading-snug text-ink-soft">{HIDDEN}</p>
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              placeholder={nameFor(doc?.name)}
            />
          </>
        )
      }
      main={
        <MainButton
          label={mainLabel(pages.length)}
          reason={reason}
          onPress={save}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** A choice of a few, side by side, as one control, as a Mac's segmented
 *  control is. The arrows choose the one beside it. */
function Choices<T extends string>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChoose: (id: T) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (step === undefined) return;
    event.preventDefault();
    const next = (at + step + options.length) % options.length;
    onChoose(options[next].id);
    buttons.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="flex rounded-lg bg-group p-0.5"
    >
      {options.map((option, index) => (
        <button
          key={option.id}
          ref={(button) => {
            buttons.current[index] = button;
          }}
          type="button"
          role="radio"
          aria-checked={index === at}
          tabIndex={index === at ? 0 : -1}
          onClick={() => onChoose(option.id)}
          className={`h-6.5 flex-1 rounded-md text-[12px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-accent ${
            index === at ? 'bg-raised text-ink shadow-float' : 'text-ink-soft'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The pages to crop, typed as a range: "1-3, 8, last". */
function PagesField({
  value,
  onChange,
  problem,
}: {
  value: string;
  onChange: (value: string) => void;
  problem: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <input
        aria-label="Pages"
        aria-invalid={problem ? true : undefined}
        value={value}
        placeholder="1-3, 8, last"
        maxLength={4000}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent"
      />
      {problem && (
        <p role="status" className="text-[12px] text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

/** How far in from each edge the box is, in millimetres, each a field. */
function Margins({
  box,
  size,
  onChange,
}: {
  box: Box;
  size: Size;
  onChange: (box: Box, words: string) => void;
}) {
  const margins = marginsOf(box, size);
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
      {SIDES.map(({ id, label }) => (
        <MarginField
          key={id}
          label={label}
          value={margins[id]}
          onCommit={(millimetres) =>
            onChange(
              withMargin(box, id as Side, millimetres, size),
              'Set Margin',
            )
          }
        />
      ))}
    </div>
  );
}

/** One margin, typed in millimetres: taken on ↵ or on leaving the field,
 *  so typing "12" isn't first a margin of 1. Esc puts it back. */
function MarginField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (millimetres: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  // A change made elsewhere shows at once in a field not being typed in.
  useEffect(() => {
    setDraft(null);
  }, [value]);
  const read =
    draft === null || draft.trim() === ''
      ? Number.NaN
      : Number(draft.replace(',', '.'));
  const usable = Number.isFinite(read) && read >= 0;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (usable) onCommit(read);
  };
  useDraft(usable && read !== value, commit);
  return (
    <label className="flex flex-col gap-1 text-[12px] text-ink-soft">
      {label}
      <span className="flex h-7.5 items-center rounded-lg bg-group pr-2.5 focus-within:ring-3 focus-within:ring-accent">
        <input
          inputMode="decimal"
          value={shown}
          maxLength={8}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape' && draft !== null) {
              event.stopPropagation();
              setDraft(null);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent pl-2.5 text-[13px] text-ink outline-none select-text"
        />
        <span aria-hidden className="text-[13px] text-ink-soft">
          mm
        </span>
      </span>
    </label>
  );
}
