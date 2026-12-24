// PDF to Images' screen: the PDF's pages, each ticked to be saved (all of
// them to start with), and beside them the format, the resolution, the
// pages as a range that can be typed, the size in pixels of the page in
// focus, and how many pictures it makes and roughly how big. Ticking pages
// and typing a range are two views of one choice: each updates the other.
//
// A run on a locked PDF names its password by a ticket for the password
// main already holds; the page never has it.

import { useId, useMemo, useState } from 'react';

import type { Board as BoardState } from 'offlane-core/shared/pdf/board';
import { counted, readyDocs } from 'offlane-core/shared/pdf/desk';
import { sizeWords } from 'offlane-core/shared/pdf/compress';
import { parseRanges, rangeText } from 'offlane-core/shared/pdf/ranges';
import { selectPlaces, selectedPlaces } from '../../../shared/pdf/select';
import {
  Board,
  Desk,
  MainButton,
  PanelSection,
  SizeSlider,
  Strip,
  type ToolPageProps,
  dropPdfs,
  styles,
  useDeskBoard,
  useDeskRun,
  useDocuments,
  useDraft,
  useTabState,
  useThumbHeight,
  withStep,
} from '../../ui';
import {
  FORMATS,
  type FormatName,
  RESOLUTIONS,
  type ResolutionName,
  picturePixels,
  picturesOf,
} from 'offlane-core/tools/pdf/pdf-to-images/choices';
import { options } from 'offlane-core/tools/pdf/pdf-to-images/options';

/** Nothing moves, turns or goes here: pages are only chosen. */
const NO_EDITS = new Set<never>();

/**
 * As a later step on a canvas, after a tool that made a PDF: the format,
 * the resolution and the pages as a range, plainly, and the button. A PDF
 * made by an earlier step is never locked (only Add Password locks one,
 * on a Desk of its own), so no password is asked for there.
 */
export default withStep(PdfToImages, {
  input: dropPdfs(),
  options: {
    format: options.format,
    resolution: options.resolution,
    pages: options.pages,
  },
  action: 'Export Images',
});

function PdfToImages({ tool }: ToolPageProps) {
  const documents = useDocuments({ single: true });
  const board = useDeskBoard({ documents });
  const [height, setHeight] = useThumbHeight();
  const [format, setFormat] = useTabState<string>(
    'format',
    options.format.value,
  );
  const [resolution, setResolution] = useTabState<string>(
    'resolution',
    options.resolution.value,
  );
  // The pages chosen, as a range; empty is every page.
  const [pages, setPages] = useTabState('pages', '');
  const desk = useDeskRun({
    tool,
    documents,
    choices: [format, resolution, pages],
    action: 'Export Images',
  });
  // What is being typed in the range field, until it is left.
  const [typing, setTyping] = useState<string | null>(null);
  const keepTyped = (text: string) => {
    setTyping(null);
    setPages(text.trim());
  };
  useDraft(typing !== null && typing.trim() !== pages, () =>
    keepTyped(typing ?? ''),
  );

  const doc = readyDocs(documents.docs)[0] ?? null;
  const info = doc?.info ?? null;
  const context = useMemo(
    () => ({
      count: info?.pages.length ?? 0,
      labels: info?.pages.map((page) => page.label),
    }),
    [info],
  );
  const read = useMemo(
    () => (pages.trim() === '' ? null : parseRanges(pages, context)),
    [pages, context],
  );
  const chosen = useMemo(() => {
    if (!info) return [];
    if (read === null) return info.pages.map((_, at) => at);
    return read.ok ? [...read.pages].sort((a, b) => a - b) : [];
  }, [info, read]);

  // The Board shows the range: its choice is always the pages typed.
  const now = board.history?.now ?? null;
  const shown = useMemo<BoardState | null>(
    // Places on the Board count from 1; pages from 0.
    () =>
      now
        ? selectPlaces(
            now,
            chosen.map((at) => at + 1),
          )
        : null,
    [now, chosen],
  );
  const choose = (next: BoardState) => {
    board.setBoard(next);
    const places = selectedPlaces(next).map((place) => place - 1);
    setTyping(null);
    setPages(places.length === context.count ? '' : rangeText(places, context));
  };

  const formatName = (
    Object.hasOwn(FORMATS, format) ? format : 'PNG'
  ) as FormatName;
  const resolutionName = (
    Object.hasOwn(RESOLUTIONS, resolution) ? resolution : '150 dpi'
  ) as ResolutionName;
  const dpi = RESOLUTIONS[resolutionName];
  const made = info
    ? picturesOf(
        chosen.map((at) => [info.pages[at].width, info.pages[at].height]),
        dpi,
        FORMATS[formatName],
      )
    : { count: 0, bytes: 0, tooBig: [] };

  // The page in focus, or the first chosen: its size in pixels.
  const focusPlace =
    shown?.focus && now
      ? now.pages.findIndex((page) => page.key === shown.focus)
      : -1;
  const sizedAt = focusPlace >= 0 ? focusPlace : (chosen[0] ?? 0);
  const sized = info?.pages[sizedAt];
  const pixels = sized && picturePixels(sized.width, sized.height, dpi);

  const problem = read && !read.ok ? read.problem.message : '';
  const reason =
    problem ||
    (info && chosen.length === 0 ? 'Choose a page first.' : '') ||
    (info && made.count === 0 && chosen.length > 0
      ? `These pages are too big at ${dpi} dpi. Choose a lower resolution.`
      : '');
  const label = `Export ${counted(Math.max(made.count, 0), 'Image')}`;

  return (
    <Desk
      tool={tool}
      documents={documents}
      zoom={<SizeSlider height={height} onHeight={setHeight} />}
      holding={desk.working}
      work={
        shown &&
        info && (
          <Board
            board={shown}
            docs={documents.infos}
            height={height}
            onHeight={setHeight}
            onBoard={choose}
            onCommand={() => {}}
            edits={NO_EDITS}
            label={`Pages of ${doc?.name ?? 'the PDF'}`}
          />
        )
      }
      panel={
        <>
          <Choice
            title="Format"
            choices={Object.keys(FORMATS)}
            value={formatName}
            onChange={setFormat}
          />
          <Choice
            title="Resolution"
            choices={Object.keys(RESOLUTIONS)}
            value={resolutionName}
            onChange={setResolution}
          />
          <PagesField
            value={typing ?? pages}
            onType={setTyping}
            onDone={keepTyped}
            problem={problem}
            chosen={chosen.length}
            all={context.count}
          />
          {info && (
            <PanelSection title="Pictures">
              <p className="text-[12px] text-ink-soft tabular-nums">
                {pixels
                  ? `Page ${sized.label}: ${pixels[0].toLocaleString('en-GB')} × ${pixels[1].toLocaleString('en-GB')} px`
                  : ''}
              </p>
              <p className="text-[12px] text-ink-soft tabular-nums">
                {made.count > 0
                  ? `${counted(made.count, 'picture')}, roughly ${sizeWords(made.bytes)}`
                  : 'No pictures'}
                {made.count > 1 ? `, in a folder named after the PDF.` : '.'}
              </p>
              {made.tooBig.length > 0 && (
                <p className="text-[12px] text-ink-soft">
                  {counted(made.tooBig.length, 'page')} would be over 12,000
                  pixels a side, so{' '}
                  {made.tooBig.length === 1 ? 'it is' : 'they are'} left out.
                </p>
              )}
            </PanelSection>
          )}
        </>
      }
      main={
        <MainButton
          label={label}
          reason={reason}
          onPress={async () => {
            if (!info) return;
            const values: Record<string, string> = {
              format: formatName,
              resolution: resolutionName,
              pages: pages.trim(),
            };
            // A locked PDF's password stays in main: the run names it by a
            // ticket good for this run.
            if (info.encrypted === 'password') {
              try {
                values.password = await window.pdf.setSecret(info.id, '');
              } catch {
                // Without it the run says plainly that the PDF is locked.
              }
            }
            await desk.run({
              values,
              detail: counted(made.count, 'picture'),
            });
          }}
        />
      }
      strip={<Strip run={desk} toolId={tool.id} />}
    />
  );
}

/** A few choices side by side, one of them on. */
function Choice({
  title,
  choices,
  value,
  onChange,
}: {
  title: string;
  choices: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <PanelSection title={title}>
      <div
        role="radiogroup"
        aria-label={title}
        className="flex rounded-lg bg-group p-0.5"
      >
        {choices.map((choice) => {
          const on = choice === value;
          return (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(choice)}
              className={`h-6.5 flex-1 rounded-md text-[12px] font-medium ${
                on ? 'bg-raised text-ink shadow-float' : 'text-ink-soft'
              }`}
            >
              {choice}
            </button>
          );
        })}
      </div>
    </PanelSection>
  );
}

/** The pages chosen, as a range that can be typed. */
function PagesField({
  value,
  onType,
  onDone,
  problem,
  chosen,
  all,
}: {
  value: string;
  onType: (text: string) => void;
  onDone: (text: string) => void;
  problem: string;
  chosen: number;
  all: number;
}) {
  const id = useId();
  const problemId = useId();
  return (
    <PanelSection title="Pages">
      <input
        id={id}
        aria-label="Pages"
        value={value}
        placeholder="All"
        spellCheck={false}
        aria-invalid={problem !== ''}
        aria-describedby={problemId}
        onChange={(event) => onType(event.target.value)}
        onBlur={(event) => onDone(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onDone(event.currentTarget.value);
        }}
        className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent"
      />
      <div className="flex items-center justify-between gap-2">
        <p id={problemId} className="text-[12px] text-ink-soft">
          {problem || `${chosen} of ${counted(all, 'page')} chosen`}
        </p>
        {chosen < all && (
          <button
            type="button"
            onClick={() => onDone('')}
            className={styles.smallButton}
          >
            Choose All
          </button>
        )}
      </div>
    </PanelSection>
  );
}
