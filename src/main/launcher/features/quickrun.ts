// Runs a tool on files straight from the launcher, with its own default
// options. The launcher shows how it is going; if it isn't open by the end, a
// notification says so. The job is the same one the tool's page would start.
// No Electron import, so unit tests can load it.
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  type QuickJob,
  type QuickJobAction,
  quickJobActions,
} from '../../../shared/launcher/quickJobs';
import { QUICK_TOOLS } from '../../../shared/launcher/quickTools';
import {
  defaultValues,
  type Options,
  type ToolJob,
} from '../../../shared/tools';
import type { QuickRecord } from './quickHistory';

/** What it needs of the tools' queue. */
export interface QuickQueue {
  run(
    toolId: string,
    request: { files: string[]; links: string[]; values: unknown },
  ): ToolJob[];
  cancel(jobId: string): void;
  optionsOf(toolId: string): Options | undefined;
  outputsOf(jobId: string): string[];
  on(event: 'job-updated', listener: (job: ToolJob) => void): unknown;
  on(event: 'job-removed', listener: (jobId: string) => void): unknown;
}

export interface QuickNote {
  title: string;
  body: string;
  /** What it made, to show in Finder. */
  outputs: string[];
}

export interface QuickDeps {
  queue: QuickQueue;
  /** Whether a tool is ready, as everywhere else in the launcher. */
  ready: (toolId: string) => boolean;
  /** Whether the launcher is open, to show how it ended. */
  visible: () => boolean;
  /** What the launcher shows has changed. */
  changed: () => void;
  notify: (note: QuickNote) => void;
  /** Puts it in History. */
  record?: (run: QuickRecord) => void;
}

/** The jobs started together, shown as one. */
interface Batch {
  id: string;
  toolId: string;
  /** Each as it last stood. */
  jobs: Map<string, ToolJob>;
  waiting: Set<string>;
  outputs: string[];
  /** Every one has ended. */
  ended: boolean;
  /** Its end has been shown in the launcher. */
  seen: boolean;
}

export class QuickRuns {
  /** Those under way, and those whose end is to be seen; newest first. */
  private batches: Batch[] = [];
  /** What is said of jobs while they are being started, by id: some have
   *  begun by the time the queue answers. */
  private starting: Map<string, ToolJob> | null = null;

  constructor(private readonly deps: QuickDeps) {
    deps.queue.on('job-updated', (job) => this.update(job));
    // Taken off the list: told of no more.
    deps.queue.on('job-removed', (id) => {
      const batch = this.batchOf(id);
      if (!batch) return;
      batch.jobs.delete(id);
      this.leave(batch, id);
    });
  }

  /** Whether a tool can be run so: listed, and ready. */
  can(toolId: string): boolean {
    return Object.hasOwn(QUICK_TOOLS, toolId) && this.deps.ready(toolId);
  }

  /** Starts it, a job to a file, and answers with its id here. Throws what
   *  is wrong, if it can't. */
  run(toolId: string, files: readonly string[]): string {
    const { queue, record, changed } = this.deps;
    const options = queue.optionsOf(toolId);
    if (!options || !this.can(toolId)) {
      throw new Error('That tool needs its own page');
    }
    const values = defaultValues(options);
    const begun = new Map<string, ToolJob>();
    this.starting = begun;
    let jobs: ToolJob[];
    try {
      jobs = queue.run(toolId, { files: [...files], links: [], values });
    } finally {
      this.starting = null;
    }
    const batch: Batch = {
      id: randomUUID(),
      toolId,
      jobs: new Map(jobs.map((job) => [job.id, begun.get(job.id) ?? job])),
      waiting: new Set(jobs.map(({ id }) => id)),
      outputs: [],
      ended: false,
      seen: false,
    };
    this.batches = [batch, ...this.batches];
    record?.({ toolId, files, jobs, options, values });
    changed();
    return batch.id;
  }

  /** What the launcher shows now. An end shown is an end seen. */
  list(): QuickJob[] {
    if (this.deps.visible()) {
      for (const batch of this.batches) batch.seen ||= batch.ended;
    }
    return this.batches.map(show);
  }

  /** The launcher has closed: what it showed the end of is done with. */
  closed(): void {
    this.batches = this.batches.filter(({ seen }) => !seen);
  }

  /** Does what was asked to one, by names from the page, which is untrusted.
   *  Answers with the files it is about. */
  act(
    id: unknown,
    action: unknown,
  ): { action: QuickJobAction; files: string[] } {
    const batch = this.batches.find((one) => one.id === id);
    const asked =
      batch && quickJobActions(show(batch)).find((one) => one === action);
    if (!batch || !asked) throw new Error('That can’t be done now');
    if (asked === 'cancel') {
      for (const jobId of batch.waiting) this.deps.queue.cancel(jobId);
    } else if (asked !== 'background') {
      // Opened, shown or put away: no more to say of it.
      this.drop(batch);
    }
    return { action: asked, files: [...batch.outputs] };
  }

  private batchOf(jobId: string): Batch | undefined {
    return this.batches.find(({ waiting }) => waiting.has(jobId));
  }

  private drop(batch: Batch): void {
    this.batches = this.batches.filter((one) => one !== batch);
    this.deps.changed();
  }

  private update(job: ToolJob): void {
    this.starting?.set(job.id, job);
    const batch = this.batchOf(job.id);
    if (!batch) return;
    batch.jobs.set(job.id, job);
    if (job.status === 'queued' || job.status === 'running') {
      this.deps.changed();
      return;
    }
    batch.outputs.push(...this.deps.queue.outputsOf(job.id));
    this.leave(batch, job.id);
  }

  private leave(batch: Batch, jobId: string): void {
    batch.waiting.delete(jobId);
    if (batch.waiting.size > 0) return this.deps.changed();
    // Nothing left but what was cancelled, on purpose.
    if (endedOf(batch).length === 0) return this.drop(batch);
    batch.ended = true;
    if (!this.deps.visible()) {
      const { title, detail, made } = show(batch);
      this.deps.notify({
        title,
        body: [
          detail,
          made === 1 && 'Click to show it in Finder.',
          made > 1 && 'Click to show them in Finder.',
        ]
          .filter(Boolean)
          .join(' '),
        outputs: [...batch.outputs],
      });
    }
    this.deps.changed();
  }
}

const endedOf = ({ jobs }: Batch) =>
  [...jobs.values()].filter(
    ({ status }) => status === 'done' || status === 'failed',
  );

const filesOf = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

function show(batch: Batch): QuickJob {
  const { id, outputs, ended } = batch;
  return {
    id,
    ...(ended ? showEnded(batch) : showRunning(batch)),
    made: ended ? outputs.length : 0,
  };
}

type Shown = Omit<QuickJob, 'id' | 'made'>;

function showRunning({ toolId, jobs, waiting }: Batch): Shown {
  const { doing } = QUICK_TOOLS[toolId];
  const all = [...jobs.values()];
  const [only] = all;
  // One unknown leaves the whole unknown only if it is all there is.
  const known = all.some(
    ({ status, progress }) => status !== 'running' || progress !== null,
  );
  const total = all.reduce(
    (sum, { status, progress }) =>
      sum +
      (status === 'queued' || status === 'running' ? (progress ?? 0) : 100),
    0,
  );
  const started = all.some(({ status }) => status !== 'queued');
  const progress =
    started && known && all.length > 0 ? Math.round(total / all.length) : null;
  return {
    title:
      all.length === 1
        ? `${doing} ${only.input}`
        : `${doing} ${filesOf(all.length)}`,
    detail: !started
      ? 'Waiting for other work to finish'
      : all.length > 1
        ? `${all.length - waiting.size} of ${all.length} done`
        : progress === null
          ? 'Starting…'
          : `${progress}%`,
    state: 'running',
    progress,
  };
}

function showEnded(batch: Batch): Shown {
  const { action, done } = QUICK_TOOLS[batch.toolId];
  const ended = endedOf(batch);
  const failed = ended.filter(({ status }) => status === 'failed');
  const worked = ended.length - failed.length;
  const [first] = failed;
  const why =
    first && `${first.input}: ${first.error ?? 'Something went wrong.'}`;
  if (worked === 0) {
    return {
      title: `${action} failed`,
      detail: failed.length > 1 ? `${filesOf(failed.length)}. ${why}` : why,
      state: 'failed',
      progress: null,
    };
  }
  if (ended.length === 1) {
    const [only] = ended;
    return {
      title: `${done} ${only.input}`,
      detail: [
        // A run can end with nothing to save (already as small as it gets),
        // and its note says why.
        batch.outputs.length > 0 &&
          `Saved as ${batch.outputs.map((file) => path.basename(file)).join(', ')}.`,
        only.note,
      ]
        .filter(Boolean)
        .join(' '),
      state: 'done',
      progress: null,
    };
  }
  return {
    title: `${done} ${filesOf(worked)}`,
    detail: first
      ? `${failed.length} failed. ${why}`
      : batch.outputs.length > 0
        ? 'All saved.'
        : 'Nothing needed saving.',
    state: 'done',
    progress: null,
  };
}
