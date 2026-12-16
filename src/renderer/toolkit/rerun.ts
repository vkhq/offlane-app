// Running a stage's files again with other values, from a result's card:
// Convert PDF's Convert to Word on a run refused as slides. Plain logic,
// no React, so the unit tests load it.
import type { SettingValue, ToolJob } from 'offlane-core/shared/tools';

/**
 * Runs again, with `patch` over a stage's values, which it keeps, the files
 * of those of its runs `which` picks, and only those: Convert PDF's Convert
 * to Word, on the runs refused as slides, leaves the PDFs it did convert
 * alone. The runs picked are put right by the new one, so they go from the
 * stage's results. It runs whether or not the stage is kept as a record of
 * an earlier run, as that run is then what it puts right. Given to
 * useResultHelp while the stage has files to run (null otherwise).
 */
export type Rerun = (
  patch: Record<string, SettingValue>,
  which: (job: ToolJob) => boolean,
) => void;

/**
 * Of a stage's `runs` (some not yet heard of), those `which` picks, and of
 * its `files`, those they ran on, by name: a run knows its file only by
 * name. Every file of a name is taken, should two have it.
 */
export function rerunOf<F extends { name: string }>(
  runs: readonly (ToolJob | undefined)[],
  files: readonly F[],
  which: (job: ToolJob) => boolean,
): { runs: ToolJob[]; files: F[] } {
  const picked = runs.filter((job): job is ToolJob => !!job && which(job));
  const names = new Set(picked.map((job) => job.input));
  return { runs: picked, files: files.filter((file) => names.has(file.name)) };
}

/** Those of `patch` that are options `values` has: a tool's values are
 *  never given one it doesn't have. */
export const ownPatch = (
  values: Readonly<Record<string, unknown>>,
  patch: Record<string, SettingValue>,
): Record<string, SettingValue> =>
  Object.fromEntries(
    Object.entries(patch).filter(([key]) => Object.hasOwn(values, key)),
  );

/** `values` with `patch` over them (see ownPatch). */
export const withPatch = <V extends Record<string, SettingValue>>(
  values: V,
  patch: Record<string, SettingValue>,
): V => ({ ...values, ...ownPatch(values, patch) });
