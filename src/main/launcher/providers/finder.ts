// Which files are selected in Finder, asked of Finder itself through
// AppleScript. macOS asks the person first, once, whether Offlane may; so
// it's only done when they turned it on in Settings › Launcher. No Electron
// import, so unit tests can load it. Design plan §1.8.6.
import { execFile } from 'node:child_process';
import path from 'node:path';

import { type FileKind, fileKindOf } from '../../../shared/fileKinds';
import type { ToolInfo } from '../../../shared/launcher/fileTools';
import {
  commonKind,
  FINDER_FILES_ID,
  FINDER_REFUSED_ID,
  type FinderContext,
  type FinderFiles,
  finderToolOf,
  selectionLabel,
} from '../../../shared/launcher/finder';

/** More than this isn't offered: opening them would be slow, and is hardly
 *  meant. */
export const MAX_SELECTED = 500;

/** How long Finder may take. It answers in a fifth of a second. */
const TIMEOUT_MS = 1500;

/** How long the person may take over macOS's question. */
const ASK_TIMEOUT_MS = 5 * 60_000;

// Only with Finder in front (the launcher never takes that from it):
// something is nearly always selected there, perhaps since long ago.
// Each path ends in a NUL, the one character a path can't hold.
const SCRIPT = `tell application "Finder"
  if not frontmost then return ""
  set chosen to selection as alias list
end tell
set out to ""
repeat with one in chosen
  set out to out & POSIX path of one & (character id 0)
end repeat
return out`;

/** Runs a script: its output, and what it said if it failed. */
export type RunScript = (
  script: string,
  timeout: number,
) => Promise<{ stdout: string; failure: string | null }>;

const runOsascript: RunScript = (script, timeout) =>
  new Promise((resolve) =>
    execFile(
      '/usr/bin/osascript',
      ['-e', script],
      { encoding: 'utf8', timeout, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) =>
        resolve({ stdout, failure: error ? stderr || error.message : null }),
    ),
  );

/**
 * The selected files' paths, none unless Finder is in front; 'refused' if macOS won't let Offlane ask
 * Finder; null if Finder didn't answer. A selection with a folder or an app
 * in it (their paths end in "/") gives none: no tool takes those.
 */
export async function finderSelection(
  run: RunScript = runOsascript,
  timeout = TIMEOUT_MS,
): Promise<string[] | 'refused' | null> {
  const { stdout, failure } = await run(SCRIPT, timeout);
  if (failure) return /\(-1743\)/.test(failure) ? 'refused' : null;
  const paths = stdout
    .replace(/\n$/, '')
    .split('\0')
    .filter((found) => found.startsWith('/'));
  if (paths.length > MAX_SELECTED) return [];
  return paths.some((found) => found.endsWith('/')) ? [] : paths;
}

/** Has macOS ask the person now, as they turn the setting on, rather than
 *  when they next open the launcher. */
export const askForFinder = (run: RunScript = runOsascript) =>
  finderSelection(run, ASK_TIMEOUT_MS);

/**
 * Finder's selection, looked up each time the launcher shows and forgotten
 * when it hides. Only here are the paths known: the page is told the file's
 * name, or how many there are, and which tools take them.
 */
export class FinderSelection {
  private paths: string[] = [];
  private refused = false;
  /** Which show a look is for: one that ends after its show is dropped. */
  private show = 0;

  constructor(
    private readonly wanted: () => boolean,
    private readonly toolsFor: (kinds: FileKind[]) => ToolInfo[],
    private readonly found: (context: FinderContext) => void,
    /** A small picture of an image, as a data: URL. */
    private readonly picture: (path: string) => Promise<string | null>,
    private readonly select: typeof finderSelection = finderSelection,
  ) {}

  async look(): Promise<void> {
    this.clear();
    const show = this.show;
    if (!this.wanted()) return;
    const selection = await this.select().catch(() => null);
    if (show !== this.show || selection === null) return;
    if (selection === 'refused') {
      this.refused = true;
      this.found('refused');
      return;
    }
    const kinds = kindsOf(selection);
    const tools = kinds.length > 0 ? this.toolsFor(kinds) : [];
    if (tools.length === 0) return;
    this.paths = selection;
    const kind = commonKind(kinds);
    const files: FinderFiles = {
      label: selectionLabel(
        selection.map((found) => path.basename(found)),
        kinds,
      ),
      kind,
      tools: tools.map(({ id }) => id),
    };
    this.found(files);
    if (kind !== 'image') return;
    const thumbnail = await this.picture(selection[0]).catch(() => null);
    if (thumbnail && show === this.show) this.found({ ...files, thumbnail });
  }

  clear(): void {
    this.show += 1;
    this.paths = [];
    this.refused = false;
  }

  /** The file to preview for the attached files: the first. */
  preview(itemId: string): string | null {
    return itemId === FINDER_FILES_ID ? (this.paths[0] ?? null) : null;
  }

  /** What a row stands for, while it is offered: the files and the tool to
   *  open them in, or a way to let Offlane ask Finder. */
  lookup(
    itemId: string,
  ): { tool: ToolInfo; paths: string[] } | 'refused' | null {
    if (itemId === FINDER_REFUSED_ID) return this.refused ? 'refused' : null;
    const toolId = finderToolOf(itemId);
    if (!toolId || this.paths.length === 0) return null;
    const tool = this.toolsFor(kindsOf(this.paths)).find(
      ({ id }) => id === toolId,
    );
    return tool ? { tool, paths: this.paths } : null;
  }
}

export const kindsOf = (paths: readonly string[]): FileKind[] =>
  paths.map((found) => fileKindOf(path.basename(found)));
