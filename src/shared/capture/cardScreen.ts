// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards on screen, as main and the cards' pages speak of them.
// The stack itself (which cards there are, how long each stays, which one
// the keyboard reaches, what a key does and what each action does) is the
// core's; here is only what drawing it needs: the messages between main and
// the pages, what a page is told, where the windows go, the words, and the
// checks of what a page and the core send.
//
// A page never gets a capture's file: only its id, a picture of it, and
// words.
//
// Pure: no Electron, Node or React here.
import {
  type CardAction,
  type CardSent,
  type CardStack,
  type CaptureCard,
  isCardAction,
  MAX_CARDS,
  MAX_PINS,
  offeredOn,
} from 'offlane-core/shared/capture/card';
import {
  type Capture,
  type CaptureOptions,
  type CaptureTaken,
  isCaptureDelay,
  isCaptureId,
  MAX_SCALE,
} from 'offlane-core/shared/capture/types';

export const CAPTURE_SCREEN_IPC = {
  /** main → the cards' page: what it shows (CardsView), or null for
   *  nothing. */
  cards: 'capture:cards-view',
  /** main → a pinned picture's page: what it shows (PinView). */
  pin: 'capture:pin-view',
  /** main → the scrolling preview's page: what it shows (PreviewView), or
   *  null for nothing. */
  preview: 'capture:preview-view',
  /** page → main, one way: something done to a card or a pin (ScreenAct),
   *  checked by main against the windows it made. */
  act: 'capture:screen-act',
  /** main → the launcher's panel: whether capture cards are on screen, so
   *  it lists Go to Capture Cards only then. Sent as that changes, and
   *  each time the panel shows. */
  shown: 'capture:cards-shown',
} as const;

/** The launcher's command that gives the capture cards the keys, listed
 *  while cards are on screen: the way in for those who don't use the
 *  pointer, with no key taken from other apps. The app's own, not the
 *  core's, so only the panel lists it, and main answers it. The menu bar
 *  icon's menu offers the same while cards show. */
export const GO_TO_CARDS = {
  id: 'command:capture-cards',
  title: 'Go to Capture Cards',
  keywords: ['capture cards', 'screenshot', 'keyboard', 'focus'],
} as const;

/** Settings › Launcher › Captures: the choices for captures taken from the
 *  launcher and by hotkey, as the core keeps them. */
export const CAPTURE_OPTIONS_IPC = {
  get: 'capture:options',
  set: 'capture:set-options',
} as const;

// ---- What the pages are told

/** Where a note was meant: a thing done, or a thing that failed. */
export type NoteTone = 'done' | 'error';

export interface ScreenNote {
  text: string;
  tone: NoteTone;
}

/** A card, as its page draws it: its picture, the words VoiceOver reads,
 *  whether the pointer or the keyboard is on it, and a note of what was
 *  just done to it. */
export interface CardView {
  id: string;
  label: string;
  /** A small copy of the picture, as a data URL; null until it is read. */
  picture: string | null;
  held: boolean;
  /** The card the keys reach, while the cards' window has them. */
  keys: boolean;
  note: ScreenNote | null;
  /** Where its capture was sent, and how that went, a line each; none for
   *  a card not sent on (sentLines). */
  sent: string[];
}

/** The cards' window, top to bottom: the oldest card at the top and the
 *  newest by the corner. `note` is of a card that has gone. */
export interface CardsView {
  cards: CardView[];
  note: ScreenNote | null;
  /** Whether the window has the keys. */
  focused: boolean;
}

/** A pinned picture, as its own window draws it. */
export interface PinView {
  id: string;
  label: string;
  picture: string | null;
  note: ScreenNote | null;
}

/** A scrolling capture's picture so far, as its preview draws it. */
export interface PreviewView {
  picture: string | null;
  /** The long picture's size so far, in pixels. */
  width: number;
  height: number;
  /** Offlane can't scroll for the person until it is allowed in
   *  Accessibility. */
  needsAccess: boolean;
}

// ---- What the pages send

/** A point in a page, in points from its top left. */
export interface PagePoint {
  x: number;
  y: number;
}

/** What a card's or a pin's page asks of main: an action by its name; a
 *  drag of its file into another app; its menu, at the point in the page
 *  where it was asked for when that wasn't by the pointer (VoiceOver
 *  pressed its button, say); a key pressed, as the core names keys; Tab or
 *  ⇧Tab; the pointer on a card or off it; and the pointer over any card at
 *  all, so that clicks between them go through. */
export type ScreenAct =
  | { do: 'act'; id: string; action: PageAction }
  | { do: 'drag'; id: string }
  | { do: 'menu'; id: string; at?: PagePoint }
  | { do: 'key'; id: string; key: string }
  | { do: 'tab'; back: boolean }
  | { do: 'hold'; id: string; on: boolean; by: HoldBy }
  | { do: 'over'; on: boolean };

/** What is on a card: the pointer, or the focus, which VoiceOver moves
 *  as it reads, as well as the keys. */
export type HoldBy = 'pointer' | 'focus';

/** The actions a page names itself. A drag goes by its own message, and a
 *  recipe is picked from a card's menu, which only main shows. */
export type PageAction = Exclude<CardAction, 'drag' | 'recipe'>;

/** The longest key name taken from a page: "⌃⌥⇧⌘⌫" and a little more. */
const MAX_KEY = 12;

/** The farthest a point in a page may be from its top left: far more
 *  than any card's or pin's window is wide or tall. */
const MAX_POINT = 20_000;

/** A point in a page, checked and made whole; null for anything else. */
function pagePointOf(raw: unknown): PagePoint | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { x, y } = raw as Record<string, unknown>;
  const fits = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_POINT;
  return fits(x) && fits(y) ? { x: Math.round(x), y: Math.round(y) } : null;
}

/** A page's message, checked; null for anything else. */
export function screenActOf(raw: unknown): ScreenAct | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const act = raw as Record<string, unknown>;
  switch (act.do) {
    case 'act':
      return isCaptureId(act.id) &&
        isCardAction(act.action) &&
        act.action !== 'drag' &&
        act.action !== 'recipe'
        ? { do: 'act', id: act.id, action: act.action }
        : null;
    case 'drag':
      return isCaptureId(act.id) ? { do: 'drag', id: act.id } : null;
    case 'menu': {
      if (!isCaptureId(act.id)) return null;
      if (act.at === undefined) return { do: 'menu', id: act.id };
      const at = pagePointOf(act.at);
      return at ? { do: 'menu', id: act.id, at } : null;
    }
    case 'key':
      return isCaptureId(act.id) &&
        typeof act.key === 'string' &&
        act.key.length > 0 &&
        act.key.length <= MAX_KEY
        ? { do: 'key', id: act.id, key: act.key }
        : null;
    case 'tab':
      return typeof act.back === 'boolean'
        ? { do: 'tab', back: act.back }
        : null;
    case 'hold': {
      // The pointer, where a page doesn't say.
      const by = act.by ?? 'pointer';
      return isCaptureId(act.id) &&
        typeof act.on === 'boolean' &&
        (by === 'pointer' || by === 'focus')
        ? { do: 'hold', id: act.id, on: act.on, by }
        : null;
    }
    case 'over':
      return typeof act.on === 'boolean' ? { do: 'over', on: act.on } : null;
    default:
      return null;
  }
}

/** A key as a page saw it. */
export interface KeyPress {
  key: string;
  code: string;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** A key's name as the core writes it in its lists of keys ("⌘C", "⇧⌘C",
 *  "⌘⌫", "Esc"); null for Tab and for a key alone that names nothing. A
 *  letter is read from where it is on the keyboard, so ⌥ or another
 *  layout doesn't change it. */
export function keyNameOf(press: KeyPress): string | null {
  const letter = /^Key([A-Z])$/.exec(press.code)?.[1];
  const named =
    letter ??
    (press.key === 'Backspace' || press.key === 'Delete'
      ? '⌫'
      : press.key === 'Escape'
        ? 'Esc'
        : null);
  if (named === null) return null;
  const mods =
    (press.ctrlKey ? '⌃' : '') +
    (press.altKey ? '⌥' : '') +
    (press.shiftKey ? '⇧' : '') +
    (press.metaKey ? '⌘' : '');
  return named === 'Esc' && mods === '' ? 'Esc' : `${mods}${named}`;
}

// ---- What the core sends

/** A side of a picture in pixels. */
const isSide = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) >= 1;

/** What a picture may have been taken of, as the core says it. */
const TAKENS: ReadonlySet<unknown> = new Set<CaptureTaken>([
  'area',
  'window',
  'screen',
]);

/** A capture as the core sent it, checked; null for one that doesn't fit. */
export function captureOfWire(raw: unknown): Capture | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, kind, width, height, scale, app, taken, at } = raw as Record<
    string,
    unknown
  >;
  if (!isCaptureId(id)) return null;
  if (kind !== 'picture' && kind !== 'recording') return null;
  if (!isSide(width) || !isSide(height)) return null;
  if (typeof scale !== 'number' || !(scale > 0) || scale > MAX_SCALE) {
    return null;
  }
  if (!Number.isSafeInteger(at)) return null;
  return {
    id,
    kind,
    width: width as number,
    height: height as number,
    scale,
    ...(typeof app === 'string' && app !== '' && { app: app.slice(0, 200) }),
    // Left out where the core doesn't say it, or says something this
    // doesn't know: the capture is then named by its app, as before.
    ...(TAKENS.has(taken) && { taken: taken as CaptureTaken }),
    at: at as number,
  };
}

/** The longest run id taken from the core. */
const MAX_JOB = 200;

/** The longest tool title taken from the core. */
const MAX_TITLE = 200;

/** The longest line the core says of a run that is taken: a card shows
 *  one line of it, and VoiceOver reads it all. */
const MAX_NOTE = 300;

const OUTCOMES: ReadonlySet<unknown> = new Set(['done', 'failed', 'cancelled']);
const SAVE_TOS: ReadonlySet<unknown> = new Set([
  'beside',
  'download-folder',
  'recipe-folder',
]);

/** A short string with something in it, or undefined. */
const shortText = (value: unknown, most: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text !== '' && text.length <= most ? text : undefined;
};

/**
 * Where a card was sent, as the core told it, checked; null for none, and
 * for one this doesn't know, which is drawn as a card not sent on rather
 * than costing the whole stack. Kept: the tool it went to, the run it
 * started, how that run ended, where its results were saved, and the line
 * the core says of it, unless it has a path in it. Each part that doesn't
 * fit is left out on its own. The names of the files saved are not kept: a
 * card doesn't show them.
 */
export function cardSentOf(raw: unknown): CardSent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { to, tool, job, outcome, savedTo, note, undone } = raw as Record<
    string,
    unknown
  >;
  if (to !== 'tool' && to !== 'recipe') return null;
  const toolOf = (): CardSent['tool'] => {
    if (typeof tool !== 'object' || tool === null) return undefined;
    const { id, title } = tool as Record<string, unknown>;
    const checkedId = shortText(id, MAX_JOB);
    const checkedTitle = shortText(title, MAX_TITLE);
    return checkedId && checkedTitle
      ? { id: checkedId, title: checkedTitle }
      : undefined;
  };
  const checkedTool = toolOf();
  const checkedJob =
    typeof job === 'string' && job !== '' && job.length <= MAX_JOB
      ? job
      : undefined;
  // A failure's words may quote an error that names a file by its path,
  // and a page is never given one: such a note is left out, and the card
  // says only that the run didn't work.
  const shortNote = shortText(note, MAX_NOTE);
  const checkedNote = shortNote?.includes('/') ? undefined : shortNote;
  return {
    to,
    ...(checkedTool && { tool: checkedTool }),
    ...(checkedJob !== undefined && { job: checkedJob }),
    ...(OUTCOMES.has(outcome) && {
      outcome: outcome as NonNullable<CardSent['outcome']>,
    }),
    ...(SAVE_TOS.has(savedTo) && {
      savedTo: savedTo as NonNullable<CardSent['savedTo']>,
    }),
    ...(checkedNote !== undefined && { note: checkedNote }),
    ...(undone === true && { undone }),
  };
}

/** The stack as the core told it, checked; null where it isn't one. */
export function cardStackOf(raw: unknown): CardStack | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { cards, pins, keys, tabbed } = raw as Record<string, unknown>;
  if (!Array.isArray(cards) || !Array.isArray(pins)) return null;
  // No more than the core allows.
  if (cards.length > MAX_CARDS || pins.length > MAX_PINS) return null;
  const checked: CaptureCard[] = [];
  for (const one of cards) {
    const capture = captureOfWire(one);
    if (!capture) return null;
    const { held, until, sent } = one as Record<string, unknown>;
    if (typeof held !== 'boolean') return null;
    if (until !== null && !Number.isSafeInteger(until)) return null;
    const sentOn = cardSentOf(sent);
    checked.push({
      ...capture,
      held,
      until: until as number | null,
      ...(sentOn && { sent: sentOn }),
    });
  }
  const pinned: Capture[] = [];
  for (const one of pins) {
    const capture = captureOfWire(one);
    if (!capture) return null;
    pinned.push(capture);
  }
  const ids = new Set(checked.map(({ id }) => id));
  const keyed = (value: unknown) =>
    typeof value === 'string' && ids.has(value) ? value : null;
  return {
    cards: checked,
    pins: pinned,
    keys: keyed(keys),
    tabbed: keyed(tabbed),
  };
}

// ---- Words

/**
 * What a capture shows, as its name says it after "of": for a picture, by
 * what was taken where the core says it ("an area", "Safari window", "a
 * window", "the screen"), else the app it shows; null where neither is
 * known. An area is not named by its app: that is only the app in front
 * when it was taken, which the area may not show at all. A recording is
 * named by its app, as before.
 */
export function capturedOf(
  capture: Pick<Capture, 'kind' | 'app' | 'taken'>,
): string | null {
  if (capture.kind === 'picture') {
    switch (capture.taken) {
      case 'area':
        return 'an area';
      case 'screen':
        return 'the screen';
      case 'window':
        return capture.app ? `${capture.app} window` : 'a window';
      case undefined:
        break;
    }
  }
  return capture.app ?? null;
}

/** What a capture is of: "Capture of an area", "Capture of Safari window",
 *  "Capture of the screen", "Capture of Safari" where only the app is
 *  known, or "Recording" where nothing is. The same word on a card, a pin
 *  and the list of captures. */
export function captureTitle(
  capture: Pick<Capture, 'kind' | 'app' | 'taken'>,
): string {
  const what = capture.kind === 'recording' ? 'Recording' : 'Capture';
  const of = capturedOf(capture);
  return of ? `${what} of ${of}` : what;
}

/** The time a capture was taken, by this Mac's clock: "14:05". */
export const takenTime = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

/** What VoiceOver reads for a capture: what it is, of which app, when it
 *  was taken, and how large: "Capture of TextEdit, 18:46, 1536 × 1067".
 *  The time tells two of the same app apart, as the list of captures
 *  does. */
export function captureLabel(capture: Capture): string {
  return `${captureTitle(capture)}, ${takenTime(capture.at)}, ${capture.width} × ${capture.height}`;
}

/** A recipe's run, as far as a card sent to it says: how it stands, and
 *  where its results went once it is done: the Download Folder, another
 *  folder by its name, or null while that isn't known or for results in
 *  more than one place. */
export interface SentRun {
  state: 'running' | 'done' | 'failed' | 'cancelled';
  savedIn: 'download' | { folder: string } | null;
}

/** Where a finished run's results were saved, as a card says it: by where
 *  the core said they went, else by the folder main found them in; null
 *  where neither is known, or they went to more than one place. */
function savedLine(
  savedTo: CardSent['savedTo'],
  savedIn: SentRun['savedIn'],
): string | null {
  const folder =
    savedIn !== null && savedIn !== 'download'
      ? `Saved in “${savedIn.folder}”`
      : null;
  switch (savedTo) {
    case 'download-folder':
      return 'Saved in the Download Folder';
    case 'beside':
      return 'Saved beside the capture';
    case 'recipe-folder':
      return folder ?? 'Saved in the recipe’s folder';
    case undefined:
      return savedIn === 'download' ? 'Saved in the Download Folder' : folder;
  }
}

/** The lines of a run that has ended: what it did, then where its results
 *  went, or the core's own words of what went wrong or was undone. */
function endedLines(
  outcome: NonNullable<CardSent['outcome']>,
  sent: CardSent,
  did: string,
  name: string,
  savedIn: SentRun['savedIn'],
): string[] {
  const second = (line: string | null | undefined) =>
    line ? [line] : ([] as string[]);
  switch (outcome) {
    case 'failed':
      return [`${name} didn’t work`, ...second(sent.note)];
    case 'cancelled':
      return [`${name} was cancelled`];
    case 'done':
      // Undo has since moved what it saved to the Trash, as its note says.
      if (sent.undone) return [did, ...second(sent.note)];
      return [did, ...second(savedLine(sent.savedTo, savedIn))];
  }
}

/**
 * What a card sent on says, a line each: where it went ("Sent to Rotate
 * Images"), or that it ran ("Ran Rotate Images", "Ran Shrink Images") and,
 * once its run has ended, where the
 * results were saved, or what went wrong. How the run ended is the core's
 * word where it has said it, else that of the recipe's run as main heard
 * it. A tool is named where the core named it: one sent on from a card is
 * picked in the launcher afterwards, and named once its run starts.
 * `recipe` is the recipe's name where it is known; `run` the recipe's run,
 * as main heard it, once there is one.
 */
export function sentLines(
  sent: CardSent,
  recipe: string | null,
  run: SentRun | null,
): string[] {
  const savedIn = run?.savedIn ?? null;
  if (sent.to === 'tool') {
    const title = sent.tool?.title ?? null;
    if (sent.outcome === undefined) return [`Sent to ${title ?? 'a Tool'}`];
    // A finished run says so: "Ran Rotate Images", then where it saved, or
    // the core's own line where its results aren't in one place, or there
    // are none.
    const ran = `Ran ${title ?? 'a Tool'}`;
    if (sent.outcome === 'done' && !sent.undone && !sent.savedTo) {
      return sent.note ? [ran, sent.note] : [ran];
    }
    return endedLines(sent.outcome, sent, ran, title ?? 'The tool', null);
  }
  const name = recipe ?? 'a Recipe';
  // A recipe asking its options first starts no run until they are given.
  if (sent.job === undefined && sent.outcome === undefined) {
    return [`Sent to ${name}`];
  }
  const outcome =
    sent.outcome ?? (run?.state === 'running' ? undefined : run?.state);
  if (outcome === undefined) return [`Running ${name}`];
  return endedLines(
    outcome,
    sent,
    `Ran ${name}`,
    recipe ?? 'The recipe',
    savedIn,
  );
}

/** What VoiceOver reads for a card: the capture, then what its lines say
 *  of where it was sent. */
export function cardName(card: Pick<CardView, 'label' | 'sent'>): string {
  return [card.label, ...card.sent].join(', ');
}

/** Each action's name, as its button and menu item say it. */
export const ACTION_TITLES: Readonly<Record<CardAction, string>> = {
  drag: 'Drag into an App',
  copy: 'Copy',
  save: 'Save',
  markup: 'Mark Up',
  text: 'Copy Text',
  pin: 'Pin on Top',
  unpin: 'Unpin',
  tool: 'Send to a Tool',
  recipe: 'Run Recipe',
  close: 'Close',
  delete: 'Delete',
};

/** The buttons a card shows, in order; the rest are in its menu. */
export const CARD_BUTTONS: readonly PageAction[] = [
  'copy',
  'save',
  'markup',
  'pin',
];

/** The buttons a pinned picture shows; the rest are in its menu. */
export const PIN_BUTTONS: readonly PageAction[] = ['copy', 'save', 'markup'];

/** What a card's or a pin's menu offers, in order: a recipe last, as a
 *  list of the person's recipes that take a picture. */
export function menuActions(place: 'card' | 'pin'): CardAction[] {
  const order: CardAction[] = ['text', 'tool', 'recipe', 'delete'];
  return order.filter((action) => offeredOn(action, place));
}

/** How long a note stays. */
export const NOTE_MS = 2_400;

// ---- Where the windows go

/** A rectangle in points on the screen. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A card, and the space round the cards that holds their shadows. The
 *  same as the tokens --spacing-launcher-capture-card,
 *  --spacing-launcher-capture-card-tall, --spacing-launcher-capture-gap,
 *  --spacing-launcher-capture-pad and --spacing-launcher-capture-note,
 *  which draw them. */
export const CARD_WIDTH = 208;
export const CARD_HEIGHT = 136;
export const CARD_GAP = 10;
export const CARD_PAD = 12;
export const NOTE_HEIGHT = 32;

/** How far the cards' window keeps from the edges of the screen. */
export const CORNER_MARGIN = 8;

/** The cards' window: in the bottom right corner of `workArea`, as tall as
 *  the cards it holds and the note under them. Null for nothing. */
export function cardsBounds(
  workArea: Box,
  count: number,
  note: boolean,
): Box | null {
  const parts = count + (note ? 1 : 0);
  if (parts === 0) return null;
  const width = CARD_WIDTH + 2 * CARD_PAD;
  const height =
    count * CARD_HEIGHT +
    (note ? NOTE_HEIGHT : 0) +
    (parts - 1) * CARD_GAP +
    2 * CARD_PAD;
  return {
    x: Math.round(workArea.x + workArea.width - CORNER_MARGIN - width),
    y: Math.round(workArea.y + workArea.height - CORNER_MARGIN - height),
    width,
    height,
  };
}

/** The share of the screen a pin may take at first, each way. */
const PIN_SHARE = 0.45;

/** The smallest side a pin is made with, and may be made, in points. */
export const MIN_PIN = 48;

/** How far each further pin is set from the one before. */
const PIN_STEP = 24;

/**
 * Where a picture is pinned at first: at its own size in points, made
 * smaller to fit a share of the screen, by the corner the cards are in,
 * each further pin set up and to the left of the one before.
 */
export function pinBounds(
  workArea: Box,
  capture: Pick<Capture, 'width' | 'height' | 'scale'>,
  index: number,
): Box {
  const natural = {
    width: capture.width / capture.scale,
    height: capture.height / capture.scale,
  };
  const fit = Math.min(
    1,
    (workArea.width * PIN_SHARE) / natural.width,
    (workArea.height * PIN_SHARE) / natural.height,
  );
  const width = Math.max(MIN_PIN, Math.round(natural.width * fit));
  const height = Math.max(MIN_PIN, Math.round(natural.height * fit));
  const step = (index % MAX_PINS) * PIN_STEP;
  const x = workArea.x + workArea.width - CORNER_MARGIN - CARD_WIDTH - width;
  const y = workArea.y + workArea.height - CORNER_MARGIN - height;
  return {
    x: Math.round(Math.max(workArea.x, x - step)),
    y: Math.round(Math.max(workArea.y, y - step)),
    width,
    height,
  };
}

/** A scrolling capture's preview: how wide, and the space round its
 *  picture. The same as --spacing-launcher-capture-preview and
 *  --spacing-launcher-capture-preview-pad. */
export const PREVIEW_WIDTH = 168;
export const PREVIEW_PAD = 8;

/** The share of the screen's height the preview may grow to: it stays in
 *  the top part of the right edge, away from the helper's bar of Done and
 *  Cancel, which is drawn by the area and the foot of the screen. */
const PREVIEW_SHARE = 0.6;

/** How far the preview keeps from the top and right of the screen. */
const PREVIEW_MARGIN = 16;

/** The preview's window by the top right of `workArea`, as tall as the
 *  picture so far drawn at its width, and no taller than its share. */
export function previewBounds(
  workArea: Box,
  picture: { width: number; height: number } | null,
): Box {
  const inner = PREVIEW_WIDTH - 2 * PREVIEW_PAD;
  const tall =
    picture && picture.width > 0
      ? (picture.height / picture.width) * inner
      : inner;
  const most = Math.max(inner, workArea.height * PREVIEW_SHARE);
  const height = Math.round(
    Math.min(most, Math.max(inner / 2, tall)) + 2 * PREVIEW_PAD,
  );
  return {
    x: Math.round(workArea.x + workArea.width - PREVIEW_MARGIN - PREVIEW_WIDTH),
    y: Math.round(workArea.y + PREVIEW_MARGIN),
    width: PREVIEW_WIDTH,
    height,
  };
}

// ---- Who holds a card

/**
 * Whether the pointer, the focus or the keyboard is on each card, or the
 * launcher's panel is open, as the core is to be told: the core keeps one
 * mark for them all, so a card is held while any is on it, and let go only
 * once all have left. Answers the changes to tell.
 */
export class CardHolds {
  private readonly pointer = new Set<string>();
  private readonly focus = new Set<string>();
  private keys: string | null = null;
  /** The launcher's panel is open: every card on screen stays, so one can
   *  be gone to from the panel however long that takes. */
  private panel = false;
  /** The cards the panel holds, as told. */
  private readonly panelHeld = new Set<string>();

  private on(id: string): boolean {
    return (
      this.pointer.has(id) ||
      this.focus.has(id) ||
      this.keys === id ||
      this.panelHeld.has(id)
    );
  }

  /** The launcher's panel opened, or closed, with these cards on screen. */
  panelOn(
    open: boolean,
    ids: ReadonlySet<string>,
  ): { id: string; on: boolean }[] {
    this.panel = open;
    const changes: { id: string; on: boolean }[] = [];
    const touched = open ? [...ids] : [...this.panelHeld];
    for (const id of touched) {
      const before = this.on(id);
      if (open) this.panelHeld.add(id);
      else this.panelHeld.delete(id);
      if (before !== this.on(id)) changes.push({ id, on: this.on(id) });
    }
    return changes;
  }

  /** The pointer came onto a card, or left it; or (`by` focus) the focus
   *  did. */
  pointerOn(
    id: string,
    on: boolean,
    by: HoldBy = 'pointer',
  ): { id: string; on: boolean }[] {
    const marks = by === 'focus' ? this.focus : this.pointer;
    const before = this.on(id);
    if (on) marks.add(id);
    else marks.delete(id);
    return before === this.on(id) ? [] : [{ id, on: this.on(id) }];
  }

  /** The keyboard is on this card now, or (null) on none. */
  keysOn(id: string | null): { id: string; on: boolean }[] {
    const was = this.keys;
    if (was === id) return [];
    const changed = new Set([was, id].filter((one) => one !== null));
    const before = new Map([...changed].map((one) => [one, this.on(one)]));
    this.keys = id;
    return [...changed].flatMap((one) =>
      before.get(one) === this.on(one) ? [] : [{ id: one, on: this.on(one) }],
    );
  }

  /** Cards that have gone are forgotten; nothing is told of them. A card
   *  that comes while the panel is open is held with the rest: told. */
  keep(ids: ReadonlySet<string>): { id: string; on: boolean }[] {
    for (const id of this.pointer) if (!ids.has(id)) this.pointer.delete(id);
    for (const id of this.focus) if (!ids.has(id)) this.focus.delete(id);
    for (const id of this.panelHeld)
      if (!ids.has(id)) this.panelHeld.delete(id);
    if (this.keys !== null && !ids.has(this.keys)) this.keys = null;
    if (!this.panel) return [];
    const changes: { id: string; on: boolean }[] = [];
    for (const id of ids) {
      if (this.panelHeld.has(id)) continue;
      const before = this.on(id);
      this.panelHeld.add(id);
      if (!before) changes.push({ id, on: true });
    }
    return changes;
  }
}

// ---- Settings

/** A change to the capture choices from Settings, checked; what isn't a
 *  choice is left out, and null where nothing is left. */
export function captureOptionsPatchOf(
  raw: unknown,
): Partial<CaptureOptions> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { delay, shadow } = raw as Record<string, unknown>;
  const patch: Partial<CaptureOptions> = {
    ...(isCaptureDelay(delay) && { delay }),
    ...(typeof shadow === 'boolean' && { shadow }),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}

/** The page's way to the capture choices. */
export interface CaptureOptionsApi {
  get(): Promise<{ options: CaptureOptions; delays: number[] }>;
  set(patch: Partial<CaptureOptions>): Promise<{ options: CaptureOptions }>;
}
