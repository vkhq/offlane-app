// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs once an Offlane folder from another Mac is
// opened on it, as the main window shows it: toolkits to download, the
// permissions the tweaks that are on wait for, scripts to approve, folder
// rules to turn on, hotkeys another app holds, apps that aren't installed,
// and folders that aren't on this Mac. The core works the list out
// (`folder.stillNeeded`); here is only what the page is told of it, and
// what main does when one of its buttons is pressed.
//
// Nothing is done until a button is pressed. The page names a thing by its
// key alone; main keeps what each key's button does, as the core said it,
// for the page it told, so a page can't make main open, download or show
// anything the core didn't list.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import {
  MAX_OF_A_KIND,
  MAX_STILL_NEEDED_PAGE,
  namesWords,
  readStillNeededCursor,
  scriptsOffNames,
  STILL_NEEDED_KINDS,
  type StillNeededKind,
  type StillNeededPress,
} from 'offlane-core/shared/folder/stillNeeded';
import { sizeText } from 'offlane-core/shared/launcher/held';
import { quicklinkItemId } from 'offlane-core/shared/launcher/quicklinks';
import { isToolkitId } from 'offlane-core/shared/toolkits';
import { needSettingsUrl } from 'offlane-core/shared/tweaks/permissions';
import { TWEAK_NEEDS, type TweakNeed } from 'offlane-core/shared/tweaks/types';

/** The main window's messages for the list. */
export const STILL_NEEDED_IPC = {
  /** One page of the list, from a cursor the last page gave. */
  list: 'still-needed:list',
  /** Presses one thing's button, by its key. */
  press: 'still-needed:press',
} as const;

/** Where a button takes the person in the main window, where it is the
 *  page's to do: the Recipes page, or Settings › Keys and Names. */
export type StillNeededPlace = 'recipes' | 'keys';

/** One thing this Mac still needs, as the page is told it. */
export interface StillNeededView {
  /** Names it to main when its button is pressed, and keeps its place in
   *  the list between asks. */
  key: string;
  kind: StillNeededKind;
  title: string;
  /** One plain sentence. */
  detail: string;
  /** The button's words, in Title Case. */
  label: string;
  /** A toolkit's download, as words ("1.2 GB"), where it is known. */
  size: string | null;
  /** Its button was pressed and the work is under way: shown without its
   *  button. */
  busy: boolean;
}

/** One page of the list, as the page is told it. */
export interface StillNeededPageView {
  items: StillNeededView[];
  /** How many there are in all. */
  total: number;
  /** Given for the next page, while there is one. */
  next: string | null;
  /** The scripts in the folder that stay off on this Mac, as Script
   *  Commands are off here: by their files' names, sorted, the same on
   *  every page. Absent where there are none. Turning Script Commands on
   *  is the person's own choice, so none has a button of its own: the
   *  list's one button opens the setting. */
  scriptsOff?: string[];
}

/** What a press answers: where the page takes the person, if anywhere.
 *  What main does itself (a download, System Settings, the launcher) is
 *  done by the time it answers. */
export interface StillNeededPressed {
  /** `launcher` once the app's own launcher shows the thing. */
  go: StillNeededPlace | 'launcher' | null;
  /** For Settings › Keys and Names, the launcher item whose row to show,
   *  with its hotkey's button ready to press. */
  item?: string;
}

/** What the main window's preload exposes as `window.stillNeeded`. */
export interface StillNeededApi {
  /** `caller` names the part of the page that asks (the screen, or
   *  Settings' row), so one asking afresh never takes away the buttons
   *  another still shows. */
  list(caller: string, cursor?: string): Promise<StillNeededPageView>;
  press(caller: string, key: string): Promise<StillNeededPressed>;
}

/** The most callers main keeps buttons for, for one page: the oldest is
 *  let go of past this. */
export const MAX_CALLERS = 16;

/** Said in the row when its thing couldn't be shown in the launcher. */
export const LAUNCHER_NOT_SHOWN =
  'The launcher couldn’t be shown. Turn it on in Settings › Launcher, then try again.';

/** The most things listed in all: each kind at its most. */
export const MAX_STILL_NEEDED = MAX_OF_A_KIND * STILL_NEEDED_KINDS.length;

/** The most things one page is asked for. */
export const STILL_NEEDED_PAGE_SIZE = 50;

/** The longest key taken, from the core or the page. A key is its kind and
 *  an id the core made, so far shorter in practice. */
const MAX_KEY = 600;

/** The longest title or sentence the page is told. The core makes them no
 *  longer than this; anything more is cut. */
const MAX_TITLE = 200;
const MAX_DETAIL = 600;

/** The longest app name or bundle id an App Store search is made with. */
const MAX_APP_SEARCH = 200;

/** Said when a press names nothing the page was shown, or the core said
 *  nothing that can be done for it. */
export const NOTHING_TO_PRESS =
  'That’s no longer on the list. Look at the list again.';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKind = (value: unknown): value is StillNeededKind =>
  (STILL_NEEDED_KINDS as readonly unknown[]).includes(value);

/** Text as one line, with nothing in it that can't be seen, cut at `most`
 *  characters; null when nothing is left. */
function oneLine(value: unknown, most: number): string | null {
  if (typeof value !== 'string') return null;
  const line = value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (line === '') return null;
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
}

/** An id as the core gives one: text on one line, with nothing in it that
 *  can't be seen. Main only ever looks it up; it names no file. */
const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() !== '' &&
  value.length <= MAX_KEY &&
  !/[\p{Cc}\p{Cf}]/u.test(value);

/** A key as the core gives one, or the page sends one back: its kind, then
 *  an id. */
export function isStillNeededKey(value: unknown): value is string {
  if (!isId(value)) return false;
  const colon = value.indexOf(':');
  return colon > 0 && isKind(value.slice(0, colon)) && colon < value.length - 1;
}

/** Bytes as words, as the toolkits' own screens say them: by 1000 bytes
 *  to a kilobyte, as Finder and the rest of Offlane count them. */
export function sizeWords(bytes: number): string {
  return sizeText(bytes);
}

/** A bundle id as macOS names apps: letters, digits, dots and dashes. */
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/;

/**
 * An app's name as a person reads it, from its bundle id, for an app that
 * nothing kept here names: the id's last part, its words in Title Case
 * ("com.example.photo-tidy" is "Photo Tidy"). A word with capitals of its
 * own keeps them, as the app's maker wrote it ("iTerm2").
 */
export function appNameOf(bundleId: string): string {
  const last = bundleId.split('.').filter(Boolean).at(-1) ?? '';
  const words = last
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) =>
      word === word.toLowerCase()
        ? word.charAt(0).toUpperCase() + word.slice(1)
        : word,
    );
  return words.length > 0 ? words.join(' ') : bundleId;
}

/**
 * What a thing's button does, from the core's answer, checked as main
 * keeps it: one of the presses this app knows, with values of the right
 * kind. Null for anything else, which is listed without a button.
 */
export function pressOf(raw: unknown): StillNeededPress | null {
  if (!isRecord(raw)) return null;
  switch (raw.do) {
    case 'download':
      return isToolkitId(raw.toolkit)
        ? { do: 'download', toolkit: raw.toolkit }
        : null;
    case 'open-settings':
      // The page of System Settings is the app's own for the need: the URL
      // the core sent is never opened.
      return (TWEAK_NEEDS as readonly unknown[]).includes(raw.need)
        ? {
            do: 'open-settings',
            need: raw.need as TweakNeed,
            url: needSettingsUrl(raw.need as TweakNeed),
          }
        : null;
    case 'review-script':
      return isId(raw.itemId)
        ? { do: 'review-script', itemId: raw.itemId }
        : null;
    case 'review-rule':
      return isId(raw.ruleId)
        ? { do: 'review-rule', ruleId: raw.ruleId }
        : null;
    case 'change-hotkey':
      return isId(raw.itemId)
        ? { do: 'change-hotkey', itemId: raw.itemId }
        : null;
    case 'find-app':
      return typeof raw.bundleId === 'string' && BUNDLE_ID.test(raw.bundleId)
        ? { do: 'find-app', bundleId: raw.bundleId }
        : null;
    case 'choose-folder':
      return (raw.owner === 'rule' ||
        raw.owner === 'recipe' ||
        raw.owner === 'quicklink') &&
        isId(raw.id)
        ? { do: 'choose-folder', owner: raw.owner, id: raw.id }
        : null;
    default:
      return null;
  }
}

/** The button's words for each press, the app's own, in Title Case. */
export const PRESS_LABELS: Readonly<Record<StillNeededPress['do'], string>> = {
  download: 'Download',
  'open-settings': 'Open System Settings',
  'review-script': 'Show in Launcher',
  'review-rule': 'Show Folder Rules',
  'change-hotkey': 'Change Hotkey',
  'find-app': 'Find in App Store',
  'choose-folder': 'Choose Folder',
};

/**
 * Who carries out a press: main itself; the app's own launcher, which main
 * shows at the thing, by its id; or the page, which takes the person to one
 * of its own places. A script is approved as it first runs from the
 * launcher, and a folder named by a quicklink is chosen there, where
 * quicklinks are changed; one named by a rule or a recipe, on the Recipes
 * page.
 */
export function pressPlace(
  press: StillNeededPress,
): StillNeededPlace | 'launcher' | 'main' {
  switch (press.do) {
    case 'review-rule':
      return 'recipes';
    case 'change-hotkey':
      return 'keys';
    case 'review-script':
      return 'launcher';
    case 'choose-folder':
      return press.owner === 'quicklink' ? 'launcher' : 'recipes';
    default:
      return 'main';
  }
}

/** What the core's `launcher.showItem` is asked, to show the thing a
 *  press names in the app's own launcher: a script's row alone, or a
 *  quicklink's form with its folder being chosen. Null for a press the
 *  launcher doesn't show. */
export function launcherShowOf(
  press: StillNeededPress,
): { itemId: string; chooseFolder?: true } | null {
  if (press.do === 'review-script') return { itemId: press.itemId };
  if (press.do === 'choose-folder' && press.owner === 'quicklink') {
    return { itemId: quicklinkItemId(press.id), chooseFolder: true };
  }
  return null;
}

/** The App Store's search for an app named `name`, which the person
 *  presses for: the name is only a word to search for. */
export function appStoreSearch(name: string): string {
  const words = oneLine(name, MAX_APP_SEARCH) ?? '';
  return `macappstore://search.itunes.apple.com/WebObjects/MZSearch.woa/wa/search?mt=12&q=${encodeURIComponent(words)}`;
}

/** What a script's row says it waits for, in the app's own words. */
export const SCRIPT_DETAIL =
  'It runs on this Mac once you run it from the launcher and approve it.';

/** One thing as the core listed it, checked: its key, view and press for
 *  main to keep. Null for anything that isn't one. */
export interface CheckedThing {
  view: StillNeededView;
  /** Null when its button does nothing this app knows. */
  press: StillNeededPress | null;
}

function thingOf(raw: unknown, launcher: boolean): CheckedThing | null {
  if (!isRecord(raw) || !isStillNeededKey(raw.key) || !isKind(raw.kind)) {
    return null;
  }
  // A key names its own kind, so one kind's can't stand for another's.
  if (!raw.key.startsWith(`${raw.kind}:`)) return null;
  const given = oneLine(raw.title, MAX_TITLE);
  if (given === null) return null;
  // An app the folder keeps no name for is titled by its bundle id, which
  // the core gives as it is: it is named as a person reads it instead.
  const bundleId = raw.key.slice(raw.key.indexOf(':') + 1);
  const title =
    raw.kind === 'app' && given === bundleId ? appNameOf(bundleId) : given;
  const known = pressOf(raw.press);
  // A button that would show the app's own launcher does nothing while
  // the native launcher is in use, so none is offered.
  const press =
    known !== null && !launcher && pressPlace(known) === 'launcher'
      ? null
      : known;
  const busy = raw.busy === true;
  const size =
    typeof raw.size === 'number' && Number.isSafeInteger(raw.size)
      ? raw.size
      : -1;
  return {
    view: {
      key: raw.key,
      kind: raw.kind,
      title,
      // A script's row is shown in the launcher, which runs it and asks for
      // it to be approved; it doesn't show what the script holds, so its
      // words don't promise a look.
      detail:
        raw.kind === 'script'
          ? SCRIPT_DETAIL
          : (oneLine(raw.detail, MAX_DETAIL) ?? ''),
      // Busy, or a button this app doesn't know: shown without one.
      label: press === null || busy ? '' : PRESS_LABELS[press.do],
      size: size >= 0 ? sizeWords(size) : null,
      busy,
    },
    press,
  };
}

/**
 * One page of the list, from the core's answer, read as untrusted: each
 * thing checked, each key once, and the page no longer than the most it
 * may be. The things main keeps, by key, come with it. `launcher` is
 * whether the app's own launcher is the one in use: with the native one,
 * a thing that only the app's launcher could show is listed without its
 * button.
 */
export function stillNeededPageOf(
  answer: unknown,
  { launcher = true }: { launcher?: boolean } = {},
): {
  page: StillNeededPageView;
  presses: Map<string, StillNeededPress>;
} {
  const page: StillNeededPageView = { items: [], total: 0, next: null };
  const presses = new Map<string, StillNeededPress>();
  if (!isRecord(answer) || !Array.isArray(answer.items)) {
    return { page, presses };
  }
  const seen = new Set<string>();
  for (const raw of answer.items.slice(0, MAX_STILL_NEEDED_PAGE)) {
    const thing = thingOf(raw, launcher);
    if (thing === null || seen.has(thing.view.key)) continue;
    seen.add(thing.view.key);
    page.items.push(thing.view);
    if (thing.press !== null) presses.set(thing.view.key, thing.press);
  }
  const total =
    typeof answer.total === 'number' && Number.isSafeInteger(answer.total)
      ? answer.total
      : 0;
  page.total = Math.min(MAX_STILL_NEEDED, Math.max(total, page.items.length));
  // A cursor only where the core gave one, as it reads them.
  if (
    typeof answer.next === 'string' &&
    readStillNeededCursor(answer.next) !== null
  ) {
    page.next = answer.next;
  }
  // Each as one line, each once, no more than the core sends.
  const scriptsOff = Array.isArray(answer.scriptsOff)
    ? scriptsOffNames(answer.scriptsOff.slice(0, MAX_OF_A_KIND))
    : null;
  if (scriptsOff !== null) page.scriptsOff = scriptsOff;
  return { page, presses };
}

/** A cursor the page sent, checked as the core reads one: undefined for
 *  the first page. */
export function cursorParam(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || readStillNeededCursor(raw) === null) {
    throw new Error('Invalid request');
  }
  return raw;
}

/** Which part of the page asks, as it names itself: a short word. */
const CALLER = /^[A-Za-z0-9-]{1,40}$/;

/** A caller the page sent, checked. */
export function callerParam(raw: unknown): string {
  if (typeof raw !== 'string' || !CALLER.test(raw)) {
    throw new Error('Invalid request');
  }
  return raw;
}

/** A key the page sent, checked. Whether it names anything, main says. */
export function keyParam(raw: unknown): string {
  if (!isStillNeededKey(raw)) throw new Error('Invalid request');
  return raw;
}

/** The longest a file's name is shown beside a button, in characters:
 *  longer, it is cut in its middle (see middleEllipsis). */
export const MOST_NAME_SHOWN = 40;

/**
 * `text` no longer than `most` characters, cut in its middle with "…" where
 * it is longer, as Finder cuts a file's name: its start and its ending, as
 * ".sh", both stay in sight. Counted by characters as a person sees them,
 * so none is split.
 */
export function middleEllipsis(text: string, most = MOST_NAME_SHOWN): string {
  const characters = Array.from(text);
  if (characters.length <= most) return text;
  const kept = Math.max(0, most - 1);
  const end = Math.floor(kept / 2);
  const start = kept - end;
  return `${characters.slice(0, start).join('')}…${end > 0 ? characters.slice(-end).join('') : ''}`;
}

/**
 * What the screen says of the scripts that stay off on this Mac, in parts:
 * the words, and each script's file name apart, so the page keeps a name
 * whole on one line rather than breaking it at a hyphen. Joined, the parts
 * are `scriptsOffWords`. None when no script stays off.
 */
export function scriptsOffParts(
  names: readonly string[],
): (string | { name: string })[] {
  const unique = [...new Set(names)];
  if (unique.length === 0) return [];
  const named = (name: string) => ({ name });
  let list: (string | { name: string })[];
  if (unique.length <= 3) {
    list = unique.flatMap((name, at) =>
      at === 0
        ? [named(name)]
        : [at === unique.length - 1 ? ' and ' : ', ', named(name)],
    );
  } else {
    const rest = unique.length - 2;
    list = [
      named(unique[0]),
      ', ',
      named(unique[1]),
      ` and ${rest.toLocaleString('en-GB')} more`,
    ];
  }
  return [
    'Script Commands are off on this Mac, so ',
    ...list,
    ` ${unique.length === 1 ? 'stays' : 'stay'} off.`,
  ];
}

/** What the screen says first, before the list: the first sentence only
 *  until the list is counted, as the count then says the same. */
export const STILL_NEEDED_INTRO = {
  first: 'Some things can’t come in a folder.',
  rest: 'Nothing here is done until you press its button, and what’s done drops off the list.',
} as const;

/** The screen's words before the list, with its count shown or not. */
export const stillNeededIntro = (counted: boolean): string =>
  counted
    ? STILL_NEEDED_INTRO.rest
    : `${STILL_NEEDED_INTRO.first} ${STILL_NEEDED_INTRO.rest}`;

/** What the screen says of the scripts that stay off on this Mac: empty
 *  when none do. Its button opens the setting that turns them on. */
export function scriptsOffWords(names: readonly string[]): string {
  const count = new Set(names).size;
  if (count === 0) return '';
  return `Script Commands are off on this Mac, so ${namesWords(names)} ${count === 1 ? 'stays' : 'stay'} off.`;
}

/**
 * What the screen says of how many things are left, counting the scripts
 * that stay off (`scriptsOff`) with the rest. Where those scripts are all
 * there is, it says so, and never that this Mac has everything it needs.
 */
export function stillNeededWords(total: number, scriptsOff = 0): string {
  const things = Math.max(0, total);
  const scripts = Math.max(0, scriptsOff);
  if (things === 0 && scripts === 0) return 'This Mac has everything it needs.';
  if (things === 0) {
    return `Nothing else is needed. ${scripts === 1 ? '1 script stays' : `${scripts.toLocaleString('en-GB')} scripts stay`} off.`;
  }
  const all = things + scripts;
  const ofThem =
    scripts === 0
      ? ''
      : scripts === 1
        ? ', 1 of them a script that stays off'
        : `, ${scripts.toLocaleString('en-GB')} of them scripts that stay off`;
  // One thing waits by itself: "each" is said only of more than one.
  if (all === 1) {
    return '1 thing can’t come in a folder. It waits for you to press its button.';
  }
  return `${all.toLocaleString('en-GB')} things can’t come in a folder${ofThem}. Each waits for you to press its button.`;
}
