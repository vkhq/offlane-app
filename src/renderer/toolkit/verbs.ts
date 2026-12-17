// What a tool's runs are doing, in words: kept with the tools' contract in
// src/shared, as main says the same of runs started from the launcher.
import type { FileKind } from 'offlane-core/shared/fileKinds';
import type { MediaRef } from 'offlane-core/shared/types';
import type { FlowTone } from './Flow';

export {
  countedAction,
  madeLabel,
  pastTense,
  progressive,
} from 'offlane-core/shared/verbs';

/**
 * A kind as the words above count it. They have none for documents yet, so
 * a document is counted as a file: "3 Files Saved", never a label with a
 * word missing.
 */
export const wordedKind = (kind: FileKind): Exclude<FileKind, 'document'> =>
  kind === 'document' ? 'file' : kind;

/** How many of the `added` files a tool's button counts, with `leftOut`
 *  of them left out of its run (see StandardTool.useLeftOut): all of them
 *  when that would be none or fewer, as what is known of the files may be
 *  of an earlier list while the new one is read. */
export const countedFiles = (added: number, leftOut: number) =>
  leftOut > 0 && leftOut < added ? added - leftOut : added;

/**
 * The `files` a run is given, but for those whose saved file (`saved`,
 * in the same order) is one of the tokens `leftOut`. All of them when that
 * would leave none, as the button counts them all then (see countedFiles).
 */
export function keptFiles<T>(
  files: readonly T[],
  saved: readonly { token: string }[],
  leftOut: readonly string[],
): T[] {
  const kept = files.filter(
    (_, at) => !(saved[at] && leftOut.includes(saved[at].token)),
  );
  return kept.length > 0 ? kept : [...files];
}

/**
 * The files a run will be given, before it is started: those added, but
 * for the ones left out, matched by their saved files (`refs`, the page's
 * own list of them, in the same order) as the run matches them. While
 * that list is of an earlier set of files, all of them.
 */
export function filesToRun<T>(
  files: readonly T[],
  refs: readonly ({ token: string } | object)[],
  leftOut: readonly string[],
): T[] {
  if (leftOut.length === 0 || refs.length !== files.length) return [...files];
  return keptFiles(
    files,
    refs.map((ref) => ('token' in ref ? ref : { token: '' })),
    leftOut,
  );
}

/**
 * How a tool's useLeftOut names a file it leaves out (see
 * StandardTool.useLeftOut): a dropped or picked file by its saved file's
 * token, as keptFiles matches it; an earlier run's result, a step's input,
 * by the run and its place.
 */
export const refKey = (ref: MediaRef) =>
  ref.source === 'file' ? ref.token : `${ref.source}:${ref.jobId}:${ref.index}`;

/** A step's `inputs` but for those `leftOut` names (see refKey); all of
 *  them when that would leave none, as its button counts them all then
 *  (see countedFiles). */
export function keptInputs<T extends MediaRef>(
  inputs: readonly T[],
  leftOut: readonly string[],
): T[] {
  const kept = inputs.filter((input) => !leftOut.includes(refKey(input)));
  return kept.length > 0 ? kept : [...inputs];
}

/** The `files` a run was not given: those of them not `kept` (see
 *  keptFiles), in the order they were added. */
export const leftOutOf = <T>(files: readonly T[], kept: readonly T[]): T[] =>
  files.filter((file) => !kept.includes(file));

/**
 * What a workflow step's runs came to, as the link down to them says it:
 * spinning while any is under way, then how many are done.
 */
export function runStatus(
  states: { active: boolean; done: boolean; progress: number | null }[],
  verb = 'Working',
): { label: string; tone: FlowTone } {
  const active = states.filter((state) => state.active);
  const done = states.filter((state) => state.done).length;
  if (active.length > 0) {
    const progress = active.length === 1 ? active[0].progress : null;
    return {
      label:
        states.length > 1
          ? `${verb} · ${done} of ${states.length} Done`
          : progress === null
            ? `${verb}…`
            : `${verb} · ${Math.floor(progress)}%`,
      tone: 'busy',
    };
  }
  if (done === 0) return { label: 'Didn’t Finish', tone: 'failed' };
  return {
    label: done === states.length ? 'Done' : `${done} of ${states.length} Done`,
    tone: 'done',
  };
}

/**
 * What a results link says once its runs are done and `warned` of the
 * `total` carry a warning from their page (see ResultHelp), in place of
 * what they made ("File Converted"), which would say all went well. When
 * only `done` of them finished, the rest having failed, it says so first,
 * so a failed run is never counted among those that went well.
 */
export function warnedLabel(
  warned: number,
  total: number,
  done = total,
): string {
  if (done < total) {
    const warnings = warned === 1 ? 'a Warning' : 'Warnings';
    return `${done} of ${total} Done · ${warned} with ${warnings}`;
  }
  if (warned >= total) {
    return total === 1 ? 'Done, with a Warning' : 'Done, with Warnings';
  }
  return `Done · ${warned} of ${total} with a Warning`;
}

/** The results link's tone once its runs are done and `warned` of them
 *  carry a warning (see warnedLabel), or `missed` of them didn't finish
 *  ("1 of 2 Files Converted"): the warning amber, never the green that
 *  says all went well. Otherwise `tone`, as it was. */
export const warnedTone = (
  tone: FlowTone,
  warned: number,
  missed = 0,
): FlowTone =>
  tone === 'done' && (warned > 0 || missed > 0) ? 'warning' : tone;
