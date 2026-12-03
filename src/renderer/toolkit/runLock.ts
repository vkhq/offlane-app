// Whether a workflow's runs make what they ran on a record. Plain logic, no
// React, so the unit tests load it.
import type { ToolJob } from 'offlane-core/shared/tools';

/**
 * Whether a workflow's runs fix what they ran on: once any is under way or
 * done, its input and options are a record, until Start Over. Runs that all
 * failed or were cancelled leave it open, to put right and try again.
 */
export const runsLock = (jobs: readonly (ToolJob | undefined)[]) =>
  jobs.some(
    (job) =>
      // One not heard of yet has only just started.
      !job ||
      job.status === 'queued' ||
      job.status === 'running' ||
      job.status === 'done',
  );
