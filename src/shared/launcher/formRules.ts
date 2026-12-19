// What a form's page decides for itself: what of a form is kept while another
// screen is over it, where a menu of choices is ruled, and which key sends it
// again when main asks for that. No Electron, Node or React imports, so the
// launcher page and the unit tests load it.
import type { KeyPress } from 'offlane-core/shared/launcher/moveKeys';
import type { RunResult } from 'offlane-core/shared/launcher/types';
import type {
  FormField,
  FormOption,
  FormValues,
} from 'offlane-core/shared/launcher/views';

/** What sending a form came to: what is wrong with it, by field, and
 *  whether main asks for it to be sent again before it does it. */
export interface FormAnswer {
  errors: Record<string, string>;
  again?: boolean;
}

/**
 * Whether a key press sends a form again that main asked to have sent again
 * before it does something that can't be undone, such as moving old
 * screenshots to the Trash. Its question says "↵ again", so a plain ↵ does
 * it, whichever field has the keys: a menu of choices would otherwise take
 * that ↵ to open itself. Only while the question stands; ⌘↵ sends a form
 * at any time, and goes on doing so.
 */
export const sendsAgain = (press: KeyPress, asked: boolean): boolean =>
  asked &&
  press.key === 'Enter' &&
  !press.metaKey &&
  !press.ctrlKey &&
  !press.altKey &&
  !press.shiftKey;

/** The button that sends the form a quicklink is made or changed in, as
 *  the core names it. */
export const SAVE_QUICKLINK = 'Save Quicklink';

/**
 * Whether what is typed in the search field is done with once a form is
 * sent. A quicklink's form is found by typing ("quicklink"), and once it is
 * saved the launcher is back at the search with that still typed: new
 * typing would run on to it. So it goes, where the form was saved and
 * closed, straight back to the search (`under`, the screens open beneath
 * it, is none: a list beneath keeps what is typed in it, which is its own).
 * A form with something wrong, one asked for again, or one that stays open
 * leaves what is typed alone; so does one the panel hides for, now or
 * after its note, as the form is then not closed here.
 */
export const typedDoneAfterForm = (
  form: { submit: string } | undefined,
  result: RunResult,
  under: number,
): boolean =>
  form?.submit === SAVE_QUICKLINK &&
  under === 0 &&
  result.kind === 'done' &&
  result.pop === true &&
  !result.hide &&
  !result.thenHide &&
  !result.confirm &&
  !result.refused;

/**
 * What is kept of a form while another screen is open over it, to fill it
 * in again when that one closes. A password isn't: it is left empty, so that
 * once it has been sent the page holds it nowhere, and it is typed again by
 * whoever comes back to the form.
 */
export function valuesToKeep(
  fields: readonly FormField[],
  values: FormValues,
): FormValues {
  const secret = new Set(
    fields.flatMap((field) =>
      field.kind === 'text' && field.secret ? [field.id] : [],
    ),
  );
  if (secret.size === 0) return values;
  return Object.fromEntries(
    Object.entries(values).map(([id, value]) => [
      id,
      secret.has(id) ? '' : value,
    ]),
  );
}

/**
 * Whether a form is a list of ticks: it has fields, and every one is a
 * checkbox. Such a form is drawn as rows across the whole panel, each with
 * its tick first and its name beside it, and not with each name in the
 * labels' column. What is ticked there is often named by a path ("~/Library/
 * Caches/…" of an app being removed) or an app's long name, which that
 * narrow column can't hold.
 */
export const isTickList = (fields: readonly FormField[]): boolean =>
  fields.length > 0 && fields.every(({ kind }) => kind === 'checkbox');

/** The ticks a project's form ends with, by the ids the core gives them:
 *  each app, document, file and tab it opens, each browser to allow, and
 *  where its windows are. */
const LISTED_TICK = /^(?:(?:app|doc|file|tab|allow):.+|windows)$/;

/**
 * Where the list of ticks that ends a project's form starts, after its
 * other fields; -1 where the form has none. Made, changed or saved from
 * what is open, a project's form ticks each app, document and tab to open:
 * those are drawn as a list of ticks across the panel, as a form of ticks
 * alone is, since a tab's title or a document's name can't be held in the
 * labels' column. Every other form is drawn as it was.
 */
export function listedTicksFrom(fields: readonly FormField[]): number {
  let at = fields.length;
  while (
    at > 0 &&
    fields[at - 1].kind === 'checkbox' &&
    LISTED_TICK.test(fields[at - 1].id)
  ) {
    at -= 1;
  }
  return at > 0 && at < fields.length ? at : -1;
}

/**
 * Whether a rule is drawn under the choice at `index`. A note sets a choice
 * apart ("Default"), and the rule ends those set apart: so it follows the
 * last of them, where one without a note comes next. Where every choice has
 * a note (each backup's size) there is nothing to set apart, and no rule.
 */
export function ruledAfter(
  options: readonly { note?: string }[],
  index: number,
): boolean {
  const next = options[index + 1];
  return Boolean(options[index]?.note) && next !== undefined && !next.note;
}

/** How many rules a menu of these choices has, for its height. */
export const ruleCount = (options: readonly { note?: string }[]): number =>
  options.filter((_option, index) => ruledAfter(options, index)).length;

/** The longest name of a button main may ask to have pressed as a form
 *  shows: far longer than any the core names. */
export const MAX_PRESS = 40;

/** A button main asked to have pressed as a view shows, as it came from
 *  over the core's connection: a short name, or nothing. */
export const pressOnShow = (raw: unknown): string | undefined =>
  typeof raw === 'string' && raw.length > 0 && raw.length <= MAX_PRESS
    ? raw
    : undefined;

/**
 * The field a form's file button fills in when `press` names that button
 * as the form shows (the core asks for it to have a folder chosen for a
 * quicklink at once): the first link field, which is where the button is
 * drawn. Null when `press` names any other button, or the form has no
 * such field: the form is then shown as it is.
 */
export function fileFieldPressed(
  fields: readonly FormField[],
  press: string | undefined,
): string | null {
  if (press !== 'file') return null;
  const field = fields.find((one) => one.kind === 'text' && one.link);
  return field?.id ?? null;
}

/** Why the folder chooser opens by itself over a quicklink's form: the
 *  folder it names isn't on this Mac, and is to be found again. */
export const FOLDER_ELSEWHERE_WORDS =
  'This quicklink’s folder isn’t on this Mac. Choose where it is here.';

/** What the form says once that chooser is closed with nothing chosen:
 *  the way to it again, by the button's spoken name. */
export const FOLDER_BUTTON_WORDS =
  'This quicklink’s folder isn’t on this Mac. Choose where it is with Choose File or Folder beside the link.';

/** What the form says once a folder is chosen for it: what it is no longer
 *  missing, and the button that keeps it, by its name (`submit`). */
export const folderChosenWords = (submit: string): string =>
  `Folder chosen. ${submit} keeps it.`;

/** Whether a link is a plain path, written as a person writes one in
 *  Terminal, rather than a URL. */
const plainPath = (link: string): boolean => /^\s*[/~]/.test(link);

/**
 * The link a chosen file or folder goes in the field as: the core answers
 * with a `file://` URL, which is kept where the link was a URL or
 * empty, and written back as the plain path it names where the link was a
 * plain path, so the person's way of writing it stays. A path with a brace
 * in it stays a URL, where the brace is written as a code: plain, it would
 * be read as a placeholder. So does one that ends in a space or a line
 * break: a link is saved trimmed, so plain, it would name another folder.
 * Anything that isn't a file URL of this Mac is kept as it came.
 */
export function chosenLink(before: string, chosen: string): string {
  if (!plainPath(before) || !chosen.startsWith('file://')) return chosen;
  try {
    const url = new URL(chosen);
    if (
      url.protocol !== 'file:' ||
      (url.host !== '' && url.host !== 'localhost')
    ) {
      return chosen;
    }
    const path = decodeURIComponent(url.pathname);
    return path.startsWith('/') &&
      !/[{}\0]/.test(path) &&
      path.trimEnd() === path
      ? path
      : chosen;
  } catch {
    // A code that doesn't stand for a character.
    return chosen;
  }
}

/** What a form says at its top as it shows: why its file button was
 *  pressed for the person, where main asked for that; else nothing. */
export const pressedWords = (
  fields: readonly FormField[],
  press: string | undefined,
): string | null =>
  fileFieldPressed(fields, press) === null ? null : FOLDER_ELSEWHERE_WORDS;

/**
 * What a choice says under it once main has changed what its default is,
 * as the field it follows from changed: a web link's Open With, which then
 * opens in the browser, says so ("Opens in Safari, the default for this
 * link."). Nothing while the default is still the one first given, or
 * another choice is made.
 */
export function defaultChangedWords(
  given: FormOption | undefined,
  now: FormOption,
  chosen: string,
): string | null {
  if (!given || chosen !== now.value || given.label === now.label) return null;
  return `Opens in ${now.label}, the default for this link.`;
}
