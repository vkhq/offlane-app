// What Settings › Background says, worked out from what the core told it.
// Pure, so it is tested without a page.
import {
  type ByCount,
  jobsWords,
  type StoppedJob,
} from '../../../shared/background';

/** "You", "You and Claude", "You, Claude and Cursor". */
function whoWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Jobs under way and who started them: "3 jobs: 2 by you, 1 by Claude",
 *  or "None". */
export function jobsLine(jobs: readonly ByCount[]): string {
  const total = jobs.reduce((sum, { count }) => sum + count, 0);
  if (total === 0) return 'None';
  const parts = jobs.map(
    ({ by, count }) => `${count} by ${by === 'You' ? 'you' : by}`,
  );
  return `${jobsWords(total)}: ${parts.join(', ')}`;
}

/** AI apps connected now: "Claude and Cursor", or "None". */
export function appsLine(apps: readonly ByCount[]): string {
  return apps.length === 0 ? 'None' : whoWords(apps.map(({ by }) => by));
}

/** Downloads of links under way: "1 download", or "None". */
export const downloadsLine = (n: number): string =>
  n === 0 ? 'None' : n === 1 ? '1 download' : `${n} downloads`;

/** When it started: "Since 10:42", "Since yesterday, 18:05", "Since 3 Dec". */
export function sinceWords(
  since: number,
  now = Date.now(),
  locale?: string,
): string {
  const at = new Date(since);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const time = at.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (same(at, today)) return `Since ${time}`;
  if (same(at, yesterday)) return `Since yesterday, ${time}`;
  return `Since ${at.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  })}`;
}

/** A job a Stop or Restart would stop: "Compress Video: talk.mov, by
 *  Claude". The person's own say no more than the tool and file. */
export function stoppedJobWords(
  job: StoppedJob,
  toolName: (id: string) => string | undefined,
): string {
  const tool = toolName(job.tool) ?? 'A tool';
  const what = job.input ? `${tool}: ${job.input}` : tool;
  return job.by && job.by !== 'You' ? `${what}, by ${job.by}` : what;
}
