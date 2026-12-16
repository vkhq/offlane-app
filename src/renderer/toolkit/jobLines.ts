// What a run's card says of it in words: how it is going, under its name,
// and what to know of it, across the card's whole width. Pure, so the unit
// tests load it.
import type { ToolJob } from 'offlane-core/shared/tools';

/** What a run's card says under its name while it isn't done: how it is
 *  going, or how it ended. A failed run's reason is its note (see
 *  cardNote), so this line says only that it failed. */
export function statusLine(job: Pick<ToolJob, 'status' | 'progress'>) {
  switch (job.status) {
    case 'queued':
      return 'Waiting';
    case 'running':
      return job.progress === null
        ? 'Starting…'
        : `${Math.floor(job.progress)}%`;
    case 'done':
      return 'Done';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Failed';
  }
}

/**
 * What a run's card says across its whole width, in full: the core's note
 * once it is done, or why it failed. A reason cut short to one line, as
 * the line under the name would cut it, says only half of it.
 */
export function cardNote(
  job: Pick<ToolJob, 'status' | 'note' | 'error'>,
): string | undefined {
  if (job.status === 'done') return job.note || undefined;
  if (job.status === 'failed') return job.error?.trim() || undefined;
  return undefined;
}
