// What Cut by Words' editor shows until the words of its file are read.
import { LoaderCircle } from '../components/icons';
import { goButton, smallButton } from '../toolkit/styles';
import { type FileWords, hearingWords } from '../../shared/cutWordsPage';

/** How the words of the file stand. */
export type Loaded =
  | { kind: 'reading' }
  /** None kept with it: Hear the Words asks for them. */
  | { kind: 'none' }
  | { kind: 'hearing'; since: number; ticket: string }
  /** The core's own words, and whether it was hearing. */
  | { kind: 'failed'; message: string; heard: boolean }
  | { kind: 'ready'; words: FileWords };

/** A quiet button of Cut by Words' editor, with its focus ring. */
export const toolButton = `${smallButton} hover:bg-ink/5 hover:text-ink disabled:text-ink-faint disabled:hover:bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-accent/40`;

/**
 * Where the transcript goes until its words are read: reading, none kept
 * with the file (Hear the Words), being heard (how long it has taken, and
 * Cancel), or why not, in the core's own words, with Try Again.
 */
export function WordsWaiting({
  loaded,
  now,
  onHear,
  onCancel,
  onTryAgain,
}: {
  loaded: Loaded;
  now: number;
  onHear: () => void;
  onCancel: () => void;
  onTryAgain: () => void;
}) {
  const spinner = (
    <LoaderCircle
      size={14}
      aria-hidden
      className="animate-spin motion-reduce:animate-none"
    />
  );
  return (
    <div className="grid h-105 place-items-center rounded-lg bg-group px-6 text-center text-[13px] text-ink-soft">
      {loaded.kind === 'reading' && (
        <span role="status" className="flex items-center gap-2">
          {spinner}
          Reading the words…
        </span>
      )}
      {loaded.kind === 'none' && (
        <div className="flex max-w-80 flex-col items-center gap-3">
          <p>
            No words are kept with this file. Offlane can hear them on this Mac,
            which takes a while for a long recording.
          </p>
          <button type="button" onClick={onHear} className={goButton}>
            Hear the Words
          </button>
        </div>
      )}
      {loaded.kind === 'hearing' && (
        <div className="flex w-full max-w-80 flex-col items-center gap-3">
          <span role="status" className="flex items-center gap-2 text-ink">
            {spinner}
            {hearingWords((now - loaded.since) / 1000)}
          </span>
          <progress
            aria-label="Hearing the words"
            className="h-1 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-well"
          />
          <button type="button" onClick={onCancel} className={toolButton}>
            Cancel
          </button>
        </div>
      )}
      {loaded.kind === 'failed' && (
        <div className="flex max-w-80 flex-col items-center gap-3">
          <p role="alert" className="text-ink">
            {loaded.message}
          </p>
          <button type="button" onClick={onTryAgain} className={toolButton}>
            Try Again
          </button>
        </div>
      )}
    </div>
  );
}
