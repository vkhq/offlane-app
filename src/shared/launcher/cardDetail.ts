// The lines under a run's title on its launcher card, as the card draws
// them. No Electron, Node or React imports, so the page and the unit tests
// load it.

/**
 * The most letters a saved file's name takes on a card. "Saved as", the
 * name, its size and "75% smaller" then fit in the card's two lines at
 * any panel size, so a very long name never pushes the size out of view.
 */
export const CARD_NAME_LETTERS = 40;

/** The most letters of a note drawn at all: far more than the card shows. */
const MOST_LETTERS = 2000;

/** The most lines drawn: a note has two, a reason and what was saved. */
const MOST_LINES = 4;

/**
 * A run's note in its lines, as the core broke it: where and why its
 * results were saved on a line of its own, then "Saved as …"; or how far it
 * is, then that it can take a few minutes. Blank lines and the spaces about
 * each are left out.
 */
export function detailLines(detail: string): string[] {
  return detail
    .slice(0, MOST_LETTERS)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, MOST_LINES);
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
