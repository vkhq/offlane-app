// SPDX-License-Identifier: GPL-3.0-or-later
// Showing a job the core told the person about: its notification was
// clicked. The core tells a connected app (`app:show`), or starts the app
// with `--show-job <id>`. Either way the id is only a name: the app looks
// for it among the jobs the core has now, and shows its page only if it is
// one, so neither a stale id nor one made up by whatever started the app
// can open anything else. No Electron import, so unit tests can load it.

/** The argument the core starts the app with, followed by the job's id. */
export const SHOW_JOB_ARG = '--show-job';

/** A job's id as the core makes them, and as it passes one on. */
const JOB_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** A tool's id, as its page's route takes it. */
const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The id after `--show-job` among `argv`, if it is one; else null. */
export function showJobArg(argv: readonly string[]): string | null {
  const at = argv.indexOf(SHOW_JOB_ARG);
  if (at < 0) return null;
  const id = argv[at + 1];
  return typeof id === 'string' && JOB_ID.test(id) ? id : null;
}

/** The id `app:show` names, if it is one; else null. */
export function showJobEvent(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const { job } = data as { job?: unknown };
  return typeof job === 'string' && JOB_ID.test(job) ? job : null;
}

/**
 * The page that shows job `id`: its tool's, for a tool job; History, for a
 * download. Null when the core has no such job now: nothing is shown.
 */
export function jobRoute(
  id: string,
  toolJobs: readonly { id: string; toolId: string }[],
  downloads: readonly { id: string }[],
): string | null {
  const tool = toolJobs.find((job) => job.id === id);
  if (tool) return TOOL_ID.test(tool.toolId) ? `/${tool.toolId}` : null;
  return downloads.some((job) => job.id === id) ? '/history' : null;
}
