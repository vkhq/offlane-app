// What a What's Next? list offers for a run's outputs: the tools that take
// them, in the order people most often go on to them, and what can be run
// at once: the rows the launcher offers for the same files that run as they
// are, or with one of their choices, with the same refusals. Plain logic,
// no React, so the unit tests load it; NextSteps.tsx shows it.
import type { FileKind } from 'offlane-core/shared/fileKinds';
import type { WindowRow } from 'offlane-core/shared/launcher/window';
import { documentKindOf } from 'offlane-core/shared/text/detect';
import { isTimed, textKindOf } from 'offlane-core/shared/textResult';
import type { SettingValue } from 'offlane-core/shared/tools';

/** What the list knows of a tool, to offer it and put it in order. */
export interface NextTool {
  id: string;
  name: string;
  group: string;
  accepts?: readonly FileKind[];
  /** It reads documents as text (see ToolManifest.readsText). */
  readsText?: boolean;
  /** The only files it takes, by extension (see ToolManifest.extensions). */
  extensions?: readonly string[];
}

/** One of the outputs the list is for, by its name and kind. */
export interface NextOutput {
  name: string;
  kind: FileKind;
  /** What made it: a tool's run, or a download. */
  source?: 'tool' | 'download';
}

/**
 * What a tool's results most often go on to, first in their list and in
 * this order: a recording is heard; a transcript is translated, summed up,
 * or burnt into its video; a searchable PDF made of a scan is converted,
 * as that is what it is most often made for, and text read from a picture
 * is translated or summed up; translated subtitles are burnt in. A lead is
 * offered only for the outputs it takes: Convert PDF for a PDF alone.
 */
export const LEADS: Readonly<Record<string, readonly string[]>> = {
  'record-audio': ['transcribe'],
  transcribe: ['translate', 'summarize', 'burn-in-subtitles'],
  'extract-text': ['convert-pdf', 'translate', 'summarize'],
  translate: ['burn-in-subtitles'],
};

/**
 * The tool that takes a subtitle file as one of its options rather than as
 * its input, which is a video: picked for a subtitle file, it opens with
 * that file chosen, and with its video when main knows it.
 */
export const SUBTITLES_INTO = {
  toolId: 'burn-in-subtitles',
  option: 'subtitleFile',
  values: { subtitles: 'From File' },
} as const;

/**
 * Whether `tool` takes `output` as its input: by its kind, or as a
 * document, for a tool that reads them. Of documents, a tool that reads
 * them takes only those it can read (not a sheet, slides or a book), and a
 * tool for any other file takes them all, as it did before documents were
 * a kind of their own. A tool that lists its extensions takes only files
 * with one of them, as the launcher offers it.
 */
export function takes(tool: NextTool, output: NextOutput): boolean {
  if (tool.extensions) {
    const extension = /\.([^./]+)$/.exec(output.name)?.[1]?.toLowerCase();
    return extension !== undefined && tool.extensions.includes(extension);
  }
  const readable = documentKindOf(output.name) !== null;
  if (output.kind === 'document') {
    return tool.readsText
      ? readable
      : !!tool.accepts?.some((kind) => kind === 'document' || kind === 'file');
  }
  return (
    !!tool.accepts?.includes(output.kind) ||
    (!!tool.readsText && output.kind === 'file' && readable)
  );
}

/** Whether the outputs are one subtitle file a tool made, which
 *  SUBTITLES_INTO's tool takes with its video. Only a tool's results can
 *  be given again as a file to choose. */
export function oneSubtitleFile(outputs: readonly NextOutput[]): boolean {
  if (outputs.length !== 1 || outputs[0].source === 'download') return false;
  const kind = textKindOf(outputs[0].name);
  return !!kind && isTimed(kind);
}

/**
 * The tools offered for the outputs: those that take them all, and, for one
 * subtitle file, the tool that burns it into a video. In order: tools that
 * can run first (all of them, until that is known), then where the tool
 * that made them leads, then those of its group, then by name.
 */
export function nextTools<T extends NextTool>(
  tools: readonly T[],
  outputs: readonly NextOutput[],
  from: { id: string; group: string } | undefined,
  ready: ReadonlySet<string> | null,
): T[] {
  if (outputs.length === 0) return [];
  const subtitles = oneSubtitleFile(outputs);
  const leads = (from && LEADS[from.id]) ?? [];
  const lead = (tool: T) => {
    const at = leads.indexOf(tool.id);
    return at === -1 ? leads.length : at;
  };
  const rank = (tool: T) => (ready === null || ready.has(tool.id) ? 0 : 1);
  const away = (tool: T) => (tool.group === from?.group ? 0 : 1);
  return tools
    .filter(
      (tool) =>
        outputs.every((output) => takes(tool, output)) ||
        (subtitles && tool.id === SUBTITLES_INTO.toolId),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        lead(a) - lead(b) ||
        away(a) - away(b) ||
        a.name.localeCompare(b.name),
    );
}

/**
 * What SUBTITLES_INTO's tool opens with, in a tab of its own: the video as
 * its file, when there is one, and the subtitle file chosen, with `values`
 * (its form's, from the run's) to start from. Without a video, nothing is
 * marked as given, so the page waits for one to be dropped.
 */
export function subtitleSeed<F>(
  subtitles: F,
  video: F | null,
  values: Record<string, SettingValue>,
): {
  items: F[];
  opened?: true;
  values: Record<string, SettingValue>;
  attachments: Record<string, F>;
} {
  return {
    items: video ? [video] : [],
    ...(video && { opened: true as const }),
    values: { ...values, ...SUBTITLES_INTO.values },
    attachments: { [SUBTITLES_INTO.option]: subtitles },
  };
}

/** One run offered: a tool as it is, or one of its choices. */
export interface NextRun {
  toolId: string;
  choice?: string;
  /** "Compress", "Convert to MP3". */
  title: string;
  /** What it runs with, as main worked it out. */
  values?: Record<string, SettingValue>;
  /** Why it can't run on these: "This video has no sound". */
  blocked?: string;
  /** Found only by typing, as in the launcher. */
  typed?: true;
}

/**
 * The runs offered for the outputs, from the rows the launcher would offer:
 * those in Do Now for all of them, not a setting typed nor a pair of runs
 * done again. A row that would open its tool (it needs the file seen
 * first) isn't one, nor is one of a tool that can't be a step (`canStep`):
 * such a tool opens in a tab of its own, so it can't run from the list.
 */
export function nextRuns(
  rows: readonly WindowRow[],
  canStep: (toolId: string) => boolean = () => true,
): NextRun[] {
  return rows.flatMap((row): NextRun[] => {
    if (
      row.section !== 'now' ||
      !row.toolId ||
      row.setting ||
      row.again ||
      row.files ||
      !canStep(row.toolId)
    ) {
      return [];
    }
    // Shown dimmed, with why, rather than taken away: the list keeps its
    // place whatever is learnt of the files.
    const blocked =
      row.blocked?.fix === 'install-toolkit' ? undefined : row.blocked?.reason;
    if (!blocked && row.does !== 'run') return [];
    return [
      {
        toolId: row.toolId,
        ...(row.choice && { choice: row.choice }),
        title: row.title,
        ...(row.values && { values: row.values }),
        ...(blocked && { blocked }),
        ...(row.typed && { typed: true as const }),
      },
    ];
  });
}

/** A line of the list: a tool, to add as a step to set up, or one of its
 *  runs, to run at once (or add with its values). */
export type MenuRow<T> = { tool: T; run?: NextRun };

/**
 * The list's lines, in the tools' order: each tool, with the run of it as
 * it is beside it, and its choices' runs under it. A choice only found by
 * typing shows once something typed finds it (`found`).
 */
export function menuRows<T extends { id: string }>(
  tools: readonly T[],
  runs: readonly NextRun[],
  found: (run: NextRun) => boolean,
): MenuRow<T>[] {
  return tools.flatMap((tool): MenuRow<T>[] => {
    const own = runs.filter((run) => run.toolId === tool.id);
    const plain = own.find((run) => run.choice === undefined);
    const choices = own.filter(
      (run) => run.choice !== undefined && (!run.typed || found(run)),
    );
    return [
      { tool, ...(plain && { run: plain }) },
      ...choices.map((run) => ({ tool, run })),
    ];
  });
}

/** Whether a line can be run at once: a run offered that isn't refused. */
export const runnable = <T>(row: MenuRow<T> | undefined) =>
  !!row?.run && !row.run.blocked;

/**
 * What a tool that can't be a step is given when it is picked: it opens in
 * a tab of its own with the outputs as its files (only the first, for a
 * tool that works on one at a time), and the values of the run picked, if
 * one was, as the launcher opens a tool. Null when there is nothing to
 * open it with.
 */
export function tabSeed<F>(
  files: readonly F[],
  oneFile: boolean | undefined,
  run?: NextRun,
): { items: F[]; opened: true; values?: Record<string, SettingValue> } | null {
  if (files.length === 0) return null;
  return {
    items: oneFile ? files.slice(0, 1) : [...files],
    opened: true,
    ...(run?.values && { values: run.values }),
  };
}

/**
 * Whether a key on a What's Next? button opens or closes its list as a
 * press would: Space, with no modifier and not repeated. It is taken as
 * it goes down, as Return is, rather than left to the press a button
 * makes as Space comes up, which didn't open the list on the canvas.
 */
export const spaceOpens = (event: {
  key: string;
  repeat: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}) =>
  event.key === ' ' &&
  !event.repeat &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey;

/** What a key does in a What's Next? list's search field (see menuKey). */
export type MenuKey =
  | { move: number }
  | { pick: number; now: boolean }
  | { close: true }
  | null;

/**
 * What a key pressed in a What's Next? list's search field does, as the
 * Format list's keys do: ↓ and ↑ move the lit row, round from the last to
 * the first; ↵ adds the lit row's tool, and ⌘↵ runs it at once where it
 * can be run; Esc and Tab close the list, the keys going back to its
 * button. A key held down picks nothing again, and a key typed while a
 * word is being composed is the input method's. Null for a key that is
 * the field's own, as typed letters are.
 */
export function menuKey(
  event: {
    key: string;
    repeat: boolean;
    metaKey: boolean;
    isComposing?: boolean;
  },
  lit: number,
  rows: readonly MenuRow<unknown>[],
): MenuKey {
  if (event.isComposing) return null;
  if (event.key === 'Escape' || event.key === 'Tab') return { close: true };
  if (rows.length === 0) return null;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1;
    return { move: (lit + step + rows.length) % rows.length };
  }
  if (event.key !== 'Enter' || event.repeat || !rows[lit]) return null;
  // ⌘↵ on a row that can't be run does nothing, rather than add it.
  if (event.metaKey && !runnable(rows[lit])) return null;
  return { pick: lit, now: event.metaKey };
}
