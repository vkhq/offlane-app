// The lines under a run's title on its launcher card, as the card draws
// them. No Electron, Node or React imports, so the page and the unit tests
// load it.
import { SHEET_WORDS } from 'offlane-core/shared/sheets/formats';

/**
 * The most letters a saved file's name takes on a card. "Saved as", the
 * name, its size and "75% smaller" then fit in the card's two lines at
 * any panel size, so a very long name never pushes the size out of view.
 */
export const CARD_NAME_LETTERS = 40;

/** The most letters of a note drawn at all: far more than the card shows. */
const MOST_LETTERS = 2000;

/** The most lines drawn: a note has a few, a reason, what was saved and
 *  the tool's own note, each a sentence. */
const MOST_LINES = 6;

/**
 * A run's note in its lines, as the core broke it, and each of its
 * sentences on a line of its own: where and why its results were saved,
 * then "Saved as …", then the tool's own note; or how far it is, then that
 * it can take a few minutes. A line is never broken in the middle of a
 * sentence as it wraps. Blank lines and the spaces about each are left out.
 */
export function detailLines(detail: string): string[] {
  return detail
    .slice(0, MOST_LETTERS)
    .split(/\r?\n/)
    .flatMap(sentences)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, MOST_LINES);
}

/** Where a sentence ends and the next, begun with a capital, starts. */
const SENTENCE_END = /(?<=[.!?])\s+(?=\p{Lu})/gu;

/** Where the first sentence of `text` ends, outside any name in quotes,
 *  as “Dr. Who_files”: a stop in a name ends no sentence. */
function sentenceEnd(text: string): RegExpExecArray | null {
  SENTENCE_END.lastIndex = 0;
  for (let end = SENTENCE_END.exec(text); end; end = SENTENCE_END.exec(text)) {
    const before = text.slice(0, end.index);
    const opened = before.split('“').length - before.split('”').length;
    if (opened <= 0) return end;
  }
  return null;
}

/**
 * A line in its sentences. The names in "Saved as … (61 MB)" are never
 * broken, whatever is in them: a name such as "Dr. Who.mov" isn't taken to
 * end a sentence, as the size after the names says where they end. Nor is
 * a name in quotes, which is whole between them.
 */
function sentences(line: string): string[] {
  const out: string[] = [];
  let rest = line.trim();
  while (rest !== '') {
    // Past the names and their size, in a line that says what was saved.
    const sizes = rest.startsWith(SAVED_AS)
      ? SIZES.exec(rest.slice(SAVED_AS.length))
      : null;
    const from = sizes ? SAVED_AS.length + sizes.index + sizes[0].length : 0;
    const end = sentenceEnd(rest.slice(from));
    if (!end) {
      out.push(rest);
      break;
    }
    out.push(rest.slice(0, from + end.index));
    rest = rest.slice(from + end.index + end[0].length);
  }
  return out;
}

/**
 * A name cut in the middle to `most` letters, as the held file's chip cuts
 * one: "Quarterly report for the board…s-v3.pdf". Its extension and the few
 * letters before it stay, as they tell one version from another.
 */
export function middleCut(name: string, most = CARD_NAME_LETTERS): string {
  const letters = Array.from(name);
  if (letters.length <= most) return name;
  const extension = /\.[^.\s]{1,5}$/.exec(name)?.[0] ?? '';
  const end = letters.slice(-(Array.from(extension).length + 4));
  const start = letters.slice(0, most - 1 - end.length);
  return `${start.join('').trimEnd()}…${end.join('').trimStart()}`;
}

/** What a run saved, in size, as the core says it after the names: "(61
 *  MB)", "(2 files, 1.2 GB)" or "(61 MB, 75% smaller)". It ends the
 *  sentence or is followed by where it was saved, so a name that has a size
 *  in it, such as "Lecture (720 MB).mov", isn't taken to end there. */
const SIZES =
  / \((?:\d+ files, )?\d+(?:\.\d+)? (?:bytes?|KB|MB|GB|TB)(?:, \d+% smaller)?\)(?=\.(?:\s|$)| in |$)/;

const SAVED_AS = 'Saved as ';

/**
 * A line with the names in "Saved as … (61 MB, 75% smaller)" cut in the
 * middle, so the size after them stays in view however long they are. A
 * line that says no size is left as it is: nothing after its names marks
 * where they end.
 */
export function shortNames(line: string, most = CARD_NAME_LETTERS): string {
  if (!line.startsWith(SAVED_AS)) return line;
  const rest = line.slice(SAVED_AS.length);
  const sizes = SIZES.exec(rest);
  if (!sizes) return line;
  const names = rest.slice(0, sizes.index);
  return `${SAVED_AS}${middleCut(names, most)}${rest.slice(sizes.index)}`;
}

/** The words by which a tool's note says part of what was asked wasn't
 *  done: pictures left out of a document, pages skipped, a page's picture
 *  that couldn't be kept, so only its text is there. */
const WARNS = /\b(?:left out|skipped)\b|\bcouldn[’']t be kept\b/i;

/** What a tool's note says of a format the person chose, which keeps only
 *  part of a document by its nature: what they asked for, not a warning.
 *  Each is said with every result made in that format, so a warning for it
 *  would be drawn on every such card and tell the person nothing: a
 *  document as plain text, a PDF's text alone, a spreadsheet's values
 *  alone, and a laid-out document made into one whose words flow. */
const CHOSEN: readonly string[] = [
  'Saved as plain text: formatting and pictures are left out.',
  'Only the PDF’s text was kept: pictures, and where things sat on its pages, were left out.',
  SHEET_WORDS.valuesOnly,
  'Page design isn’t kept: headers, footers, columns and exact fonts are left out.',
];

/** A line without the names in it, so a file called "skipped.mov" never
 *  reads as a warning: the names in "Saved as … (61 MB)" before their size,
 *  and any name in quotes. A "Saved as" line with no size after its names
 *  is all names, as nothing marks where they end. */
function withoutNames(line: string): string {
  const unquoted = line.replace(/“[^”]*”/g, '');
  if (!unquoted.startsWith(SAVED_AS)) return unquoted;
  const rest = unquoted.slice(SAVED_AS.length);
  const sizes = SIZES.exec(rest);
  return sizes ? rest.slice(sizes.index + sizes[0].length) : '';
}

/**
 * Whether a run's note warns that part of what was asked was left out or
 * skipped, as "Some pictures were left out to keep the file small." The
 * run still ended well, so its card says so with a warning rather than a
 * plain tick. Only the note's own words count, never a name it says.
 */
export function noteWarns(detail: string): boolean {
  return detailLines(detail).some(
    (line) => !CHOSEN.includes(line) && WARNS.test(withoutNames(line)),
  );
}

/**
 * The one name a run's note says it saved, from its "Saved as … (61 MB)":
 * "clip muted.mov". Null where it saved several, where no size follows the
 * names, as nothing then marks where a name ends, or where it saved none.
 */
export function savedName(detail: string): string | null {
  const line = detailLines(detail).find((one) => one.startsWith(SAVED_AS));
  if (line === undefined) return null;
  const rest = line.slice(SAVED_AS.length);
  const sizes = SIZES.exec(rest);
  // "(2 files, 1.2 GB)": names of several, joined by commas that a name
  // can have too.
  if (!sizes || /^ \(\d+ files, /.test(sizes[0])) return null;
  const name = rest.slice(0, sizes.index).trim();
  return name === '' ? null : name;
}

/** The time a run ended, by this Mac's clock: "14:05", as a capture's;
 *  with its seconds, "14:05:12", where the minute alone tells nothing. */
export const endedTime = (at: number, seconds = false): string =>
  new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds && { second: '2-digit' }),
  });

/** A card, as far as telling it from another goes. */
interface NamedCard {
  id: string;
  title: string;
  state: string;
  endedAt?: number;
}

/** What each of `cards` gives by `tell`, where every one gives something
 *  and no two the same; else null. */
function apart(
  cards: readonly NamedCard[],
  tell: (card: NamedCard) => string | null,
): string[] | null {
  const told = cards.map(tell);
  const words = told.filter((one): one is string => one !== null);
  return words.length === cards.length && new Set(words).size === words.length
    ? words
    : null;
}

/**
 * What tells apart the cards that share a title, as two runs on the same
 * file both read "Compressed short.mp4", by id: the time each ended, to the
 * minute where no two ended in the same one, else to the second. Never the
 * name each saved: the line under the title says it already, and twice on
 * one card reads as a fault. A card whose title is its own, a run still
 * under way, and cards no time tells apart get nothing. `time` words a
 * time, with its seconds or not, as the tests give it.
 */
export function cardTellers(
  cards: readonly NamedCard[],
  time: (at: number, seconds: boolean) => string = endedTime,
): Map<string, string> {
  const tellers = new Map<string, string>();
  const byTitle = Map.groupBy(
    cards.filter((card) => card.state !== 'running'),
    (card) => card.title,
  );
  const when = (seconds: boolean) => (card: NamedCard) =>
    card.endedAt === undefined ? null : time(card.endedAt, seconds);
  for (const same of byTitle.values()) {
    if (same.length < 2) continue;
    const words = apart(same, when(false)) ?? apart(same, when(true));
    if (words === null) continue;
    same.forEach((card, index) => tellers.set(card.id, words[index]));
  }
  return tellers;
}

/** A card's title, with what tells it from another of the same title. */
export const cardName = (title: string, teller: string | undefined): string =>
  teller === undefined ? title : `${title} · ${teller}`;
