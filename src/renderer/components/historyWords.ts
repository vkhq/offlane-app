// The words History says of a session, apart from its page so the unit
// tests load them without it.
import { filesCounted } from 'offlane-core/shared/types';
import type { SessionStatus, SessionSummary } from 'offlane-core/shared/types';
import type { SessionState } from '../sessions';

/**
 * The words for how a session stands: Draft, Downloading 45%, Compressed.
 *
 * One with several runs (a playlist) leads with how it stands as a whole,
 * then how many were saved, then any others that need a word: Paused · 2
 * of 6 downloaded · 1 cancelled; Cancelled · 2 of 6 downloaded; All 6
 * downloaded; 5 of 6 downloaded · 1 failed.
 *
 * The number is of files, not of runs: one file run twice is one file, and
 * says the tool's word alone, as it does when run once. Only where that
 * would read as if every file worked, though a run didn't, is it of runs.
 */
export function statusLabel(
  session: SessionSummary,
  status: SessionState,
  progress: Map<string, number | null>,
) {
  const { meta } = session;
  const playlist = playlistSize(session);
  const runs = Object.values(meta.jobs ?? {});
  // Out of the files run on, or the videos queued (one removed no longer
  // counts), else all of the playlist's.
  const files = filesCounted(meta) || playlist || 0;
  const several = Boolean(playlist) || files > 1;
  // Which file each run was on isn't known here. With as many runs done as
  // there are files, and another not, a file may never have worked (one run
  // twice, the other failed), so the runs are counted: never 2 of 2.
  const unsure =
    several &&
    runs.some((run) => run !== 'done') &&
    runs.filter((run) => run === 'done').length >= files;
  const total = unsure ? runs.length : files;
  // Where files are counted, a count of runs is held to their number: never
  // 3 of 2.
  const count = (state: SessionStatus) =>
    Math.min(runs.filter((run) => run === state).length, total);
  const done = count('done');
  const finished = (meta.done ?? 'done').toLowerCase();

  let word: string;
  switch (status) {
    case 'draft':
      return playlist ? `Draft · ${playlist} videos` : 'Draft';
    case 'running': {
      // The runs under way, on average, once any can tell.
      const known = Object.entries(meta.jobs ?? {})
        .filter(([, state]) => state === 'running')
        .map(([id]) => progress.get(id))
        .filter((value): value is number => typeof value === 'number');
      const doing = meta.doing ?? 'In progress';
      word =
        known.length === 0
          ? doing
          : `${doing} ${Math.floor(
              known.reduce((sum, value) => sum + value, 0) / known.length,
            )}%`;
      break;
    }
    case 'paused':
      word = 'Paused';
      break;
    case 'done':
      if (!several) return meta.done ?? 'Done';
      return total === 1 ? `1 ${finished}` : `All ${total} ${finished}`;
    case 'partial':
      // One file run again, once well and once not: what was made of it is
      // there, so it says so.
      word = several ? '' : (meta.done ?? 'Done');
      break;
    case 'failed':
      // Only when every run failed does a session stand as failed.
      if (total > 1) return `All ${total} failed`;
      word = 'Failed';
      break;
    case 'cancelled':
      word = 'Cancelled';
      break;
  }
  if (!several) return word;

  // The others besides those saved, unless the lead word already says so.
  const lead: Partial<Record<SessionState, SessionStatus>> = {
    paused: 'paused',
    cancelled: 'cancelled',
    failed: 'failed',
  };
  // A file that failed and was then run again well is done, not failed as
  // well, so these are only ever among the files not done.
  let left = total - done;
  const others: string[] = [];
  for (const state of ['paused', 'cancelled', 'failed'] as const) {
    if (state === lead[status]) continue;
    const said = Math.min(count(state), left);
    if (said > 0) others.push(`${said} ${state}`);
    left -= said;
  }
  return [word, `${done} of ${total} ${finished}`, ...others]
    .filter(Boolean)
    .join(' · ');
}

/**
 * How many videos a playlist session has, or undefined for anything else.
 * A session saved before History kept this still says so in its summary:
 * "Playlist · 6 videos · …".
 */
export function playlistSize({ meta, summary }: SessionSummary) {
  if (meta.playlist) return meta.playlist;
  const said = /^Playlist · (\d+) videos?/.exec(summary ?? '');
  return said ? Number(said[1]) : undefined;
}
