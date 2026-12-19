// What the ⌘K menu asks before an action that can't be undone, and how the
// answer is passed on. Main asks for such an action twice, the second time
// within a few seconds; the menu asks once, in a dialog that waits as long
// as the person takes, and then gives main both asks at once. No Electron,
// Node or React imports, so the launcher page and the unit tests load it.
import type { ActionId, RunResult } from 'offlane-core/shared/launcher/types';

/** What is asked, and the button that does it. */
export interface MenuAsk {
  question: string;
  confirm: string;
  /** A line under the question: what can't be taken back. */
  detail?: string;
  /** The short note once it is done, naming what went (see doneNote). */
  done?: string;
}

/** Said under a question about what is gone for good once done. */
export const CANT_UNDO = 'This can’t be undone.';

/** The longest name a question quotes: a copy's text can be a page long. */
export const ASKED_NAME_MAX = 60;

/** A name as a question quotes it: on one line, and cut where it is long.
 *  It is counted and cut by character, so an emoji is never cut in half. */
export function askedName(title: string): string {
  const line = [...title.replace(/\s+/g, ' ').trim()];
  return line.length > ASKED_NAME_MAX
    ? `${line
        .slice(0, ASKED_NAME_MAX - 1)
        .join('')
        .trimEnd()}…`
    : line.join('');
}

/**
 * What the menu asks before `action` is done to the item named `title`, or
 * null for an action that isn't destructive, which runs at once. Each asks
 * in the words of what it does: "Delete “example.com”?", with Delete.
 */
export function menuAsk(
  action: { id: ActionId; title: string; destructive?: boolean },
  title: string,
): MenuAsk | null {
  if (!action.destructive) return null;
  const name = `“${askedName(title)}”`;
  switch (action.id) {
    case 'trash':
      return {
        question: `Move ${name} to the Trash?`,
        confirm: 'Move to Trash',
      };
    case 'delete-pad-page':
      return { question: `Move ${name} to the bin?`, confirm: 'Move to Bin' };
    case 'delete-all-clips':
      return {
        question: 'Delete every copy, pinned ones too?',
        confirm: 'Delete All',
        detail: CANT_UNDO,
      };
    case 'force-quit-app':
      return { question: `Force Quit ${name}?`, confirm: 'Force Quit' };
    // A command that asks first, such as Restart: named by itself.
    case 'run':
      return { question: `${askedName(title)}?`, confirm: askedName(title) };
    default:
      return {
        question: `Delete ${name}?`,
        confirm: 'Delete',
        detail: CANT_UNDO,
        done: `Deleted ${name}`,
      };
  }
}

/** What main says once something is deleted that names nothing of it:
 *  "Deleted", "Quicklink deleted". */
const PLAIN_DELETED = /^(?:[A-Za-z]+ deleted|Deleted)\.?$/;

/**
 * What was asked about in the menu, once done: main's answer with the
 * ask's own note (`done`, "Deleted “example.com”") where main says nothing,
 * or only that something was deleted, so the note names what went. It
 * names what went for good, in a name that may be long, so it is given the
 * time of a note that takes reading: in the footer, and before the panel
 * hides after it. Main's own words are kept where they say more, such as
 * how many went or why nothing did, and so is any answer that isn't a
 * plain done.
 */
export function doneNote(result: RunResult, ask: MenuAsk | null): RunResult {
  if (!ask?.done || result.kind !== 'done') return result;
  if (result.confirm || result.refused || result.job || result.hide) {
    return result;
  }
  if (result.toast && !PLAIN_DELETED.test(result.toast.trim())) return result;
  return { ...result, toast: ask.done, slow: true };
}

/**
 * Runs what was already asked about in the menu: `send` once, and once more
 * at once if main asks for the second time, which it then takes as said.
 * Main asking a third time is passed on as it is.
 */
export async function runAsked(
  send: () => Promise<RunResult>,
): Promise<RunResult> {
  const first = await send();
  return first.kind === 'done' && first.confirm ? send() : first;
}
