// SPDX-License-Identifier: GPL-3.0-or-later
// Links into the app: `offlane://…`, opened from a web page, a script, a
// Shortcut or another app. Each names a page to open, and what to open it
// with, opens the launcher, brings back a sign-in done in the browser, or
// runs one of the launcher's items. Anything could have made one, so each
// part is checked here and nothing in a link is started or sent anywhere: a
// tool only opens with its files or link added, for the person to start,
// and the launcher only with words typed in its search field. A link that
// runs an item names it by its id alone, and is handed to the core as it
// came: the core decides whether there is such an item and whether a link
// may run it. No Electron import, so unit tests can load it.
//
//   offlane://                              Home
//   offlane://history                       History
//   offlane://settings[/<group>]            Settings, on a group
//   offlane://<tool-id>                     a tool, in a new tab
//   offlane://<tool-id>?file=<path>[&file=…]  …with these files added (or
//                                           folders, for a tool that
//                                           takes them as themselves)
//   offlane://<tool-id>?link=<https link>   …with this link pasted in
//   offlane://launcher[?q=<text>]           the launcher, as its hotkey
//                                           opens it, with this typed
//   offlane://auth?code=<code>&state=<state>  a sign-in, handed back
//   offlane://run/<item-id>                 an item of the launcher's, run
//   offlane://scheme/<packed scheme>        a colour scheme, offered
import { parseDeepLink as runLinkItem } from 'offlane-core/shared/launcher/deepLink';
import { schemeLinkPayload } from 'offlane-core/shared/launcher/scheme';

/** The scheme the app is registered for. Forks: change it with the brand. */
export const URL_SCHEME = 'offlane';

/** Longest link taken, in characters: more is no link of ours. */
const MAX_LENGTH = 16 * 1024;

/** Most files one link opens a tool with. */
export const MAX_FILES = 50;

/** Longest web link a tool is opened with. */
const MAX_WEB_LINK = 2048;

/** Most characters a link types in the launcher's search field. */
export const MAX_LAUNCHER_QUERY = 200;

/** A tool's id, as its page's route takes it. */
const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A Settings group's id. */
const GROUP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A one-time sign-in code or its state: URL-safe base64, as made. */
const HAND_BACK = /^[A-Za-z0-9_-]{16,512}$/;

/** The tools that are opened with a web link rather than files. */
const LINK_TOOLS: ReadonlySet<string> = new Set(['download-video']);

/**
 * Tools whose page takes any file, though their manifest names no kind of
 * file: a tool that names none isn't offered for every file the launcher
 * holds. A link may give them files all the same, as a drop on their page
 * may.
 */
export const ANY_FILE_TOOLS: ReadonlySet<string> = new Set([
  'create-archive',
  'extract-archive',
]);

/**
 * Tools whose page takes a folder dropped on it as itself, to work on,
 * rather than as the files in it. A link may give them folders too.
 */
export const FOLDER_TOOLS: ReadonlySet<string> = new Set([
  'batch-rename',
  'create-archive',
]);

export type DeepLink =
  | {
      kind: 'page';
      /** The route, as the main window's page takes it. */
      path: string;
      /** Absolute paths to add, for a tool that takes files. */
      files?: string[];
      /** Whether a folder among them is added as itself, for a tool
       *  whose page takes folders. */
      folders?: true;
      /** A web link to paste in, for a tool that takes one. */
      link?: string;
    }
  /** The launcher, shown as its hotkey shows it, with these words typed
   *  in its search field if given: only typed, never run. */
  | { kind: 'launcher'; query?: string }
  | { kind: 'sign-in'; code: string; state: string }
  /** One of the launcher's items to run: the link as it came, for the
   *  core to read again and check. */
  | { kind: 'run'; url: string }
  /** A colour scheme to offer the person: the link as it came, whose
   *  packed part has only been looked at for what it is made of. What it
   *  holds is read, and checked whole, by what adds it. */
  | { kind: 'scheme'; url: string };

/** What the app knows of its tools, to check a link against. */
export interface KnownTools {
  /** Every tool there is a page for. */
  ids: ReadonlySet<string>;
  /** Those that take files. */
  takeFiles: ReadonlySet<string>;
  /** Those of them that also take folders as themselves (none if not
   *  given). */
  takeFolders?: ReadonlySet<string>;
}

/**
 * What a link may open, from the tools there are and the kinds of file
 * each one's manifest names. A tool takes files from a link if it names a
 * kind, or if its page takes any file though it names none; folders only
 * if its page takes them as themselves.
 */
export function linkTools(
  accepts: ReadonlyMap<string, { readonly accepts: readonly string[] }>,
): KnownTools {
  const ids = new Set(accepts.keys());
  const takeFiles = new Set(
    [...accepts]
      .filter(([id, info]) => info.accepts.length > 0 || ANY_FILE_TOOLS.has(id))
      .map(([id]) => id),
  );
  const takeFolders = new Set(
    [...FOLDER_TOOLS].filter((id) => takeFiles.has(id)),
  );
  return { ids, takeFiles, takeFolders };
}

/** What a path a link gave turned out to be, once looked at. */
export interface FoundPath {
  isFile(): boolean;
  isDirectory(): boolean;
}

/**
 * Whether a path a link gave is added: a file always, a folder only where
 * the link's tool takes folders as themselves, and nothing else (a device
 * or a socket, say).
 */
export function isAddable(found: FoundPath, link: { folders?: true }): boolean {
  if (found.isFile()) return true;
  return link.folders === true && found.isDirectory();
}

/**
 * The page or sign-in `raw` names, or null if it is no link of ours, or any
 * part of it isn't what such a link holds: a tool there is no page for, a
 * file path that isn't absolute, a link that isn't http(s), files for a
 * tool that takes a link, or the other way round.
 */
export function parseDeepLink(raw: string, tools: KnownTools): DeepLink | null {
  if (typeof raw !== 'string' || raw.length > MAX_LENGTH) return null;
  // Read as the core reads it, and before anything else: an item's id is
  // no page's route.
  if (runLinkItem(raw) !== null) return { kind: 'run', url: raw };
  // Before its parts are put in lower case, which would spoil what it
  // packs.
  if (schemeLinkPayload(raw) !== null) return { kind: 'scheme', url: raw };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${URL_SCHEME}:`) return null;
  // `offlane://history/x` has host "history" and path "/x"; `offlane:history`
  // has none, and its path holds it all.
  const parts = [url.host, ...url.pathname.split('/')]
    .filter((part) => part !== '')
    .map((part) => part.toLowerCase());
  const [first = '', ...rest] = parts;
  const { searchParams: query } = url;

  if (first === '' || first === 'home') {
    return rest.length === 0 ? { kind: 'page', path: '/' } : null;
  }
  if (first === 'history') {
    return rest.length === 0 ? { kind: 'page', path: '/history' } : null;
  }
  if (first === 'settings') {
    if (rest.length === 0) return { kind: 'page', path: '/settings' };
    const [group] = rest;
    return rest.length === 1 && GROUP_ID.test(group)
      ? { kind: 'page', path: `/settings/${group}` }
      : null;
  }
  if (first === 'launcher') {
    if (rest.length > 0) return null;
    // Anything else it holds is no part of this link, and is left alone.
    const queries = query.getAll('q');
    if (queries.length > 1) return null;
    const [typed = ''] = queries;
    if (typed === '') return { kind: 'launcher' };
    return isPlainQuery(typed) ? { kind: 'launcher', query: typed } : null;
  }
  if (first === 'auth') {
    const code = query.get('code');
    const state = query.get('state');
    if (rest.length > 0 || !code || !state) return null;
    if (!HAND_BACK.test(code) || !HAND_BACK.test(state)) return null;
    return { kind: 'sign-in', code, state };
  }
  if (rest.length > 0 || !TOOL_ID.test(first) || !tools.ids.has(first)) {
    return null;
  }
  const page: DeepLink = { kind: 'page', path: `/${first}` };
  const files = query.getAll('file');
  const links = query.getAll('link');
  if (files.length > 0 && links.length > 0) return null;
  if (files.length > 0) {
    if (!tools.takeFiles.has(first) || files.length > MAX_FILES) return null;
    if (!files.every(isAbsolutePath)) return null;
    return {
      ...page,
      files: [...new Set(files)],
      ...(tools.takeFolders?.has(first) === true && { folders: true as const }),
    };
  }
  if (links.length > 0) {
    const [link] = links;
    if (links.length > 1 || !LINK_TOOLS.has(first) || !isWebLink(link)) {
      return null;
    }
    return { ...page, link };
  }
  return page;
}

/**
 * The link among `argv`, if the app was started with one (Windows and
 * Linux pass it as an argument; macOS sends it as an event instead).
 */
export function deepLinkArg(argv: readonly string[]): string | null {
  const prefix = `${URL_SCHEME}:`;
  return (
    argv.find(
      (arg) => typeof arg === 'string' && arg.toLowerCase().startsWith(prefix),
    ) ?? null
  );
}

/**
 * An absolute path on macOS or Linux, or a drive path on Windows, named
 * plainly: no `.` or `..` in it, which a drop never gives, and not the
 * top of the disk, which is nothing to add.
 */
function isAbsolutePath(file: string): boolean {
  if (file.length === 0 || file.length > 4096 || file.includes('\0')) {
    return false;
  }
  if (!file.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(file)) return false;
  const names = file.split(/[\\/]/).slice(1);
  if (names.some((name) => name === '.' || name === '..')) return false;
  return names.some((name) => name !== '');
}

/**
 * Words a link may type in the launcher's search field: one line of plain
 * text, short enough to be read at a glance, with nothing unseen that
 * could move the cursor or end the line.
 */
function isPlainQuery(typed: string): boolean {
  if ([...typed].length > MAX_LAUNCHER_QUERY) return false;
  return !/\p{Cc}/u.test(typed);
}

function isWebLink(link: string): boolean {
  if (link.length > MAX_WEB_LINK) return false;
  try {
    const { protocol } = new URL(link);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Links that came before the app could act on them (macOS sends the one
 * the app was opened with before it is ready), kept until it can, then
 * handed over as they come.
 */
export class DeepLinks {
  private waiting: string[] = [];
  private give: ((raw: string) => void) | null = null;

  add(raw: string): void {
    if (this.give) this.give(raw);
    // A few at most: a page can't queue up the app's work.
    else if (this.waiting.length < 8) this.waiting.push(raw);
  }

  /** Whether any are kept, not yet handed over. */
  pending(): boolean {
    return this.waiting.length > 0;
  }

  ready(give: (raw: string) => void): void {
    this.give = give;
    const waiting = this.waiting;
    this.waiting = [];
    for (const raw of waiting) give(raw);
  }
}
