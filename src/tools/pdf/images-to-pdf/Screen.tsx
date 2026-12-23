// Images to PDF: the pictures on a Board, each on its sheet of paper as it
// will be in the PDF, in the order they will go. They are put in order by
// dragging, or by the keys and Move To… as any Board's pages are, and
// turned one by one. The panel chooses the paper, which way up it goes and
// the margin round each picture, and whether they make one PDF or one
// each.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import { type ComponentType, useMemo } from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import type { BoardEdit } from '../../../shared/pdf/boardMenu';
import { counted } from 'offlane-core/shared/pdf/desk';
import {
  FACING_CHOICES,
  MARGIN_CHOICES,
  PAPER_CHOICES,
  facingOf,
  makeLabel,
  marginOf,
  paperOf,
  sheetFace,
  shownLayout,
  writeTurns,
} from 'offlane-core/shared/pdf/sheets';
import {
  Board,
  type DeskProps,
  MainButton,
  PanelSection,
  SaveAs,
  SizeSlider,
  Strip,
  type Tool,
  useDeskBoard,
  useDeskRun,
  useTabState,
  useThumbHeight,
} from '../../pdfParts';
import { Choice } from './Choice';
import { usePictures } from './usePictures';

/** The Board lets pictures be moved, turned and left out; a picture can't
 *  be copied or a blank sheet added, as a PDF of pictures has neither. */
const EDITS: ReadonlySet<BoardEdit> = new Set(['move', 'turn', 'remove']);

type PaperName = keyof typeof PAPER_CHOICES;
type FacingName = keyof typeof FACING_CHOICES;
type MarginName = keyof typeof MARGIN_CHOICES;

const PAPERS = Object.keys(PAPER_CHOICES) as PaperName[];
const FACINGS = Object.keys(FACING_CHOICES) as FacingName[];
const MARGINS = Object.keys(MARGIN_CHOICES) as MarginName[];

/** A picture's one page on the Board, keyed after the picture. */
const sheetOf = (key: string, id: string): BoardPage[] => [
  { key: `${key}-0`, doc: id, page: 0, turn: 0, size: [1, 1] },
];

/** A file's name without its extension. */
const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || name;

export function ImagesToPdf({
  tool,
  action,
  DeskView,
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description'>;
  /** The verb of its runs: "Make PDF". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
}) {
  const pictures = usePictures();
  const board = useDeskBoard({
    documents: pictures,
    pagesOf: (key, doc) => sheetOf(key, doc.info.id),
  });
  const [height, setHeight] = useThumbHeight();
  const [pageSize, setPageSize] = useTabState<string>(
    'pageSize',
    'Fit Picture',
  );
  const [orientation, setOrientation] = useTabState<string>(
    'orientation',
    'Automatic',
  );
  const [margins, setMargins] = useTabState<string>('margins', 'None');
  const [each, setEach] = useTabState('each', false);
  const [name, setName] = useTabState('name', '');

  // A choice kept with a session from another version, no longer offered,
  // is read as the first.
  const paper = paperOf(pageSize) ?? 'fit';
  const facing = facingOf(orientation) ?? 'auto';
  const margin = marginOf(margins) ?? 'none';

  const now = board.history?.now ?? null;
  const count = now?.pages.length ?? 0;
  const several = each && count > 1;

  const run = useDeskRun({
    tool,
    documents: pictures,
    choices: [pageSize, orientation, margins, each, name],
    action,
    summary: counted(count, 'picture'),
    unsaved: board.unsaved,
    work: board.work,
    onSaved: board.saved,
  });

  // Each picture's file, by the id its page names.
  const keyOfId = useMemo(
    () =>
      new Map(
        pictures.docs.flatMap((doc) =>
          doc.state === 'ready' ? [[doc.info.id, doc.key] as const] : [],
        ),
      ),
    [pictures.docs],
  );

  // The PDF is named after the picture it starts with, unless named.
  const firstDoc = now?.pages[0]?.doc;
  const firstKey = firstDoc ? keyOfId.get(firstDoc) : undefined;
  const first = pictures.docs.find((doc) => doc.key === firstKey)?.name;

  // What the Board shows: each page the shape of its sheet, and a picture
  // of the sheet drawn here, as it will be saved.
  const { shown, faces } = useMemo(() => {
    if (!now) return { shown: null, faces: new Map<string, string>() };
    const faces = new Map<string, string>();
    const pages = now.pages.map((page) => {
      const key = page.doc === null ? undefined : keyOfId.get(page.doc);
      const look = key === undefined ? undefined : pictures.looks.get(key);
      const layout = shownLayout(look?.aspect ?? Number.NaN, page.turn, {
        paper,
        margin,
        orientation: facing,
      });
      faces.set(page.key, sheetFace(layout, page.turn, look?.url ?? null));
      // The Board turns a page's shape by its turn; the sheet is already
      // as it is seen, so it is given turned back.
      const across = page.turn === 90 || page.turn === 270;
      const [w, h] = layout.page;
      return { ...page, size: (across ? [h, w] : [w, h]) as [number, number] };
    });
    return { shown: { ...now, pages }, faces };
  }, [now, keyOfId, pictures.looks, paper, margin, facing]);

  const press = async () => {
    if (!now) return;
    // Each picture's file and turn, from the same list, so the two always
    // match; a page whose file has gone meanwhile is left out of both.
    const sheets = now.pages.flatMap((page) => {
      const key = page.doc === null ? undefined : keyOfId.get(page.doc);
      return key === undefined ? [] : [{ key, turn: page.turn }];
    });
    await run.run({
      values: {
        // As the panel shows them: a choice no longer offered is the first.
        pageSize: paperOf(pageSize) ? pageSize : PAPERS[0],
        orientation: facingOf(orientation) ? orientation : FACINGS[0],
        margins: marginOf(margins) ? margins : MARGINS[0],
        each,
        name: several ? '' : name,
        turns: writeTurns(sheets.map((sheet) => sheet.turn)),
      },
      keys: sheets.map((sheet) => sheet.key),
      detail: several ? counted(count, 'PDF') : counted(count, 'page'),
    });
  };

  return (
    <div className="flex h-full min-w-0 flex-1">
      <DeskView
        tool={tool}
        documents={pictures}
        kind="image"
        several
        zoom={<SizeSlider height={height} onHeight={setHeight} />}
        history={board.bar}
        holding={board.unsaved || run.working}
        work={
          shown && (
            <Board
              board={shown}
              docs={pictures.infos}
              height={height}
              onHeight={setHeight}
              onBoard={board.setBoard}
              onCommand={board.command}
              onUndo={() => board.bar?.onUndo()}
              onRedo={() => board.bar?.onRedo()}
              edits={EDITS}
              faces={faces}
              label="Pictures, in the order they go"
            />
          )
        }
        panel={
          <>
            <PanelSection title="Page Size">
              <Choice
                label="Page Size"
                value={paperOf(pageSize) ? pageSize : PAPERS[0]}
                choices={PAPERS}
                onChange={setPageSize}
              />
            </PanelSection>
            <PanelSection title="Orientation">
              <Choice
                label="Orientation"
                value={orientation}
                choices={FACINGS}
                // Paper that fits its picture is already the way it is.
                disabled={paper === 'fit'}
                onChange={setOrientation}
              />
            </PanelSection>
            <PanelSection title="Margins">
              <Choice
                label="Margins"
                value={margins}
                choices={MARGINS}
                onChange={setMargins}
              />
            </PanelSection>
            <PanelSection title="Make">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input
                  type="checkbox"
                  checked={each}
                  onChange={(event) => setEach(event.target.checked)}
                  className="size-3.5 accent-brand"
                />
                One PDF per Picture
              </label>
              <p className="text-[12px] text-ink-soft">
                {count > 1
                  ? 'Drag pictures into the order they go. Turn one with its button, or R.'
                  : 'Turn the picture with its button, or R.'}
              </p>
            </PanelSection>
            {!several && (
              <SaveAs
                value={name}
                onChange={setName}
                placeholder={first ? stemOf(first) : 'Pictures'}
              />
            )}
          </>
        }
        main={
          <MainButton
            label={makeLabel(count, each)}
            reason={now && count === 0 ? 'There are no pictures.' : ''}
            onPress={press}
          />
        }
        strip={<Strip run={run} toolId={tool.id} />}
      />
    </div>
  );
}
