// What a What's Next? list offers to run at once on a run's outputs: the
// rows the launcher offers for the same files that run as they are, or with
// one of their choices, with the same refusals. Plain logic, no React, so
// the unit tests load it; NextSteps.tsx shows it.
import type { WindowRow } from '../../shared/launcher/window';
import type { SettingValue } from '../../shared/tools';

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
 * first) isn't one.
 */
export function nextRuns(rows: readonly WindowRow[]): NextRun[] {
  return rows.flatMap((row): NextRun[] => {
    if (
      row.section !== 'now' ||
      !row.toolId ||
      row.setting ||
      row.again ||
      row.files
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
