// A tool page run more than once (Change It): each run's results are kept,
// as a group of their own with the settings they were made with, newest
// first. Plain logic, no React, so the unit tests load it.
import type { ToolJob } from 'offlane-core/shared/tools';
import { runsLock } from './runLock';

/** One press of the page's button: the jobs it started, its settings in
 *  words ("Quality 60% · MP4"), and what it says of files added that it
 *  left out ("scan.pdf was left out: …"). Kept with the tab, newest
 *  first. */
export type Round = { ids: string[]; settings: string; leftOut?: string[] };

/** A group of results as the page shows it. */
export type ResultGroup = {
  ids: string[];
  /** "Run 2", counted from the first. */
  title: string;
  /** Its settings, when they were noted. */
  settings?: string;
  /** What is said under it of files added that it left out. */
  leftOut?: string[];
};

/**
 * The page's results in groups, newest first: one per round, holding the
 * jobs of `jobs` (the page's, newest first) it started. Jobs no round
 * names (runs from before rounds were kept, as in a session saved then)
 * are the first run, as they always came before. Empty groups go.
 */
export function resultGroups(
  jobs: readonly string[],
  rounds: readonly Round[] | undefined,
): ResultGroup[] {
  const present = new Set(jobs);
  const named = new Set<string>();
  const groups: Omit<ResultGroup, 'title'>[] = [];
  for (const round of Array.isArray(rounds) ? rounds : []) {
    const given: unknown[] = Array.isArray(round?.ids) ? round.ids : [];
    const ids = given.filter(
      (id): id is string =>
        typeof id === 'string' && present.has(id) && !named.has(id),
    );
    ids.forEach((id) => named.add(id));
    // Kept with the tab, so read as it may have been saved: only words.
    const givenLeft: unknown[] = Array.isArray(round?.leftOut)
      ? round.leftOut
      : [];
    const leftOut = givenLeft.filter(
      (note): note is string => typeof note === 'string' && note !== '',
    );
    if (ids.length > 0) {
      groups.push({
        ids,
        ...(typeof round.settings === 'string' &&
          round.settings && { settings: round.settings }),
        ...(leftOut.length > 0 && { leftOut }),
      });
    }
  }
  const earlier = jobs.filter((id) => !named.has(id));
  if (earlier.length > 0) groups.push({ ids: earlier });
  return groups.map((group, at) => ({
    ...group,
    title: `Run ${groups.length - at}`,
  }));
}

/**
 * The runs of `ids` (a stage's, with `jobs` the same runs as they stand)
 * kept as a new run starts: every one while any is under way or done, as
 * they are then its record (see runsLock); none once all of them failed or
 * were cancelled. Those were tried and put right, so they go: kept, a run
 * that failed would be counted beside the new one's results ("1 of 2 Files
 * Converted") and still be listed with them. A run again on some files
 * only (see Rerun) keeps every run but those of `redone`, which it puts
 * right: the others weren't tried again, so what they made, or why they
 * failed, still holds.
 */
export function keptAsRunStarts(
  ids: readonly string[],
  jobs: readonly (ToolJob | undefined)[],
  redone?: readonly string[],
): string[] {
  if (redone) return ids.filter((id) => !redone.includes(id));
  return runsLock(jobs) ? [...ids] : [];
}

/**
 * Change It, beside Start Over: shown once a run has ended and what the
 * page holds is a record of it; held while a run is still under way.
 * Hidden while the page is already open to change (`changing`), or never
 * locked (every run failed or was cancelled).
 */
export function changeIt(
  jobs: readonly (ToolJob | undefined)[],
  changing: boolean,
): 'hidden' | 'held' | 'shown' {
  if (changing || !runsLock(jobs)) return 'hidden';
  const ended = jobs.some(
    (job) =>
      job?.status === 'done' ||
      job?.status === 'failed' ||
      job?.status === 'cancelled',
  );
  if (!ended) return 'hidden';
  const active = jobs.some(
    (job) => !job || job.status === 'queued' || job.status === 'running',
  );
  return active ? 'held' : 'shown';
}
