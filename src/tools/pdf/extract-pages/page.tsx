// Extract Pages: every page of a PDF on a Board, and a click marks a page to
// take. Marked pages get a ring and a number saying where they go among the
// pages saved: in the PDF's order, or in the order they were marked, as the
// panel chooses. The pages marked can also be typed as a range ("8, 2-4"):
// clicking and typing are two views of one choice. They are saved as one
// PDF or as a PDF each, named by the number under the page; a second copy
// of the PDF without them can be saved by the same run. The PDF given is
// never changed.

import { useMemo, useState } from 'react';

import { counted, readyDocs } from 'offlane-core/shared/pdf/desk';
import { type Which, selectWhich } from '../../../shared/pdf/select';
import {
  Board,
  Closer,
  Desk,
  type DeskMore,
  MainButton,
  MarkedField,
  PanelSection,
  SaveAs,
  SizeSlider,
  Strip,
  type ToolPageProps,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useMarking,
  useTabState,
  useThumbHeight,
} from '../../ui';
import {
  type ExtractChoice,
  FIRST_CHOICE,
  type Into,
  type Order,
  choiceFrom,
  extractReason,
  filesMade,
  nameFor,
  numbersOf,
  orderOf,
  pageName,
  restNameFor,
  restOf,
  runOf,
  stemOf,
} from 'offlane-core/tools/pdf/extract-pages/work';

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

const ORDERS: { id: Order; label: string }[] = [
  { id: 'page', label: 'Page Order' },
  { id: 'marked', label: 'Order Marked' },
];

const INTO: { id: Into; label: string }[] = [
  { id: 'one', label: 'One PDF' },
  { id: 'separate', label: 'Separate PDFs' },
];

export default function ExtractPagesPage({ tool }: ToolPageProps) {
  const documents = useDocuments({ single: true });
  const board = useDeskBoard({ documents });
  const [height, setHeight] = useThumbHeight();
  const [name, setName] = useTabState('name', '');
  const [keptChoice, setChoice] = useTabState<ExtractChoice>(
    'choice',
    FIRST_CHOICE,
  );
  const choice = choiceFrom(keptChoice);
  const order = orderOf(choice);
  const choose = (change: Partial<ExtractChoice>) =>
    setChoice({ ...choice, ...change });
  const [looking, setLooking] = useState<string | null>(null);

  const doc = readyDocs(documents.docs)[0] ?? null;
  const info = doc?.info ?? null;
  const count = info?.pages.length ?? 0;
  const labels = useMemo(() => info?.pages.map((page) => page.label), [info]);
  const context = useMemo(() => ({ count, labels }), [count, labels]);
  // Marks keep the order they were made in, so Order Marked can follow it;
  // in page order they are only numbered differently.
  const marking = useMarking({
    now: board.history?.now ?? null,
    setBoard: board.setBoard,
    context,
    ordered: true,
  });
  const { current, marked, shown, mark } = marking;
  const left = restOf(count, marked).length;

  const desk = useDeskRun({
    tool,
    documents,
    // What a run does is save new files: the strip says "Saved …".
    action: 'Save',
    summary: info ? `${counted(marked.length, 'page')} marked` : '',
  });

  // Each page taken shows where it goes among the pages saved.
  const marks = useMemo(() => {
    const numbers = new Map<string, number>();
    if (!shown) return numbers;
    for (const [at, n] of numbersOf(marked, order)) {
      const key = shown.pages[at]?.key;
      if (key !== undefined) numbers.set(key, n);
    }
    return numbers;
  }, [shown, marked, order]);

  const more: DeskMore = {
    lines: MORE_LINES,
    onChoose: (id) => {
      if (!shown) return;
      if (id === 'none') mark([]);
      else marking.choose(selectWhich(shown, id as Which));
    },
  };

  const reason = info ? extractReason(current, count, choice) : '';
  const files = filesMade(count, marked, choice);
  const fileName = doc?.name ?? 'PDF';

  const save = async () => {
    if (!info || !current.ok) return;
    const request = runOf(
      { count, labels, file: fileName, name },
      marked,
      choice,
    );
    if (!request) return;
    await desk.run({
      values: request.values,
      password: 'password',
      detail:
        choice.into === 'separate'
          ? counted(marked.length, 'PDF')
          : counted(marked.length, 'page'),
    });
  };

  const separate = choice.into === 'separate';
  // The first page taken, to show what a page's own PDF is called.
  const first = marked.length > 0 ? Math.min(...marked) : 0;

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
              onBoard={marking.choose}
              onCommand={() => {}}
              onLook={setLooking}
              edits={NO_EDITS}
              marks={marks}
              marking
              label={`Pages of ${stemOf(fileName)}: those chosen are extracted`}
            />
            {looking && (
              <Closer
                board={shown}
                docs={documents.infos}
                look={looking}
                onLook={setLooking}
                onBoard={marking.choose}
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
              title="Pages to Extract"
              field={marking.field}
              said={
                marked.length === 0
                  ? 'None marked yet.'
                  : `${marked.length.toLocaleString('en-GB')} of ${count.toLocaleString('en-GB')} marked`
              }
              marked={marked.length}
              onClear={() => mark([])}
            />
            <PanelSection title="Files">
              <Choices
                label="Files"
                options={INTO}
                value={choice.into}
                onChoose={(into) => choose({ into })}
              />
              {separate && (
                <p className="text-[12px] text-ink-soft">
                  {`Each page in a PDF of its own, named by its number: ${pageName(
                    name.trim() || stemOf(fileName),
                    first,
                    labels,
                  )}.`}
                </p>
              )}
            </PanelSection>
            {!separate && (
              <PanelSection title="Order">
                <Choices
                  label="Order"
                  options={ORDERS}
                  value={choice.order}
                  onChoose={(order) => choose({ order })}
                />
                <p className="text-[12px] text-ink-soft">
                  {choice.order === 'page'
                    ? 'Pages go in the order they are in the PDF.'
                    : 'Pages go in the order you marked them. The number on each says where.'}
                </p>
              </PanelSection>
            )}
            <PanelSection title="More">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink has-disabled:cursor-default has-disabled:text-ink-faint">
                <input
                  type="checkbox"
                  checked={choice.rest}
                  disabled={marked.length > 0 && left === 0}
                  onChange={(event) => choose({ rest: event.target.checked })}
                  className="size-3.5 cursor-pointer accent-brand disabled:cursor-default"
                />
                Also Save a Copy Without Them
              </label>
              {choice.rest && (
                <p className="text-[12px] text-ink-soft">
                  {marked.length > 0 && left === 0
                    ? 'Every page is marked, so no pages are left for a copy.'
                    : `${restNameFor(fileName)} keeps the other pages. ${stemOf(fileName)} isn’t changed.`}
                </p>
              )}
            </PanelSection>
            <SaveAs
              value={name}
              onChange={setName}
              title={separate ? 'Names Start With' : undefined}
              placeholder={separate ? stemOf(fileName) : nameFor(fileName)}
            />
            {files > 1 && (
              <p className="px-4 text-[12px] text-ink-soft">
                {`${counted(files, 'PDF')} go together in a folder.`}
              </p>
            )}
          </>
        )
      }
      main={
        <MainButton
          label={
            info && marked.length > 0
              ? `Extract ${counted(marked.length, 'Page')}`
              : 'Extract'
          }
          reason={reason}
          onPress={save}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** A choice of two or three, side by side, as one control. */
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
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-lg bg-group p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => onChoose(option.id)}
          className={`h-6.5 flex-1 cursor-pointer rounded-md text-[12px] font-medium ${
            value === option.id
              ? 'bg-white text-ink shadow-float'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
