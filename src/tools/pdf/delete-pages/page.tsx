// Delete Pages: every page of a PDF on a Board, and a click marks a page to
// go. Marked pages stay where they are, struck through and dimmed, so what
// goes and what stays can both be seen until it is saved. The pages marked
// can also be typed as a range ("1-3, last"): clicking and typing are two
// views of one choice, and each updates the other. Pages that look blank
// are found and offered to be marked. Nothing moves or turns here; the
// panel opens Organize PDF with the same file for that. A new PDF is saved
// without the marked pages; the one given is never changed.

import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';

import type { Board as BoardState } from '../../../shared/pdf/board';
import { counted, readyDocs } from '../../../shared/pdf/desk';
import { rangeText } from '../../../shared/pdf/ranges';
import { type Which, selectWhich } from '../../../shared/pdf/select';
import {
  Board,
  Closer,
  Desk,
  type DeskMore,
  MainButton,
  OpenSeededContext,
  PanelSection,
  SaveAs,
  SizeSlider,
  Strip,
  type ToolPageProps,
  styles,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useTabState,
  useThumbHeight,
} from '../../ui';
import { useBlankPages } from './useBlankPages';
import {
  blankToMark,
  deleteReason,
  markedBy,
  nameFor,
  runOf,
  stemOf,
  textOf,
  withMarks,
} from './work';

/** Nothing moves, turns or goes from the Board itself: pages are marked. */
const NO_EDITS = new Set<never>();

/** The lines of the bar's More menu: each marks those pages instead. */
const MORE_LINES: DeskMore['lines'] = [
  { id: 'odd', label: 'Mark Odd Pages' },
  { id: 'even', label: 'Mark Even Pages' },
  { id: 'landscape', label: 'Mark Landscape Pages' },
  { id: 'portrait', label: 'Mark Portrait Pages' },
  null,
  { id: 'none', label: 'Unmark All' },
];

export default function DeletePagesPage({ tool }: ToolPageProps) {
  const documents = useDocuments({ single: true });
  const board = useDeskBoard({ documents });
  const openSeeded = useContext(OpenSeededContext);
  const [height, setHeight] = useThumbHeight();
  const [name, setName] = useTabState('name', '');
  // The pages marked, as a range; empty marks none.
  const [pages, setPages] = useTabState('pages', '');
  // What is being typed in the range field, until it is left; the Board
  // follows it while it reads as pages.
  const [typing, setTyping] = useState<string | null>(null);
  const [looking, setLooking] = useState<string | null>(null);

  const doc = readyDocs(documents.docs)[0] ?? null;
  const info = doc?.info ?? null;
  const count = info?.pages.length ?? 0;
  const context = useMemo(
    () => ({ count, labels: info?.pages.map((page) => page.label) }),
    [count, info],
  );
  const kept = useMemo(() => markedBy(pages, context), [pages, context]);
  const typed = useMemo(
    () => (typing === null ? null : markedBy(typing, context)),
    [typing, context],
  );
  // What is being typed, or else what was last settled: the Board, the
  // count, the button and a run all go by it, so none of them says other
  // than the rest. Text that can't be read leaves the Board as it was, and
  // the button off until it is put right.
  const current = typed ?? kept;
  const marked = current.ok ? current.pages : kept.ok ? kept.pages : [];

  const desk = useDeskRun({
    tool,
    documents,
    // What a run does is save a new file: the strip says "Saved …", never
    // that what was made was deleted.
    action: 'Save',
    summary: info ? `${counted(marked.length, 'page')} marked` : '',
  });

  const now = board.history?.now ?? null;
  const shown = useMemo<BoardState | null>(
    () => (now ? withMarks(now, marked) : null),
    [now, marked],
  );
  const marks = useMemo(() => {
    const going = new Map<string, 'goes'>();
    if (shown) for (const key of shown.selected) going.set(key, 'goes');
    return going;
  }, [shown]);

  // The Board and the range field are one choice: a click on the Board
  // writes the range, and what is typed is dropped.
  const latest = useRef({ now, context });
  latest.current = { now, context };
  const choose = (next: BoardState) => {
    board.setBoard(next);
    setTyping(null);
    setPages(textOf(next, latest.current.context));
  };
  const mark = (places: readonly number[]) => {
    const base = latest.current.now;
    if (!base) return;
    choose(withMarks(base, places));
  };

  const blank = useBlankPages(info?.id ?? null, info?.version ?? 0, count);
  const toMark = blank ? blankToMark(blank, marked) : [];

  const more: DeskMore = {
    lines: MORE_LINES,
    onChoose: (id) => {
      const base = latest.current.now;
      if (!base) return;
      if (id === 'none') mark([]);
      else choose(selectWhich(base, id as Which));
    },
  };

  const reason = info ? deleteReason(current, count) : '';

  const save = async () => {
    if (!info || !current.ok) return;
    const request = runOf(count, marked, name);
    if (!request) return;
    await desk.run({
      values: request.values,
      password: 'password',
      detail: counted(count - marked.length, 'page'),
    });
  };

  return (
    <Desk
      tool={tool}
      documents={documents}
      zoom={<SizeSlider height={height} onHeight={setHeight} />}
      more={shown ? more : undefined}
      holding={marked.length > 0 || desk.working}
      work={
        shown && (
          <div className="relative h-full">
            <Board
              board={shown}
              docs={documents.infos}
              height={height}
              onHeight={setHeight}
              onBoard={choose}
              onCommand={() => {}}
              onLook={setLooking}
              edits={NO_EDITS}
              marks={marks}
              marking
              label={`Pages of ${stemOf(doc?.name ?? 'the PDF')}: those chosen are deleted`}
            />
            {looking && (
              <Closer
                board={shown}
                docs={documents.infos}
                look={looking}
                onLook={setLooking}
                onBoard={choose}
                onCommand={() => {}}
                edits={NO_EDITS}
                marks={marks}
              />
            )}
          </div>
        )
      }
      panel={
        info && (
          <>
            <MarkedField
              value={typing ?? pages}
              onType={setTyping}
              onDone={(text) => {
                setTyping(null);
                setPages(text.trim());
              }}
              problem={current.ok ? '' : current.message}
              marked={marked.length}
              stay={count - marked.length}
              onClear={() => mark([])}
            />
            {toMark.length > 0 && (
              <PanelSection title="Blank Pages">
                <p className="text-[12px] text-ink-soft">
                  {/* Named as the range field would name them, which
                      leaves out labels that could turn the text round. */}
                  {toMark.length === 1
                    ? `Page ${rangeText(toMark, context)} looks blank.`
                    : `${counted(toMark.length, 'page')} look blank: ${rangeText(toMark, context)}.`}
                </p>
                <div>
                  <button
                    type="button"
                    onClick={() => mark([...marked, ...toMark])}
                    className={styles.smallButton}
                  >
                    {toMark.length === 1 ? 'Mark It' : 'Mark Them'}
                  </button>
                </div>
              </PanelSection>
            )}
            <PanelSection title="Move or Turn Pages">
              <p className="text-[12px] text-ink-soft">
                Pages stay in their order here.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() =>
                    openSeeded('/organize-pdf', {
                      items: [...documents.items],
                      opened: true,
                    })
                  }
                  className={styles.smallButton}
                >
                  Open in Organize PDF
                </button>
              </div>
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
          label={
            info && marked.length > 0
              ? `Delete ${counted(marked.length, 'Page')}`
              : 'Delete'
          }
          reason={reason}
          onPress={save}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** The pages marked, as a range that can be typed, and how many stay. */
function MarkedField({
  value,
  onType,
  onDone,
  problem,
  marked,
  stay,
  onClear,
}: {
  value: string;
  onType: (text: string) => void;
  onDone: (text: string) => void;
  problem: string;
  marked: number;
  stay: number;
  onClear: () => void;
}) {
  const id = useId();
  const saidId = useId();
  // Escape puts back what was there before typing began.
  const before = useRef(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) before.current = value;
  }, [editing, value]);
  return (
    <PanelSection title="Pages to Delete">
      <input
        id={id}
        aria-label="Pages to Delete"
        value={value}
        placeholder="1-3, last"
        spellCheck={false}
        maxLength={4000}
        aria-invalid={problem !== ''}
        aria-describedby={saidId}
        onFocus={() => setEditing(true)}
        onChange={(event) => onType(event.target.value)}
        onBlur={(event) => {
          setEditing(false);
          onDone(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onDone(event.currentTarget.value);
          else if (event.key === 'Escape') {
            event.preventDefault();
            onDone(before.current);
          }
        }}
        className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50"
      />
      <div className="flex items-center justify-between gap-2">
        <p
          id={saidId}
          aria-live="polite"
          className={`text-[12px] tabular-nums ${problem ? 'text-red-600' : 'text-ink-soft'}`}
        >
          {problem ||
            (marked === 0
              ? 'None marked yet.'
              : `${marked.toLocaleString('en-GB')} marked · ${stay.toLocaleString('en-GB')} stay`)}
        </p>
        {marked > 0 && (
          <button
            type="button"
            onClick={onClear}
            className={styles.smallButton}
          >
            Unmark All
          </button>
        )}
      </div>
    </PanelSection>
  );
}
