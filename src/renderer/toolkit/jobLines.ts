// What a run's card says of it in words: how it is going, under its name,
// and what to know of it, across the card's whole width. Pure, so the unit
// tests load it.
import type { EngineOffer } from 'offlane-core/shared/engines';
import type { ToolJob } from 'offlane-core/shared/tools';
import { noteWithoutFolder, savedLine } from '../../shared/savesTo';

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
 * the line under the name would cut it, says only half of it. Without the
 * core's sentence on where it was saved (see noteWithoutFolder): the card's
 * own line says that, when a file was made (see savedCardLine).
 */
export function cardNote(
  job: Pick<ToolJob, 'status' | 'note' | 'error'>,
): string | undefined {
  if (job.status === 'done') return noteWithoutFolder(job.note);
  if (job.status === 'failed') return job.error?.trim() || undefined;
  return undefined;
}

/**
 * What a tool adds to what its runs' cards say (see StandardTool.noteLines
 * and StandardTool.runningNote): its note in lines of their own, and what
 * to know while a run on `input` is under way.
 */
export type CardWords = {
  lines?: (note: string) => readonly string[];
  running?: (input: string) => string | null;
};

/**
 * What a tool's `noteLines` and `runningNote` (see StandardTool) add to
 * its runs' cards, with `engine` the one its values run on (null without
 * an Engine option, or while it isn't known).
 */
export const cardWords = (
  tool: {
    noteLines?: (note: string) => readonly string[];
    runningNote?: (input: string, engine: EngineOffer | null) => string | null;
  },
  engine: EngineOffer | null,
): CardWords => ({
  ...(tool.noteLines && { lines: tool.noteLines }),
  ...(tool.runningNote && {
    running: (input: string) => tool.runningNote?.(input, engine) ?? null,
  }),
});

/**
 * What a run's card says across its whole width, a paragraph a line: its
 * note (see cardNote), in the lines its tool puts it in once done; or,
 * while it runs, what the core says it is doing while its progress can't
 * move ("Getting text recognition ready…"), in place of what its tool
 * says of a run that takes a while. None when there is nothing to say.
 */
export function cardLines(
  job: Pick<ToolJob, 'status' | 'note' | 'error' | 'input' | 'step'>,
  words: CardWords = {},
): string[] {
  const note = cardNote(job);
  if (note !== undefined) {
    // Blank lines are left out; with none left, the note is said whole,
    // as the core gave it.
    const lines =
      job.status === 'done' && words.lines
        ? words.lines(note).filter((line) => line.trim() !== '')
        : [];
    return lines.length > 0 ? lines : [note];
  }
  if (job.status !== 'running') return [];
  // The core's words, as it sends them, for as long as the step lasts.
  const step = typeof job.step === 'string' ? job.step.trim() : '';
  if (step !== '') return [step];
  const said = words.running?.(job.input);
  return said ? [said] : [];
}

/**
 * Why a run's card says its result was saved away from its original (see
 * savedLine), or null. Only for a run that saved a file: one done with
 * nothing made, as a PDF already as small as it gets, is still told where
 * its result would have gone, but its card is the input's, and nothing was
 * saved there.
 */
export function savedCardLine(
  job: Pick<ToolJob, 'status' | 'outputs' | 'savedTo' | 'savedWhy'>,
): string | null {
  if (job.status !== 'done' || job.outputs.length === 0) return null;
  return savedLine(job);
}
