// SPDX-License-Identifier: GPL-3.0-or-later
// A folder rule in words, as the Recipes page's Folder Rules tab makes and
// lists it: one sentence, "When a video larger than 50 MB arrives in
// Downloads, run Video for Email and keep the original.", and the parts the
// editor sets it with. Also how a rule stands, what it did, and the menu
// bar's line for the rules at work, in plain words. The core keeps, checks
// and runs rules; this only says them.
//
// Pure: no Electron, Node or React import.
import type { FileKind } from 'offlane-core/shared/fileKinds';
import type {
  RuleMatch,
  RuleState,
  RulesList,
} from 'offlane-core/shared/rules/types';

/** The kinds a rule may look for, in the order the editor offers them.
 *  Documents aren't offered apart: the core takes them as "another kind of
 *  file", as rules were made before they were a kind of their own. */
export const RULE_KINDS: readonly FileKind[] = [
  'video',
  'audio',
  'image',
  'pdf',
  'file',
];

/** A kind of file as the sentence says one: "a video". */
const KIND_WORDS: Record<FileKind, string> = {
  video: 'a video',
  audio: 'a sound file',
  image: 'a picture',
  pdf: 'a PDF',
  document: 'a document',
  file: 'another kind of file',
};

/** A kind as the editor's choice shows it, inside the sentence: "a video". */
export const kindName = (kind: FileKind): string => KIND_WORDS[kind];

/** The units a size is set in, by how many bytes each is: as Finder
 *  counts them. */
export const SIZE_UNITS = { KB: 1e3, MB: 1e6, GB: 1e9 } as const;

export type SizeUnit = keyof typeof SIZE_UNITS;

/** A size in the words a person reads: "50 MB". */
export function sizeWords(bytes: number): string {
  for (const unit of ['GB', 'MB', 'KB'] as const) {
    if (bytes >= SIZE_UNITS[unit]) {
      return `${+(bytes / SIZE_UNITS[unit]).toFixed(1)} ${unit}`;
    }
  }
  return bytes === 1 ? '1 byte' : `${bytes} bytes`;
}

/** A size as the editor sets it: a number and its unit. */
export function sizeParts(bytes: number): { amount: number; unit: SizeUnit } {
  for (const unit of ['GB', 'MB'] as const) {
    if (bytes >= SIZE_UNITS[unit] && bytes % (SIZE_UNITS[unit] / 10) === 0) {
      return { amount: bytes / SIZE_UNITS[unit], unit };
    }
  }
  return { amount: +(bytes / SIZE_UNITS.KB).toFixed(3), unit: 'KB' };
}

/** The bytes a size typed in the editor comes to; null if it can't be one:
 *  not a number, below nothing, or beyond what a disk holds. */
export function sizeBytes(amount: string, unit: SizeUnit): number | null {
  const text = amount.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const bytes = Math.round(Number(text) * SIZE_UNITS[unit]);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}

/** "a, b or c". */
const either = (words: readonly string[]): string =>
  words.length <= 1
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;

/** What a rule looks for, as the sentence's first part: "a video larger
 *  than 50 MB, named like *.mov,". */
export function matchWords(match: RuleMatch): string {
  const kinds = match.kinds ?? [];
  const what =
    kinds.length === 0 || kinds.length === RULE_KINDS.length
      ? 'a file'
      : either(kinds.map((kind) => KIND_WORDS[kind]));
  const parts = [what];
  const { minBytes, maxBytes } = match;
  if (minBytes !== undefined && maxBytes !== undefined) {
    parts.push(`between ${sizeWords(minBytes)} and ${sizeWords(maxBytes)}`);
  } else if (minBytes !== undefined) {
    parts.push(`larger than ${sizeWords(minBytes)}`);
  } else if (maxBytes !== undefined) {
    parts.push(`smaller than ${sizeWords(maxBytes)}`);
  }
  if (match.name) parts.push(`named like “${match.name}”`);
  if (match.olderThanDays) {
    parts.push(
      match.olderThanDays === 1
        ? 'unchanged for a day'
        : `unchanged for ${match.olderThanDays} days`,
    );
  }
  return parts.join(' ');
}

/** A folder as the sentence names it: its own name, from the words main
 *  gave the page ("~/Downloads" is "Downloads"). */
export function folderName(label: string): string {
  const trimmed = label.replace(/\/+$/, '');
  const last = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  if (last === '~') return 'your home folder';
  return last || trimmed || label;
}

/** What becomes of the original, as the page holds it: a folder by the
 *  words it was given. */
export type OriginalWords = 'keep' | 'trash' | { moveTo: { label: string } };

/** What becomes of the original, as the sentence's last part. */
export function originalWords(original: OriginalWords): string {
  if (original === 'keep') return 'keep the original';
  if (original === 'trash') return 'move the original to the Trash';
  return `move the original to ${folderName(original.moveTo.label)}`;
}

/**
 * A rule as one sentence: "When a video larger than 50 MB arrives in
 * Downloads, run Video for Email and keep the original." A part not chosen
 * yet is said as such, so the sentence reads whole while it is made.
 */
export function ruleSentence({
  match,
  folder,
  recipe,
  original,
}: {
  match: RuleMatch;
  /** The words main gave for its folder; null while none is chosen. */
  folder: string | null;
  /** Its recipe's name; null while none is chosen, or it is gone. */
  recipe: string | null;
  original: OriginalWords;
}): string {
  const where = folder === null ? 'a folder' : folderName(folder);
  const run = recipe ?? 'a recipe';
  return `When ${matchWords(match)} arrives in ${where}, run ${run} and ${originalWords(original)}.`;
}

/** How a rule stands, in a word or two, for its row. */
export const STATE_WORDS: Record<RuleState, string> = {
  off: 'Off',
  watching: 'Watching',
  away: 'Folder Not There',
  refused: 'Can’t Read Folder',
  waiting: 'Waiting',
};

/** What a rule is doing now, for its row: "Running on 2 files, 3 waiting". */
export function busyWords(running: number, pending: number): string | null {
  const parts = [
    running > 0 && `Running on ${running} ${running === 1 ? 'file' : 'files'}`,
    pending > 0 && `${pending} waiting`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** Said wherever a rule is made: its run does only what the recipe saves,
 *  as copying, showing or putting results on the tray are done only for
 *  runs a person starts. */
export const RULE_RESULTS_NOTE =
  'A rule saves its results as its recipe says. It doesn’t copy them, show them in Finder or put them on the Top-Edge Tray: that is done only for runs you start.';

/** The menu bar's Folder Rules: the rules at work now, in a line each, and
 *  whether all are paused. Null when there is nothing to show. */
export interface RulesMenu {
  paused: boolean;
  /** "Downloads: Running on 2 files". */
  lines: string[];
}

/**
 * What the menu bar shows of the rules: each that is running or has files
 * waiting, by its folder, with Pause All Rules; or, while they are paused,
 * Resume All Rules. Nothing while no rule is on, or none is at work and
 * they aren't paused. `labelOf` gives a rule's folder in words.
 */
export function rulesMenu(
  list: RulesList,
  labelOf: (folder: string) => string,
): RulesMenu | null {
  const on = list.rules.filter(({ rule }) => rule.on);
  if (on.length === 0) return null;
  const lines = on.flatMap(({ rule, running, pending }) => {
    const busy = busyWords(running, pending);
    return busy ? [`${folderName(labelOf(rule.folder))}: ${busy}`] : [];
  });
  if (lines.length === 0 && !list.paused) return null;
  return { paused: list.paused, lines };
}
