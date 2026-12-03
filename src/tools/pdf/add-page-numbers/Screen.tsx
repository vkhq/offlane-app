// SPDX-License-Identifier: GPL-3.0-or-later
// Add Page Numbers: a PDF's pages in the Viewer, each with its number shown
// where it will be written, as it will be written, as the choices in the
// panel change: one of nine places, "1", "Page 1", "1 of 12" or "Page 1 of
// 12", the number to start at, the first page left out, and a size. The
// main button counts the pages numbered; the copy it saves has the numbers
// written into its pages, and the PDF given is never changed.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import { type ComponentType, useMemo, useRef, useState } from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../shared/pdf/grid';
import { toPixels } from 'offlane-core/shared/pdf/place';
import {
  MAX_START,
  NUMBER_SIZES,
  type PageNumbers,
  SPOTS,
  SPOT_NAMES,
  numbersOf,
  spotBox,
} from 'offlane-core/shared/pdf/stamp';
import { LINE_HEIGHT } from 'offlane-core/shared/pdf/typing';
import { shownSize } from 'offlane-core/shared/pdf/view';
import {
  type DeskProps,
  MainButton,
  PanelSection,
  SaveAs,
  SelectMenu,
  Strip,
  type Tool,
  Viewer,
  ViewerBar,
  measureText,
  useDeskRun,
  useDocuments,
  usePages,
  useTabState,
  type ViewerState,
} from '../../pdfParts';
import {
  SIZE_CHOICES,
  doneWords,
  mainLabel,
  nameFor,
  readNumbers,
  runValues,
  saveReason,
  sizeName,
  stemOf,
  styleChoices,
} from 'offlane-core/tools/pdf/add-page-numbers/work';

type ScreenTool = Pick<Tool, 'id' | 'name' | 'description'>;

export function AddPageNumbers({
  tool,
  action,
  DeskView,
}: {
  tool: ScreenTool;
  /** The verb of its runs: "Add Page Numbers". */
  action: string;
  /** The Desk to work in: the app's, which knows every tool. */
  DeskView: ComponentType<DeskProps>;
}) {
  const documents = useDocuments({ single: true });
  const doc = readyDocs(documents.docs)[0];
  const info = doc?.info ?? null;
  const which = info ? `${info.id}@${info.version}` : '';
  const pages = useMemo<BoardPage[]>(
    () =>
      info
        ? info.pages.map((page, i) => ({
            key: `${which}-${i}`,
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
  const count = info ? info.pages.length : null;

  // Kept with the tab: the view, the choices and the name.
  const [view, setView] = useTabState<unknown>('view', null);
  const [kept, setKept] = useTabState<unknown>('numbers', null);
  const [name, setName] = useTabState('name', '');
  const numbers = readNumbers(kept);
  const choose = (change: Partial<PageNumbers>) =>
    setKept({ ...numbers, ...change });

  const viewer = usePages({
    pages,
    saved: view ?? undefined,
    onView: setView,
  });
  const desk = useDeskRun({
    tool,
    documents,
    action,
    summary: count === null ? '' : doneWords(numbers, count),
  });
  const reason = count === null ? '' : saveReason(numbers, count);

  const latest = useRef({ numbers, name, count });
  latest.current = { numbers, name, count };
  const save = async () => {
    const now = latest.current;
    if (now.count === null || saveReason(now.numbers, now.count)) return;
    await desk.run({
      values: runValues(now.numbers, now.name),
      password: 'password',
      detail: doneWords(now.numbers, now.count),
    });
  };

  return (
    <div className="flex h-full">
      <DeskView
        tool={tool}
        documents={documents}
        zoom={info ? <ViewerBar viewer={viewer} labels={labels} /> : undefined}
        holding={desk.working}
        work={
          info && (
            <Viewer
              viewer={viewer}
              pages={pages}
              docs={documents.infos}
              label={`Pages of ${stemOf(doc?.name ?? 'PDF')}`}
              layer={
                <NumbersLayer viewer={viewer} pages={pages} numbers={numbers} />
              }
            />
          )
        }
        panel={
          info && (
            <>
              <PanelSection title="Position">
                <SpotGrid
                  spot={numbers.spot}
                  onChoose={(spot) => choose({ spot })}
                />
              </PanelSection>
              <PanelSection title="Numbers">
                <SelectMenu
                  label="Style"
                  hint="How each number is written"
                  value={numbers.style}
                  choices={styleChoices(numbers, count ?? 1)}
                  onChange={(style) =>
                    choose({ style: style as PageNumbers['style'] })
                  }
                  className={menuClass}
                >
                  {styleChoices(numbers, count ?? 1).find(
                    ([style]) => style === numbers.style,
                  )?.[1] ?? ''}
                </SelectMenu>
                <div className="flex items-center gap-2">
                  <StartField
                    value={numbers.start}
                    onChange={(start) => choose({ start })}
                  />
                  <SelectMenu
                    label="Size"
                    hint="How large the numbers are"
                    value={sizeName(numbers.size)}
                    choices={SIZE_CHOICES}
                    onChange={(size) =>
                      choose({
                        size: NUMBER_SIZES[size as keyof typeof NUMBER_SIZES],
                      })
                    }
                    className={`${menuClass} flex-1`}
                  >
                    {SIZE_CHOICES.find(
                      ([size]) => size === sizeName(numbers.size),
                    )?.[1] ?? ''}
                  </SelectMenu>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="accent-brand"
                    checked={numbers.skipFirst}
                    onChange={(event) =>
                      choose({ skipFirst: event.target.checked })
                    }
                  />
                  Skip First Page
                </label>
                <p className="text-[12px] leading-snug text-ink-soft">
                  {numbers.skipFirst
                    ? `The first page has no number; the next one is ${numbers.start}.`
                    : `The first page is ${numbers.start}.`}
                </p>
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
            label={mainLabel(numbers, count)}
            reason={reason}
            onPress={save}
          />
        }
        strip={<Strip run={desk} toolId={tool.id} />}
      />
    </div>
  );
}

const menuClass =
  'h-6.5 min-w-0 shrink-0 cursor-pointer truncate rounded-md px-2 text-left text-[12px] font-medium text-ink ring-1 ring-ink/10 hover:bg-ink/5';

/** The nine places, as a small page with a spot in each, the chosen one
 *  filled. The arrow keys move between them. */
function SpotGrid({
  spot,
  onChoose,
}: {
  spot: PageNumbers['spot'];
  onChoose: (spot: PageNumbers['spot']) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const at = SPOTS.indexOf(spot);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -3,
      ArrowDown: 3,
    };
    const by = step[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = at + by;
    if (next < 0 || next >= SPOTS.length) return;
    if (Math.abs(by) === 1 && Math.floor(next / 3) !== Math.floor(at / 3)) {
      return;
    }
    onChoose(SPOTS[next]);
    buttons.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label="Position"
      onKeyDown={onKeyDown}
      className="grid w-24 grid-cols-3 gap-1 self-start rounded-lg bg-white p-1.5 shadow-float ring-1 ring-ink/10"
    >
      {SPOTS.map((one, i) => {
        const on = one === spot;
        return (
          <button
            key={one}
            ref={(element) => {
              buttons.current[i] = element;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={SPOT_NAMES[one]}
            title={SPOT_NAMES[one]}
            tabIndex={on ? 0 : -1}
            onClick={() => onChoose(one)}
            className="grid h-8 cursor-pointer place-items-center rounded outline-none hover:bg-ink/5 focus-visible:ring-3 focus-visible:ring-accent"
          >
            <span
              className={`block h-1.5 w-4 rounded-full ${
                on ? 'bg-brand' : 'bg-ink/15'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

/** The number the first page numbered gets: whole, from 0. What is typed
 *  shows as typed, and is taken once it is such a number; leaving the
 *  field puts back the number taken. */
function StartField({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="flex h-6.5 shrink-0 items-center gap-1.5 text-[12px] text-ink-soft">
      Start At
      <input
        type="text"
        inputMode="numeric"
        maxLength={5}
        value={typed ?? String(value)}
        onChange={(event) => {
          const text = event.target.value;
          setTyped(text);
          if (/^\d{1,5}$/.test(text) && Number(text) <= MAX_START) {
            onChange(Number(text));
          }
        }}
        onBlur={() => setTyped(null)}
        className="h-6.5 w-16 rounded-md bg-group px-2 text-[12px] text-ink tabular-nums outline-none focus:ring-3 focus:ring-accent"
      />
    </label>
  );
}

/** Each page's number drawn over it, where and as it will be written. */
function NumbersLayer({
  viewer,
  pages,
  numbers,
}: {
  viewer: ViewerState;
  pages: readonly BoardPage[];
  numbers: PageNumbers;
}) {
  const { layout, drawn } = viewer;
  const texts = useMemo(
    () => numbersOf(numbers, pages.length),
    [numbers, pages.length],
  );
  const shown: number[] = [];
  for (let page = drawn.first; page < drawn.last; page++) shown.push(page);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {shown.map((page) => {
        const text = texts[page];
        const box = layout.boxes[page];
        const one = pages[page];
        if (!text || !box || !one) return null;
        const size = numbers.size;
        const height = size * LINE_HEIGHT;
        const at = spotBox(
          numbers.spot,
          shownSize(one),
          measureText(text, size),
          height,
        );
        const rect = toPixels(at, box, layout.scale);
        return (
          <div
            key={page}
            className="absolute leading-[1.2] whitespace-pre text-black"
            style={{
              left: rect.x,
              top: rect.y,
              fontSize: size * layout.scale,
            }}
          >
            {text}
          </div>
        );
      })}
    </div>
  );
}
