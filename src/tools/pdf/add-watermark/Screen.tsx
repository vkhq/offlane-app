// SPDX-License-Identifier: GPL-3.0-or-later
// Add Watermark: a PDF's pages in the Viewer, each with the watermark shown
// across it as it will be written, as the choices in the panel change:
// words or a picture, its size, its angle, how strong it is, and every page
// or those typed. The main button counts the pages it goes on; the copy it
// saves has the watermark written into those pages, and the PDF given is
// never changed. A picture is sent beside the run as a file, by token: the
// page never has its path.
//
// Kept apart from page.tsx, which gives it the app's Desk, so the bench can
// show it with its own.

import {
  type ComponentType,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../shared/pdf/grid';
import { IMAGE_ACCEPT, isPictureFile } from '../../../shared/pictureFiles';
import { toPixels } from 'offlane-core/shared/pdf/place';
import {
  MAX_WATERMARK_TEXT,
  type Watermark,
  type WatermarkSize,
  middleBox,
  watermarkSize,
  watermarked,
} from 'offlane-core/shared/pdf/stamp';
import { LINE_HEIGHT } from 'offlane-core/shared/pdf/typing';
import { shownSize } from 'offlane-core/shared/pdf/view';
import {
  type DeskItem,
  type DeskProps,
  type Item,
  MainButton,
  PanelSection,
  SaveAs,
  SelectMenu,
  Strip,
  type Tool,
  Viewer,
  ViewerBar,
  type ViewerState,
  itemPreview,
  measureText,
  smallButton,
  useDeskRun,
  useDocuments,
  usePages,
  useTabState,
} from '../../pdfParts';
import {
  ANGLES,
  STRENGTHS,
  type WatermarkChoice,
  doneWords,
  mainLabel,
  nameFor,
  readChoice,
  runValues,
  saveReason,
  stemOf,
  watermarkOf,
} from 'offlane-core/tools/pdf/add-watermark/work';

type ScreenTool = Pick<Tool, 'id' | 'name' | 'description'>;

/** Each angle as a class that turns the watermark on the screen: CSS turns
 *  clockwise, and a watermark's angle is anticlockwise. Written out whole
 *  so the styles are made for each. */
const TURN_CLASSES: Record<number, string> = {
  [-90]: 'rotate-90',
  [-75]: 'rotate-75',
  [-60]: 'rotate-60',
  [-45]: 'rotate-45',
  [-30]: 'rotate-30',
  [-15]: 'rotate-15',
  0: 'rotate-0',
  15: '-rotate-15',
  30: '-rotate-30',
  45: '-rotate-45',
  60: '-rotate-60',
  75: '-rotate-75',
  90: '-rotate-90',
};

/** Each strength as a class, written out whole for the same reason. */
const STRENGTH_CLASSES: Record<number, string> = {
  5: 'opacity-5',
  10: 'opacity-10',
  15: 'opacity-15',
  20: 'opacity-20',
  25: 'opacity-25',
  30: 'opacity-30',
  35: 'opacity-35',
  40: 'opacity-40',
  45: 'opacity-45',
  50: 'opacity-50',
  55: 'opacity-55',
  60: 'opacity-60',
  65: 'opacity-65',
  70: 'opacity-70',
  75: 'opacity-75',
  80: 'opacity-80',
  85: 'opacity-85',
  90: 'opacity-90',
  95: 'opacity-95',
  100: 'opacity-100',
};

const SIZE_CHOICES: [WatermarkSize, string][] = [
  ['small', 'Small'],
  ['medium', 'Medium'],
  ['large', 'Large'],
];

/** What is known of the picture: its small picture as a data: URL, and
 *  its shape, width over height; null for each until they come, or if they
 *  can't be had. */
interface Look {
  url: string | null;
  aspect: number | null;
}

/** The look of `item`, asked of main (the same small picture History
 *  shows); null while there is no item. */
function usePictureLook(item: DeskItem | null): Look | null {
  const [look, setLook] = useState<{ item: DeskItem; look: Look } | null>(null);
  useEffect(() => {
    if (!item) return;
    let live = true;
    const done = (found: Look) => {
      if (live) setLook({ item, look: found });
    };
    itemPreview(item)
      .then(({ thumbnail }) => {
        if (!thumbnail) return done({ url: null, aspect: null });
        const image = new Image();
        image.onload = () =>
          done({
            url: thumbnail,
            aspect:
              image.naturalWidth > 0 && image.naturalHeight > 0
                ? image.naturalWidth / image.naturalHeight
                : null,
          });
        image.onerror = () => done({ url: null, aspect: null });
        image.src = thumbnail;
      })
      .catch(() => done({ url: null, aspect: null }));
    return () => {
      live = false;
    };
  }, [item]);
  if (!item) return null;
  return look?.item === item ? look.look : { url: null, aspect: null };
}

export function AddWatermark({
  tool,
  action,
  DeskView,
}: {
  tool: ScreenTool;
  /** The verb of its runs: "Add Watermark". */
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
  // The PDF's own labels, for pages typed by them.
  const ownLabels = useMemo(
    () =>
      info?.pages.some((page) => page.label)
        ? info.pages.map((page) => page.label)
        : undefined,
    [info],
  );
  const count = info ? info.pages.length : null;

  // Kept with the tab: the view, the choices, the picture and the name.
  const [view, setView] = useTabState<unknown>('view', null);
  const [kept, setKept] = useTabState<unknown>('watermark', null);
  const [stored, setStored] = useTabState<Item | null>('picture', null);
  const [name, setName] = useTabState('name', '');
  const choice = readChoice(kept);
  const choose = (change: Partial<WatermarkChoice>) =>
    setKept({ ...choice, ...change });
  const picture = stored !== null && typeof stored !== 'string' ? stored : null;
  const look = usePictureLook(picture);

  const made = count === null ? null : watermarkOf(choice, count, ownLabels);
  const watermark = made && 'watermark' in made ? made.watermark : null;
  const reason =
    count === null
      ? ''
      : saveReason(choice, count, picture !== null, ownLabels);

  const viewer = usePages({
    pages,
    saved: view ?? undefined,
    onView: setView,
  });
  const desk = useDeskRun({
    tool,
    documents,
    choices: [kept, picture?.name, name],
    action,
    summary: count === null ? '' : doneWords(watermark, count),
  });

  const latest = useRef({ choice, name, count, picture, ownLabels });
  latest.current = { choice, name, count, picture, ownLabels };
  const save = async () => {
    const now = latest.current;
    if (now.count === null) return;
    const hasPicture = now.picture !== null;
    if (saveReason(now.choice, now.count, hasPicture, now.ownLabels)) return;
    const result = watermarkOf(now.choice, now.count, now.ownLabels);
    if (!('watermark' in result)) return;
    await desk.run({
      values: runValues(result.watermark, now.name),
      password: 'password',
      detail: doneWords(result.watermark, now.count),
      ...(now.choice.mode === 'picture' &&
        now.picture && { attachments: { picture: now.picture } }),
    });
  };

  // A picture chosen with the picker.
  const picker = useRef<HTMLInputElement>(null);
  const chosen = (files: FileList | null) => {
    const file = files?.[0];
    // A camera RAW file is a picture too, though its type is often empty.
    if (!file || !isPictureFile(file)) return;
    setStored(file);
    choose({ mode: 'picture' });
  };

  return (
    <div className="flex h-full min-w-0 flex-1">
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
                watermark && (
                  <WatermarkLayer
                    viewer={viewer}
                    pages={pages}
                    watermark={watermark}
                    choice={choice}
                    picture={choice.mode === 'picture' ? look : null}
                  />
                )
              }
            />
          )
        }
        panel={
          info && (
            <>
              <PanelSection title="Watermark">
                <div
                  role="radiogroup"
                  aria-label="Watermark Kind"
                  className="flex rounded-lg bg-group p-0.5"
                >
                  {(['text', 'picture'] as const).map((mode) => {
                    const on = choice.mode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => choose({ mode })}
                        className={`h-6 flex-1 rounded-md text-[12px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-accent ${
                          on
                            ? 'bg-raised text-ink shadow-float'
                            : 'text-ink-soft'
                        }`}
                      >
                        {mode === 'text' ? 'Text' : 'Picture'}
                      </button>
                    );
                  })}
                </div>
                {choice.mode === 'text' ? (
                  <input
                    type="text"
                    aria-label="Watermark Words"
                    value={choice.text}
                    maxLength={MAX_WATERMARK_TEXT}
                    placeholder="DRAFT"
                    onChange={(event) => choose({ text: event.target.value })}
                    className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] text-ink outline-none focus:ring-3 focus:ring-accent"
                  />
                ) : (
                  <div className="flex min-w-0 items-center gap-2">
                    {look?.url ? (
                      <img
                        src={look.url}
                        alt=""
                        className="size-10 shrink-0 rounded-md bg-group object-contain"
                      />
                    ) : (
                      <span className="size-10 shrink-0 rounded-md bg-group" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink-soft">
                      {picture ? picture.name : 'No picture chosen'}
                    </span>
                    <button
                      type="button"
                      className={smallButton}
                      onClick={() => picker.current?.click()}
                    >
                      {picture ? 'Change…' : 'Choose…'}
                    </button>
                    <input
                      ref={picker}
                      type="file"
                      accept={IMAGE_ACCEPT}
                      hidden
                      onChange={(event) => {
                        chosen(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-[12px] text-ink-soft">
                    Size
                  </span>
                  <SelectMenu
                    label="Size"
                    hint="How much of each page it spans"
                    value={choice.size}
                    choices={SIZE_CHOICES}
                    onChange={(size) => choose({ size: size as WatermarkSize })}
                    className="h-6.5 min-w-0 flex-1 truncate rounded-md px-2 text-left text-[12px] font-medium text-ink ring-1 ring-ink/10"
                  >
                    {SIZE_CHOICES.find(([size]) => size === choice.size)?.[1]}
                  </SelectMenu>
                </div>
                <Slider
                  label="Angle"
                  values={ANGLES}
                  value={choice.angle}
                  words={(angle) => `${angle}°`}
                  onChange={(angle) => choose({ angle })}
                />
                <Slider
                  label="Strength"
                  values={STRENGTHS}
                  value={choice.strength}
                  words={(strength) => `${strength}%`}
                  onChange={(strength) => choose({ strength })}
                />
              </PanelSection>
              <PanelSection title="Pages">
                <div
                  role="radiogroup"
                  aria-label="Pages"
                  className="flex flex-col gap-1.5"
                >
                  {(['all', 'chosen'] as const).map((which) => (
                    <label
                      key={which}
                      className="flex items-center gap-2 text-[13px]"
                    >
                      <input
                        type="radio"
                        name="watermark-pages"
                        className="accent-brand"
                        checked={choice.pages === which}
                        onChange={() => choose({ pages: which })}
                      />
                      {which === 'all' ? 'All Pages' : 'Pages Typed'}
                    </label>
                  ))}
                </div>
                {choice.pages === 'chosen' && (
                  <input
                    type="text"
                    aria-label="Pages to Watermark"
                    value={choice.range}
                    maxLength={4000}
                    placeholder="1-3, 8, last"
                    onChange={(event) => choose({ range: event.target.value })}
                    className="h-7.5 rounded-lg bg-group px-2.5 text-[13px] text-ink outline-none focus:ring-3 focus:ring-accent"
                  />
                )}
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
            label={mainLabel(watermark, count)}
            reason={reason}
            onPress={save}
          />
        }
        strip={<Strip run={desk} toolId={tool.id} />}
      />
    </div>
  );
}

/** A slider over a few values, with the one chosen in words beside it. */
function Slider({
  label,
  values,
  value,
  words,
  onChange,
}: {
  label: string;
  values: readonly number[];
  value: number;
  words: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const at = Math.max(0, values.indexOf(value));
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-16 shrink-0 text-[12px] text-ink-soft">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={values.length - 1}
        step={1}
        value={at}
        aria-valuetext={words(value)}
        onChange={(event) => {
          const next = values[Number(event.target.value)];
          if (next !== undefined) onChange(next);
        }}
        className="min-w-0 flex-1 accent-brand"
      />
      <span className="w-10 shrink-0 text-right text-[12px] text-ink tabular-nums">
        {words(value)}
      </span>
    </div>
  );
}

/** The watermark drawn over each page it goes on, where and as it will be
 *  written. */
function WatermarkLayer({
  viewer,
  pages,
  watermark,
  choice,
  picture,
}: {
  viewer: ViewerState;
  pages: readonly BoardPage[];
  watermark: Watermark;
  choice: WatermarkChoice;
  /** The picture's look, for a picture watermark; null for words. */
  picture: Look | null;
}) {
  const { layout, drawn } = viewer;
  // How wide the words are at a size of one point.
  const em = useMemo(
    () => (watermark.text ? measureText(watermark.text, 100) / 100 : 0),
    [watermark.text],
  );
  const aspect = picture ? picture.aspect : em / LINE_HEIGHT;
  if (!aspect || !(aspect > 0)) return null;
  if (picture && !picture.url) return null;
  const turn = TURN_CLASSES[choice.angle] ?? '';
  const strength = STRENGTH_CLASSES[choice.strength] ?? '';
  const shown: number[] = [];
  for (let page = drawn.first; page < drawn.last; page++) {
    if (watermarked(watermark, page)) shown.push(page);
  }
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {shown.map((page) => {
        const box = layout.boxes[page];
        const one = pages[page];
        if (!box || !one) return null;
        const size = shownSize(one);
        const [width, height] = watermarkSize(
          size,
          aspect,
          watermark.angle,
          watermark.share,
        );
        const rect = toPixels(
          middleBox(size, width, height),
          box,
          layout.scale,
        );
        const place = {
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
        };
        return picture?.url ? (
          <img
            key={page}
            src={picture.url}
            alt=""
            className={`absolute object-fill ${turn} ${strength}`}
            style={place}
          />
        ) : (
          <div
            key={page}
            className={`absolute text-center leading-[1.2] whitespace-pre text-black ${turn} ${strength}`}
            style={{
              ...place,
              fontSize: (height / LINE_HEIGHT) * layout.scale,
            }}
          >
            {watermark.text}
          </div>
        );
      })}
    </div>
  );
}
