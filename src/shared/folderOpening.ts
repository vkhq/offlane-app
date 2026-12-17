// SPDX-License-Identifier: GPL-3.0-or-later
// Opening an Offlane folder that is in use already, perhaps copied from
// another Mac, as the main window's screen for it shows it: which Mac used
// it, what each part holds, whether it has a password, what is done where
// this Mac and the folder both have the same thing, and how far taking it in
// has gone. The core reads the folder and takes it in (`folder.choose`); here
// is only what the page is told of its answers, and the page's choice,
// checked.
//
// What the core says of the folder comes from files someone may have handed
// over or changed, so every count is a count, every name one this app knows,
// and what is said is made here. The one piece of text from the folder that
// reaches the page is the name of the Mac that used it: cleaned again here,
// cut short, and only ever shown as text.
//
// No Electron, Node or React here: main, the preload, the page and the unit
// tests load it.
import {
  ALL_PARTS,
  type ClashChoice,
  isClashChoice,
  type ShortPart,
  shortWords,
} from 'offlane-core/shared/folder/opening';
import { SCRIPTS } from 'offlane-core/shared/folder/layout';
import {
  cleanMacName,
  contentsName,
  type Part,
} from 'offlane-core/shared/folder/saving';
import { KINDS } from 'offlane-core/shared/folder/kinds';
import { ONE_FILES } from 'offlane-core/shared/folder/oneFiles';

/** Which Mac the folder names as its user, as the core says it. */
export type UsedBy = 'this' | 'other' | 'none' | 'unknown';

/** One part of the folder and what it holds, as the page shows it. */
export interface HeldView {
  /** The part, as the person knows it ("Snippets"). */
  part: string;
  /** What it holds, as words ("12", "30 days", "Saved"). */
  holds: string;
}

/** What a folder in use already holds, as the page is told it: words and
 *  counts, never a path, and no text from the folder but the other Mac's
 *  name, cleaned and cut short. */
export interface FolderInsideView {
  usedBy: UsedBy;
  /** What to say of `usedBy`, naming the other Mac where it is known. */
  from: string;
  /** The name of the other Mac that used it, cut short to be shown, or
   *  null where the folder doesn't say. Plain text, never markup. */
  macName: string | null;
  /** The label of the choice to set this Mac up like the other one. */
  setUpLabel: string;
  /** Whether it has a password, which opens what is private in it. */
  locked: boolean;
  /** Each part that holds something, in the order Settings lists them. */
  holds: HeldView[];
  /** What is missing from it, if it was copied over cut short. */
  short: string | null;
  /** Whether the Mac that used it saved its own settings, so this Mac can
   *  be set up like it. */
  setUpLike: boolean;
  /** When that Mac's own settings were last saved (ms), or null. */
  savedAt: number | null;
  /** What it needs of a newer Offlane, if anything. */
  newer: string | null;
}

/** What the page chooses as it opens a folder in use already: what is
 *  done where both have the same thing, whether this Mac is set up like
 *  the one that used it, and the folder's password, if it was typed. */
export interface FolderOpenChoice {
  clash: ClashChoice;
  setUpLike?: boolean;
  password?: string;
}

/** How taking in a folder stands, as the page is told it. */
export interface FolderOpeningView {
  clash: ClashChoice;
  /** The parts not taken in yet, as words in a sentence, in the order
   *  they're taken. */
  left: string[];
  /** How many parts are not taken in yet, the unnamed ones included. */
  leftCount: number;
  /** Whether everything left is locked, and waits for the folder's
   *  password on this Mac. */
  waitsForPassword: boolean;
  /** What the folder lacked as it was opened, if anything. */
  short: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const USED_BY: readonly UsedBy[] = ['this', 'other', 'none', 'unknown'];

/** What is said of which Mac used the folder. */
export const USED_BY_WORDS: Readonly<Record<UsedBy, string>> = {
  other:
    'Last used on another Mac. Once it’s open here, that Mac stops saving to it.',
  this: 'Used on this Mac before.',
  none: 'Not in use on any Mac yet.',
  unknown: 'Offlane can’t tell which Mac used it last.',
};

/** The most characters of a Mac's name the screen shows: a longer one
 *  is cut short, with an ellipsis, so it can't push the screen apart. */
export const MAC_NAME_SHOWN = 32;

/**
 * The name of the Mac that used the folder, as the screen shows it, from
 * the core's `macName`, read as untrusted: cleaned as the core cleans it
 * (no control characters, nor marks that turn text around), and cut short
 * with an ellipsis where it is longer than `MAC_NAME_SHOWN` characters,
 * never inside one. Null where there is no name.
 */
export function shownMacName(value: unknown): string | null {
  const name = cleanMacName(value);
  if (name === null) return null;
  // Counted as the person sees characters, so an emoji or an accented
  // letter made of several code points is never cut in two.
  const characters = Array.from(
    new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name),
    ({ segment }) => segment,
  );
  if (characters.length <= MAC_NAME_SHOWN) return name;
  return `${characters
    .slice(0, MAC_NAME_SHOWN - 1)
    .join('')
    .trimEnd()}…`;
}

/** What is said of which Mac used the folder, naming the other Mac where
 *  its name is known; otherwise the words of `USED_BY_WORDS`. */
export function usedByWords(usedBy: UsedBy, macName: string | null): string {
  return usedBy === 'other' && macName !== null
    ? `Last used on ${macName}. Once it’s open here, that Mac stops saving to it.`
    : USED_BY_WORDS[usedBy];
}

/** The label of the choice to set this Mac up like the one that used the
 *  folder, by its name where it is known. */
export const setUpLikeLabel = (macName: string | null): string =>
  macName === null ? 'Set Up Like the Other Mac' : `Set Up Like ${macName}`;

/** How a part's count reads: things, days of History, or one file whose
 *  count says only that it is there. */
type Counted = 'items' | 'days' | 'file';

/** Each part as the screen names it. A part a later core adds isn't named
 *  here until the app knows it, and is left out. */
export const PART_NAMES: Readonly<Record<Part | typeof SCRIPTS, string>> = {
  settings: 'Settings',
  shortcuts: 'Aliases, hotkeys and pins',
  thisMac: 'That Mac’s own settings',
  quicklink: 'Quicklinks',
  scheme: 'Colour schemes',
  layout: 'Window layouts',
  session: 'Work session lists',
  choice: 'Translate pairs, characters and dictation words',
  scripts: 'Scripts',
  snippet: 'Snippets',
  recipe: 'Recipes',
  rule: 'Folder rules',
  pad: 'Pad pages',
  padPicture: 'Pad’s pictures',
  signature: 'Signatures',
  history: 'History',
  learnt: 'Learnt ranking and calculator history',
};

const countedAs = (part: Part | typeof SCRIPTS): Counted =>
  part === 'history'
    ? 'days'
    : part !== SCRIPTS && Object.hasOwn(ONE_FILES, part)
      ? 'file'
      : 'items';

/** The parts in the order the page lists them, by their names in
 *  `support`. */
const BY_NAME: ReadonlyMap<string, Part | typeof SCRIPTS> = new Map(
  (Object.keys(PART_NAMES) as (Part | typeof SCRIPTS)[]).map((part) => [
    part === SCRIPTS ? SCRIPTS : contentsName(part),
    part,
  ]),
);

/** Whether a part is locked with the folder's password, as the core
 *  saves it. Scripts are the person's own files, and never locked. */
const isLockedPart = (part: Part): boolean =>
  Object.hasOwn(KINDS, part)
    ? KINDS[part as keyof typeof KINDS].locked
    : ONE_FILES[part as keyof typeof ONE_FILES].locked;

/** The last moment a date can name (ms): a time past it is a whole
 *  number the folder's file may hold, but says no day at all. */
const LAST_DATE = 8_640_000_000_000_000;

/** The most of anything the page is told: far more than a folder holds,
 *  so a folder someone changed can't make the page draw without end. */
const MOST = 1_000_000_000;

const countOf = (value: unknown): number | null =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= MOST
    ? value
    : null;

const held = (part: Part | typeof SCRIPTS, count: number): string => {
  const as = countedAs(part);
  if (as === 'file') return 'Saved';
  const number = count.toLocaleString('en-GB');
  return as === 'days' ? `${number} ${count === 1 ? 'day' : 'days'}` : number;
};

/** What each part holds, from the core's list, read as untrusted: parts
 *  this app knows, each once, with a count, in the order Settings lists
 *  them. */
function holdsOf(value: unknown): HeldView[] {
  if (!Array.isArray(value)) return [];
  const counts = new Map<Part | typeof SCRIPTS, number>();
  for (const each of value.slice(0, 256)) {
    if (!isRecord(each) || typeof each.name !== 'string') continue;
    const part = BY_NAME.get(each.name);
    const count = countOf(each.count);
    if (part === undefined || count === null || count === 0) continue;
    if (!counts.has(part)) counts.set(part, count);
  }
  return [...BY_NAME.values()]
    .filter((part) => counts.has(part))
    .map((part) => ({
      part: PART_NAMES[part],
      holds: held(part, counts.get(part) as number),
    }));
}

/** The parts the folder lacked, read as untrusted: only names a part has
 *  in `support`, and counts that say something is missing. */
function shortOf(value: unknown): ShortPart[] {
  if (!Array.isArray(value)) return [];
  const short: ShortPart[] = [];
  for (const each of value.slice(0, 64)) {
    if (!isRecord(each) || typeof each.name !== 'string') continue;
    if (!BY_NAME.has(each.name)) continue;
    const should = countOf(each.should);
    const has = countOf(each.has);
    if (should === null || has === null || has >= should) continue;
    short.push({ name: each.name, should, has });
  }
  return short;
}

/** An app version as the folder names one: three whole numbers. Anything
 *  else is text someone could have put there, and is never shown. */
const APP_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** What is said of what a folder needs of a newer Offlane, or null. */
export function newerOfflaneWords(needs: unknown): string | null {
  if (!isRecord(needs)) return null;
  const offlane =
    typeof needs.offlane === 'string' && APP_VERSION.test(needs.offlane)
      ? `Offlane ${needs.offlane} or later`
      : 'a newer version of Offlane';
  const things = countOf(needs.things);
  if (things === null) {
    return `This folder needs ${offlane}. Offlane carries on with what this Mac has, and changes nothing in it.`;
  }
  if (things === 0) return null;
  return `${things.toLocaleString('en-GB')} ${things === 1 ? 'thing here needs' : 'things here need'} ${offlane}. They’re safe, and will show once you update.`;
}

/**
 * What the page is told of what a folder in use already holds, from the
 * `inside` of the core's pick, read as untrusted; null when there is none
 * or it isn't one, and the screen says only that it couldn't be read.
 */
export function insideView(inside: unknown): FolderInsideView | null {
  if (!isRecord(inside)) return null;
  const usedBy = USED_BY.includes(inside.usedBy as UsedBy)
    ? (inside.usedBy as UsedBy)
    : 'unknown';
  const setUpLike = inside.setUpLike === true;
  const { savedAt } = inside;
  // The core names only another Mac; a name said of this Mac, or of none,
  // is left out rather than shown as if it were another's.
  const macName = usedBy === 'other' ? shownMacName(inside.macName) : null;
  return {
    usedBy,
    from: usedByWords(usedBy, macName),
    macName,
    setUpLabel: setUpLikeLabel(macName),
    locked: inside.locked === true,
    holds: holdsOf(inside.holds),
    short: shortWords(shortOf(inside.short)),
    setUpLike,
    // A time in milliseconds, said only beside the choice it is for.
    savedAt:
      setUpLike &&
      Number.isSafeInteger(savedAt) &&
      (savedAt as number) > 0 &&
      (savedAt as number) <= LAST_DATE
        ? (savedAt as number)
        : null,
    newer: newerOfflaneWords(inside.needs),
  };
}

/**
 * How taking in a folder stands, from the `opening` of the core's view,
 * read as untrusted; null when nothing is being taken in. `locked` is
 * whether this Mac still lacks the folder's password, and `words` each
 * part as it is named in a sentence.
 */
export function openingView(
  opening: unknown,
  locked: boolean,
  words: Readonly<Record<Part, string>>,
): FolderOpeningView | null {
  if (!isRecord(opening) || !isClashChoice(opening.clash)) return null;
  const raw = Array.isArray(opening.left) ? opening.left : [];
  const left = ALL_PARTS.filter((part) => raw.includes(part));
  return {
    clash: opening.clash,
    left: [...new Set(left.map((part) => words[part]))],
    leftCount: left.length,
    waitsForPassword: locked && left.length > 0 && left.every(isLockedPart),
    short: shortWords(shortOf(opening.short)),
  };
}

/**
 * The page's choice as it opens a folder in use already, checked: what is
 * done where both have the same thing must be one of the three; whether
 * this Mac is set up like the other is yes or no; a password is text the
 * core takes (`checkPassword`). Nothing else the page sends is passed on.
 * Null when the page sent nothing, as for a folder that isn't in use yet.
 */
export function openChoiceParam(
  raw: unknown,
  checkPassword: (raw: unknown) => string,
): FolderOpenChoice | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw) || !isClashChoice(raw.clash)) {
    throw new Error('Invalid request');
  }
  if (raw.setUpLike !== undefined && typeof raw.setUpLike !== 'boolean') {
    throw new Error('Invalid request');
  }
  return {
    clash: raw.clash,
    ...(raw.setUpLike === true && { setUpLike: true }),
    ...(raw.password !== undefined && {
      password: checkPassword(raw.password),
    }),
  };
}
