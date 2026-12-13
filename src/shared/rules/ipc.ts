// SPDX-License-Identifier: GPL-3.0-or-later
// Folder rules as the main window's page reaches them: the channels, what
// each answers, and what main checks of what the page sends. A rule names
// folders, which the page is never given: main gives it a token for each,
// with words to show, and swaps the token back before the core sees the
// rule. What a rule did is told by file names alone.
//
// Pure: no Electron, Node or React import.
import {
  ACTION_ID,
  type DryRunFile,
  type FolderRule,
  isRuleId,
  type RuleAction,
  type RuleUndo,
  RULES_TOPIC,
  type RuleView,
} from 'offlane-core/shared/rules/types';

import type { PageFolder } from '../recipes/ipc';

export const RULES_IPC = {
  list: 'rules:list',
  save: 'rules:save',
  remove: 'rules:remove',
  pause: 'rules:pause',
  dryRun: 'rules:dry-run',
  runHere: 'rules:run-here',
  log: 'rules:log',
  undo: 'rules:undo',
  /** The system's folder dialog, for a folder to watch or move files to. */
  chooseFolder: 'rules:choose-folder',
  /** core → page: a rule, its state or the log changed; ask again. The
   *  core's own topic, a ping with nothing in it, so it reaches the page
   *  as it is. */
  changed: RULES_TOPIC,
} as const;

/** What becomes of a file, as the page holds it: a folder by token. */
export type PageOriginal = 'keep' | 'trash' | { moveTo: PageFolder };

/** A rule as the page holds it: its folders by token, with words. */
export type PageRule = Omit<FolderRule, 'folder' | 'original'> & {
  folder: PageFolder;
  original: PageOriginal;
};

/** A rule being made, not kept yet: its folder may not be chosen. */
export type PageDraft = Omit<PageRule, 'folder'> & {
  folder: PageFolder | null;
};

/** A rule as a list shows it, for the page. */
export type PageRuleView = Omit<RuleView, 'rule'> & { rule: PageRule };

export interface PageRulesList {
  paused: boolean;
  rules: PageRuleView[];
}

/** One thing a rule did, for the page: the file it ran on and what it
 *  saved by name, and where a file was moved to by the folder's words. */
export type PageRuleAction = Omit<
  RuleAction,
  'file' | 'results' | 'movedTo'
> & {
  file: string;
  results: string[];
  movedTo?: string;
};

/** A rule kept, or why it can't be. */
export type PageRuleAnswer =
  | { ok: true; rule: PageRule }
  | { ok: false; problem: string };

/** What a rule would do to each file in its folder now, or why not. */
export type PageDryRun =
  | { ok: true; files: DryRunFile[]; more: number }
  | { ok: false; problem: string };

/** `window.rules`: the Recipes page's Folder Rules tab. */
export interface RulesApi {
  list(): Promise<PageRulesList>;
  save(rule: PageRule): Promise<PageRuleAnswer>;
  remove(id: string): Promise<void>;
  /** Pauses every rule, or carries on. */
  pause(paused: boolean): Promise<void>;
  dryRun(rule: PageRule): Promise<PageDryRun>;
  /** Runs a kept rule on files in its folder, by name. */
  runHere(id: string, names: readonly string[]): Promise<{ started: number }>;
  log(before?: string): Promise<{ actions: PageRuleAction[]; more: boolean }>;
  undo(action: string): Promise<RuleUndo>;
  /** Null when the person chose no folder. */
  chooseFolder(): Promise<PageFolder | null>;
  onChanged(listener: () => void): () => void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The largest rule a page may send, as JSON. */
export const MAX_PAGE_RULE = 16 * 1024;

/** The most names Run on What's Here takes at once. */
export const MAX_HERE_NAMES = 1000;

/** How many of the log's actions a page is given at a time. */
export const LOG_PAGE = 50;

/** A rule's id from the page, or refused. */
export function ruleIdParams(id: unknown): { id: string } {
  if (!isRuleId(id)) throw new Error('Invalid request');
  return { id };
}

/** An action's id from the page, or refused. */
export function actionParams(action: unknown): { action: string } {
  if (typeof action !== 'string' || !ACTION_ID.test(action)) {
    throw new Error('Invalid request');
  }
  return { action };
}

export function pauseParams(paused: unknown): { paused: boolean } {
  if (typeof paused !== 'boolean') throw new Error('Invalid request');
  return { paused };
}

/** A page of the log, from the page: before an action, if given. */
export function logParams(before: unknown): {
  before?: string;
  limit: number;
} {
  if (before === undefined || before === null) return { limit: LOG_PAGE };
  return { before: actionParams(before).action, limit: LOG_PAGE };
}

/** A file's own name in a folder: nothing that climbs out of it. */
const isPlainName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 255 &&
  value !== '.' &&
  value !== '..' &&
  !value.includes('/') &&
  !value.includes('\0');

/** Run on What's Here's names, from the page: names alone, in its folder. */
export function hereParams(
  id: unknown,
  names: unknown,
): { id: string; names: string[] } {
  if (
    !Array.isArray(names) ||
    names.length === 0 ||
    names.length > MAX_HERE_NAMES ||
    !names.every(isPlainName)
  ) {
    throw new Error('Invalid request');
  }
  return { ...ruleIdParams(id), names: [...new Set(names as string[])] };
}

/**
 * A rule as the page sent it, with each folder's token swapped for the
 * folder main gave this page that token for: only its size and its folders
 * are looked at here, as the core reads the rest as untrusted. A token this
 * page wasn't given is refused in words the page shows.
 */
export function ruleFromPage(
  raw: unknown,
  folderOf: (token: unknown) => string | null,
): unknown {
  if (!isObject(raw)) throw new Error('Invalid request');
  let size: number;
  try {
    size = JSON.stringify(raw).length;
  } catch {
    throw new Error('Invalid request');
  }
  if (size > MAX_PAGE_RULE) throw new Error('That rule is too large');
  if (!isObject(raw.folder)) throw new Error('Choose a folder to watch');
  const folder = folderOf(raw.folder.folder);
  if (folder === null) throw new Error('Choose the folder to watch again');
  let original = raw.original;
  if (isObject(original)) {
    const to = isObject(original.moveTo)
      ? folderOf(original.moveTo.folder)
      : null;
    if (to === null)
      throw new Error('Choose the folder to move files to again');
    original = { moveTo: to };
  }
  return { ...raw, folder, original };
}

/** A rule as the page may hold it: its folders as tokens (`tokenOf`) and
 *  words to show (`labelOf`). */
export function ruleForPage(
  rule: FolderRule,
  tokenOf: (folder: string) => string,
  labelOf: (folder: string) => string,
): PageRule {
  const asPage = (folder: string): PageFolder => ({
    folder: tokenOf(folder),
    label: labelOf(folder),
  });
  const { original } = rule;
  return {
    ...rule,
    folder: asPage(rule.folder),
    original:
      typeof original === 'object'
        ? { moveTo: asPage(original.moveTo) }
        : original,
  };
}

/** A path's own name: "/Users/a/Clip.mov" is "Clip.mov". */
const nameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

/** The folder a path is in: "/Users/a/Clip.mov" is "/Users/a". */
const folderOfPath = (file: string): string =>
  file.slice(0, Math.max(file.lastIndexOf('/'), 1));

/** One thing a rule did, as the page may see it: names, never where. */
export function actionForPage(
  action: RuleAction,
  labelOf: (folder: string) => string,
): PageRuleAction {
  const { file, results, movedTo, ...rest } = action;
  return {
    ...rest,
    file: nameOf(file),
    results: results.map(nameOf),
    ...(movedTo !== undefined && { movedTo: labelOf(folderOfPath(movedTo)) }),
    // Its words are the core's, which may name where the file is.
    ...(rest.error !== undefined && { error: plainError(rest.error, file) }),
  };
}

/** An error's words with the file they are about named, not placed; any
 *  other path in them leaves only a plain word, as a page is never told
 *  where anything is. */
export function plainError(error: string, file: string): string {
  const shown = error.split(file).join(nameOf(file)).slice(0, 300);
  return /(?:^|[\s"'“‘(])\/[^\s/]/.test(shown) ? 'It couldn’t be done' : shown;
}
