// Delete Pages: every page of a PDF on a Board, and a click marks a page to
// go. Marked pages stay where they are, struck through and dimmed, so what
// goes and what stays can both be seen until it is saved. The pages marked
// can also be typed as a range ("1-3, last"): clicking and typing are two
// views of one choice, and each updates the other. Pages that look blank
// are found and offered to be marked. Nothing moves or turns here; the
// panel opens Organize PDF with the same file for that. A new PDF is saved
// without the marked pages; the one given is never changed.

import { useContext, useMemo, useState } from 'react';

import { counted, readyDocs } from 'offlane-core/shared/pdf/desk';
import { rangeText } from 'offlane-core/shared/pdf/ranges';
import { type Which, selectWhich } from '../../../shared/pdf/select';
import {
  Board,
  Closer,
  Desk,
  type DeskMore,
  MainButton,
  MarkedField,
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
  useMarking,
  useTabState,
  useThumbHeight,
} from '../../ui';
import { useBlankPages } from './useBlankPages';
import {
  blankToMark,
  deleteReason,
  nameFor,
  runOf,
  stemOf,
} from 'offlane-core/tools/pdf/delete-pages/work';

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
  const [looking, setLooking] = useState<string | null>(null);

  const doc = readyDocs(documents.docs)[0] ?? null;
  const info = doc?.info ?? null;
  const count = info?.pages.length ?? 0;
  const context = useMemo(
    () => ({ count, labels: info?.pages.map((page) => page.label) }),
    [count, info],
  );
  // Clicking and typing are one choice; the Board, the count, the button
  // and a run all go by it.
  const marking = useMarking({
    now: board.history?.now ?? null,
    setBoard: board.setBoard,
    context,
  });
  const { current, marked, shown, choose, mark } = marking;

  const desk = useDeskRun({
    tool,
    documents,
    choices: [marking.field.value, name],
    // What a run does is save a new file: the strip says "Saved …", never
    // that what was made was deleted.
    action: 'Save',
    summary: info ? `${counted(marked.length, 'page')} marked` : '',
  });

  const marks = useMemo(() => {
    const going = new Map<string, 'goes'>();
    if (shown) for (const key of shown.selected) going.set(key, 'goes');
    return going;
  }, [shown]);

  const blank = useBlankPages(info?.id ?? null, info?.version ?? 0, count);
  const toMark = blank ? blankToMark(blank, marked) : [];

  const more: DeskMore = {
    lines: MORE_LINES,
    onChoose: (id) => {
      if (!shown) return;
      if (id === 'none') mark([]);
      else choose(selectWhich(shown, id as Which));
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
              title="Pages to Delete"
              field={marking.field}
              said={
                marked.length === 0
                  ? 'None marked yet.'
                  : `${marked.length.toLocaleString('en-GB')} marked · ${(count - marked.length).toLocaleString('en-GB')} stay`
              }
              marked={marked.length}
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
