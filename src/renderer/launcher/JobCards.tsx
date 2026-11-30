import { type RefObject, useEffect, useRef } from 'react';

import {
  type QuickJob,
  type QuickJobAction,
  quickJobActions,
  quickJobTitles,
} from '../../shared/launcher/quickJobs';
import { Check, CircleAlert, LoaderCircle } from '../components/icons';

type JobCardsProps = {
  jobs: readonly QuickJob[];
  /** The one just started: it takes the keys. */
  focusId: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onAction: (id: string, action: QuickJobAction) => void;
};

export const JOB_CARDS_ID = 'launcher-jobs';

/** Moves the keys to the first job's main button, if there is one. */
export function focusJobs(): boolean {
  const button = document.querySelector<HTMLElement>(`#${JOB_CARDS_ID} button`);
  button?.focus();
  return button !== null;
}

/** The quick conversions under way, and those just ended, under the search
 *  field. ←/→ go between a card's buttons, ↑/↓ between cards and on to the
 *  results; typing goes on in the search field. */
export function JobCards({ jobs, focusId, inputRef, onAction }: JobCardsProps) {
  if (jobs.length === 0) return null;
  return (
    <div
      id={JOB_CARDS_ID}
      role="region"
      aria-label="Jobs"
      className="flex max-h-44 shrink-0 flex-col gap-1.5 overflow-y-auto overscroll-none px-2 pb-1.5"
      onKeyDown={(event) => {
        const { key, metaKey, ctrlKey, altKey } = event;
        const all = [
          ...event.currentTarget.querySelectorAll<HTMLElement>('button'),
        ];
        const cards = [...event.currentTarget.children];
        const here = all.indexOf(document.activeElement as HTMLElement);
        const card = cards.findIndex((one) =>
          one.contains(document.activeElement),
        );
        const toInput = () => inputRef.current?.focus();
        if (key === 'ArrowRight' || key === 'ArrowLeft') {
          event.preventDefault();
          const next = all[here + (key === 'ArrowRight' ? 1 : -1)];
          if (next && cards[card]?.contains(next)) next.focus();
        } else if (key === 'ArrowDown' || key === 'ArrowUp') {
          event.preventDefault();
          const next = cards[card + (key === 'ArrowDown' ? 1 : -1)];
          const button = next?.querySelector<HTMLElement>('button');
          if (button) button.focus();
          else toInput();
        } else if (key === 'Escape') {
          event.preventDefault();
          toInput();
        } else if (
          key !== ' ' &&
          (key.length === 1 || key === 'Backspace') &&
          !metaKey &&
          !ctrlKey &&
          !altKey
        ) {
          // The key lands where the cursor now is.
          toInput();
        }
      }}
    >
      {jobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          takesKeys={job.id === focusId}
          inputRef={inputRef}
          onAction={(action) => onAction(job.id, action)}
        />
      ))}
    </div>
  );
}

function JobCard({
  job,
  takesKeys,
  inputRef,
  onAction,
}: {
  job: QuickJob;
  takesKeys: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onAction: (action: QuickJobAction) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const actions = quickJobActions(job);
  const main = actions[0];
  /** Whether the keys were here, as they are lost with a button that goes. */
  const held = useRef(false);

  useEffect(() => {
    if (takesKeys) ref.current?.querySelector('button')?.focus();
  }, [takesKeys]);
  // Its buttons change as it ends: the keys stay, on the new main one.
  useEffect(() => {
    if (held.current) ref.current?.querySelector('button')?.focus();
  }, [main]);
  useEffect(
    () => () => {
      // Gone: to the search field, if the keys were here.
      if (held.current) inputRef.current?.focus();
    },
    [inputRef],
  );

  const { state, title, detail, progress } = job;
  return (
    <div
      ref={ref}
      onFocus={() => {
        held.current = true;
      }}
      onBlur={(event) => {
        // Not when its button is taken away: there is nowhere it went.
        if (event.relatedTarget) {
          held.current = event.currentTarget.contains(event.relatedTarget);
        }
      }}
      className="relative overflow-hidden rounded-[10px] border border-launcher-line bg-launcher-active px-3 py-2"
    >
      <div className="flex items-center gap-3">
        {state === 'running' ? (
          <LoaderCircle
            size={18}
            className="shrink-0 animate-spin text-launcher-soft motion-reduce:animate-none"
          />
        ) : state === 'done' ? (
          <Check size={18} className="shrink-0 text-emerald-400" />
        ) : (
          <CircleAlert size={18} className="shrink-0 text-red-400" />
        )}
        <div className="min-w-0 flex-1" role="status" title={detail}>
          <p className="truncate text-[13px] font-medium text-white">{title}</p>
          <p
            className={`truncate text-[12px] ${state === 'failed' ? 'text-red-300' : 'text-launcher-soft'}`}
          >
            {detail}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              onClick={(event) => {
                // A double click, or ↵ held down, isn't meant for what its
                // buttons have become.
                if (event.detail <= 1) onAction(action);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.repeat) {
                  event.preventDefault();
                }
              }}
              className={`h-7 rounded-lg border border-launcher-line px-2.5 text-[12px] font-medium text-white outline-none hover:bg-launcher-line focus-visible:border-white/70 focus-visible:bg-launcher-line ${action === main ? 'bg-launcher-bar' : ''}`}
            >
              {quickJobTitles[action]}
            </button>
          ))}
        </div>
      </div>
      {state === 'running' && (
        <div
          role="progressbar"
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress ?? undefined}
          className="mt-2 h-1 overflow-hidden rounded-full bg-launcher-line"
        >
          <svg
            aria-hidden
            viewBox="0 0 100 1"
            preserveAspectRatio="none"
            className={`h-full w-full text-white ${progress === null ? 'animate-pulse' : ''}`}
          >
            <rect width={progress ?? 12} height="1" fill="currentColor" />
          </svg>
        </div>
      )}
    </div>
  );
}
