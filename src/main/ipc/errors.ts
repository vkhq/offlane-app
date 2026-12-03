// Turns whatever the app's own screen work threw (a dialog, the Finder, the
// clipboard, the player) into an error its page may see, as the core does
// for its methods: a message is read from the error alone, never its stack,
// and any path in it under the person's home or temporary folder is cut
// down to the file's name, so a failure can't tell a page where things are
// kept or who the person is. The core keeps its own copy of these rules for
// its methods; the app's screen work is answered here.
import os from 'node:os';

import {
  type CoreError,
  type CoreErrorData,
  errorCodes,
  errorData,
} from 'offlane-core/shared/core/errors';
import type { JobError } from 'offlane-core/shared/types';
import { isToolkitId, type ToolkitId } from 'offlane-core/shared/toolkits';

/** The longest message a caller gets; longer ones are cut. */
const maxMessage = 500;

const fallback = 'Something went wrong.';

/** Quotes a path may sit between, each with the one that closes it. */
const quotes: Record<string, string> = {
  "'": "'",
  '"': '"',
  '“': '”',
  '‘': '’',
  '`': '`',
};

/** Where an unquoted path ends. */
const pathEnd = /[\s'"“”‘’`,;)\]>]/;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The folders whose paths are hidden: the home and temporary folders as
 *  given, as macOS also names them under /private, any user's home and any
 *  other disk. */
function rootPattern(roots: readonly string[]): RegExp {
  const named = roots
    .map((root) => root.replace(/\/+$/, ''))
    .filter((root) => root.length > 1)
    .flatMap((root) =>
      root.startsWith('/private/')
        ? [root, root.slice('/private'.length)]
        : [root, `/private${root}`],
    )
    .sort((a, b) => b.length - a.length)
    .map(escape);
  const any = ['/Users', '/home', '/Volumes'].map(
    (folder) => `${folder}/[^/\\s'"“”‘’\`]+`,
  );
  return new RegExp(
    `(?:${[...named, ...any].join('|')})(?=$|[/\\s'"”’\`])`,
    'g',
  );
}

/** What a hidden path is shown as: its last part, or nothing that names a
 *  folder when it is a home or temporary folder itself. */
function shownAs(full: string, root: string): string {
  const rest = full.slice(root.length).replace(/\/+$/, '');
  if (rest === '') return '…';
  const name = rest.slice(rest.lastIndexOf('/') + 1);
  return name === '' ? '…' : name;
}

/** `text` with every path under `roots` cut to its file's name. */
export function hidePaths(text: string, roots: readonly string[]): string {
  const pattern = rootPattern(roots);
  let out = '';
  let from = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const start = match.index;
    if (start < from) continue;
    const before = text[start - 1];
    const close = before === undefined ? undefined : quotes[before];
    let end = start + match[0].length;
    if (close) {
      // A quoted path may hold spaces: it runs to its closing quote.
      const shut = text.indexOf(close, end);
      const line = text.indexOf('\n', end);
      end = shut === -1 ? (line === -1 ? text.length : line) : shut;
      if (line !== -1 && line < end) end = line;
    } else {
      while (end < text.length && !pathEnd.test(text[end])) end += 1;
      // A sentence's full stop or colon after a path is not part of it.
      while (end > start + match[0].length && /[.:]/.test(text[end - 1])) {
        end -= 1;
      }
    }
    out += text.slice(from, start) + shownAs(text.slice(start, end), match[0]);
    from = end;
    pattern.lastIndex = end;
  }
  return out + text.slice(from);
}

/** The folders hidden by default: the person's home and temporary folder. */
export const defaultHidden = (): string[] => [os.homedir(), os.tmpdir()];

/**
 * A message fit for a caller: the error's own words without stack lines or
 * paths, cut to a few hundred characters. Something thrown that isn't an
 * error or a string gets a plain sentence.
 */
export function safeMessage(
  error: unknown,
  hidden: readonly string[] = defaultHidden(),
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  // Only the start of a huge message is read, as only a little is shown.
  const lines = String(raw ?? '')
    .slice(0, maxMessage * 16)
    .split('\n')
    .filter((line) => !/^\s*at\s/.test(line));
  const text = hidePaths(lines.join('\n'), hidden).trim();
  if (text === '') return fallback;
  return text.length > maxMessage ? `${text.slice(0, maxMessage - 1)}…` : text;
}

/**
 * The toolkit a core error says is missing. The core's own error class
 * can't be named from here (its code is loaded at run time, not bundled),
 * so it is known by what it carries: its name and a toolkit the core has.
 */
function missingToolkit(error: unknown): ToolkitId | null {
  if (!(error instanceof Error) || error.name !== 'ToolkitMissingError') {
    return null;
  }
  const { toolkit } = error as Error & { toolkit?: unknown };
  return isToolkitId(toolkit) ? toolkit : null;
}

/** A failed lookup's own error, carried by the core's probe errors, known by
 *  its shape for the same reason. */
function probeError(error: unknown): JobError | null {
  if (!(error instanceof Error) || !('jobError' in error)) return null;
  const { jobError } = error as Error & { jobError?: unknown };
  return jobError !== null &&
    typeof jobError === 'object' &&
    typeof (jobError as { message?: unknown }).message === 'string'
    ? (jobError as JobError)
    : null;
}

/**
 * Screen work failed. A failed lookup and a missing toolkit carry
 * what the page needs to offer the right button, as do errors that carry a
 * category, an action or a toolkit of their own.
 */
export function failed(
  error: unknown,
  hidden: readonly string[] = defaultHidden(),
): CoreError {
  const probed = probeError(error);
  const toolkit = missingToolkit(error);
  let data: CoreErrorData | undefined = errorData(probed ?? error);
  if (toolkit) {
    data = {
      category: 'toolkit_missing',
      action: 'install_toolkit',
      toolkit,
    };
  }
  const message = safeMessage(probed ? probed.message : error, hidden);
  return { code: errorCodes.failed, message, ...(data ? { data } : {}) };
}
