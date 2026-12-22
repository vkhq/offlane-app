import {
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type QuickJob,
  type QuickJobAction,
  quickJobActions,
  quickJobTitles,
} from 'offlane-core/shared/launcher/quickJobs';
import {
  cardName,
  cardTellers,
  detailLines,
  noteWarns,
  shortNames,
} from '../../shared/launcher/cardDetail';
import type { RunCard } from '../../shared/launcher/undoneRun';
import { UNDO_HINT } from '../../shared/launcher/undoHint';
import {
  ANNOUNCED_MS,
  drawnSince,
  foldedCards,
  runStarted,
  showMoreLabel,
  shownAnnouncement,
  type StackEdges,
  stackEdges,
  stackStep,
  stackToTop,
} from '../../shared/launcher/resultStack';
import { Check, CircleAlert, LoaderCircle, Undo2 } from '../components/icons';
import { isKey } from './keys';

type JobCardsProps = {
  jobs: readonly RunCard[];
  inputRef: RefObject<HTMLInputElement | null>;
  onAction: (id: string, action: QuickJobAction) => void;
  /** ⌘Z: undoes the run that just ended. */
  onUndo: () => void;
  /** The run whose card says "⌘Z to Undo", as ⌘Z would undo it now;
   *  none if left out. */
  undoHint?: string | null;
};

export const JOB_CARDS_ID = 'launcher-jobs';

/** A card's buttons that do something to it, not its title. */
const BUTTONS = 'button:not([data-title])';

/** What ↵ does on the line that opens the folded cards, as the footer
 *  names it. */
export const SHOW_ALL = 'Show All';

/** Whether a card that had the keys (`held`) has lost them to nothing, as
 *  its button with them was taken away: no element has them now. */
export const keysLost = (
  held: boolean,
  now: Element | null,
  body: Element | null,
): boolean => held && (!now || now === body);

/** Moves the keys into the jobs, if there are any, with the ring: the
 *  person moved them there. To the top card's main button (`top`), as ⇥
 *  goes on into them, or to the stack's last row (`foot`), the line that
 *  opens the folded cards or else the last card, as ↑ from the list's
 *  first row goes up into them in order. */
export function focusJobs(from: 'top' | 'foot' = 'top'): boolean {
  const rows = document.querySelector(`#${JOB_CARDS_ID}`)?.children;
  const row = rows?.[from === 'top' ? 0 : rows.length - 1];
  const button = row?.querySelector<HTMLElement>(BUTTONS) ?? null;
  button?.focus({ focusVisible: true });
  return button !== null;
}

/** What ↵ does with the card's button that has the keys, by its title, for
 *  the footer to name it; null while no card's button has them. */
export function focusedCardButton(): string | null {
  const now = document.activeElement;
  if (!(now instanceof HTMLElement) || !now.closest(`#${JOB_CARDS_ID}`)) {
    return null;
  }
  return now.dataset.says ?? null;
}

/** The run whose card has the keys, if one has. */
export function focusedJob(): string | null {
  const card = document.activeElement?.closest<HTMLElement>(
    `#${JOB_CARDS_ID} [data-job]`,
  );
  return card?.dataset.job ?? null;
}

/** The quick conversions under way, and those just ended, under the search
 *  field. ←/→ go between a card's buttons, ↑/↓ between cards and on to the
 *  results; typing goes on in the search field. */
export function JobCards({
  jobs,
  inputRef,
  onAction,
  onUndo,
  undoHint = null,
}: JobCardsProps) {
  // Cards never drawn since the panel showed, older ended ones, are folded
  // behind a line until it is pressed, so the list keeps most of the panel.
  // A card once drawn stays drawn, while it is one of the latest to end,
  // until the panel hides and forgets them.
  const [drawn, setDrawn] = useState<ReadonlySet<string>>(() => new Set());
  // Whether the line was pressed, which draws every card until the panel
  // hides or another run starts.
  const [open, setOpen] = useState(false);
  // Each card's state as last seen, to tell a run that starts.
  const [states] = useState(() => new Map<string, string>());
  // A run that starts folds the cards again, before they are seen: its
  // card comes with the line, as it would have before the line was
  // pressed, rather than past every older card.
  useLayoutEffect(() => {
    if (runStarted(states, jobs)) setOpen(false);
  }, [jobs, states]);
  const { shown: cards, more } = useMemo(
    () => foldedCards(jobs, drawn, open),
    [jobs, drawn, open],
  );
  // What tells apart the cards drawn that share a title.
  const tellers = useMemo(() => cardTellers(cards), [cards]);
  // Said once as each starts and ends, never each step of its progress,
  // and only of the cards drawn, by the names they are drawn with.
  const [told] = useState(() => new Map<string, QuickJob['state']>());
  const [said, setSaid] = useState('');
  useEffect(() => {
    const now = shownAnnouncement(
      told,
      jobs,
      new Set(cards.map(({ id }) => id)),
      (job) => cardName(job.title, tellers.get(job.id)),
    );
    if (now) setSaid(now);
  }, [jobs, cards, tellers, told]);
  // Once said, it is let go of, so the region never holds the news of a
  // run long over: nothing is announced as it empties. News that comes
  // meanwhile is given its own time.
  useEffect(() => {
    if (said === '') return;
    const timer = setTimeout(() => setSaid(''), ANNOUNCED_MS);
    return () => clearTimeout(timer);
  }, [said]);
  const live = (
    <p aria-live="polite" className="sr-only">
      {said}
    </p>
  );
  // Which of the stack's edges have more cards past them, and so fade.
  const stack = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<StackEdges>({
    above: false,
    below: false,
  });
  const measure = () => {
    const region = stack.current;
    if (!region) return;
    const now = stackEdges(
      region.scrollTop,
      region.scrollHeight,
      region.clientHeight,
    );
    setEdges((was) =>
      was.above === now.above && was.below === now.below ? was : now,
    );
  };
  // The first card the line opened, whose main button takes the keys from
  // the line as it goes, rather than leaving them on nothing; with its ring
  // where the line was pressed from the keyboard.
  const opened = useRef<{ id: string; ring: boolean } | null>(null);
  // The cards shown before, to tell a new one.
  const shown = useRef<ReadonlySet<string>>(new Set());
  // As cards come, go and change, before the stack is seen. A new card
  // brings the stack back to its top, where the newest is, unless the
  // keys are in it: the button with them stays in sight.
  useLayoutEffect(() => {
    const region = stack.current;
    const ids = cards.map(({ id }) => id);
    // Cards the line just opened are older ones, not new: the stack stays
    // where it is, and the keys go to the first of them.
    const first = opened.current;
    opened.current = null;
    const keysIn = !!region?.contains(document.activeElement) || !!first;
    if (region && stackToTop(shown.current, ids, keysIn)) region.scrollTop = 0;
    shown.current = new Set(ids);
    setDrawn((was) => drawnSince(was, ids, jobs.length));
    // The panel hid and forgot its cards: the next show folds afresh.
    if (jobs.length === 0) setOpen(false);
    if (first && region) {
      [...region.querySelectorAll<HTMLElement>('[data-job]')]
        .find((card) => card.dataset.job === first.id)
        ?.querySelector<HTMLElement>(BUTTONS)
        ?.focus({ focusVisible: first.ring });
    }
    measure();
  }, [cards, jobs.length]);
  // As the keys leave the stack, it goes back to its top: it isn't left
  // scrolled to wherever ↓ took them.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const region = stack.current;
      if (region && !region.contains(event.target as Node)) {
        region.scrollTop = 0;
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  if (jobs.length === 0) return live;
  return (
    <>
      {live}
      {/* The stack never grows past its own height, whatever the cards in
      it: it scrolls inside itself, and pushes the list down by that much
      at most. The space under it is outside what scrolls, so a card cut
      off at the stack's foot never runs up to the list's first heading.
      The space at its right is inside what scrolls, as wide as the scroll
      bar at its widest, so the bar is drawn there, beside the cards rather
      than over their edge. */}
      <div className="shrink-0 pb-1.5 pl-2">
        {/* A card cut off at an edge of the stack, with more past it, fades
        out there rather than ending mid-line at a hard edge. */}
        <div
          ref={stack}
          id={JOB_CARDS_ID}
          role="region"
          aria-label="Jobs"
          data-above={edges.above || undefined}
          data-below={edges.below || undefined}
          onScroll={measure}
          className="flex max-h-launcher-jobs flex-col gap-1.5 overflow-y-auto overscroll-none pr-launcher-scroll-gutter launcher-stack-fade"
          onKeyDown={(event) => {
            const { key, metaKey, ctrlKey, altKey } = event;
            const all = [
              ...event.currentTarget.querySelectorAll<HTMLElement>('button'),
            ];
            const toInput = () => inputRef.current?.focus();
            // ⌘Z: undoes the run that just ended, as in the search field.
            if (isKey(event, 'undo')) {
              event.preventDefault();
              if (!event.repeat) onUndo();
              return;
            }
            // ⌘.: cancels the run whose card has the keys, if it is under way.
            if (isKey(event, 'cancel')) {
              event.preventDefault();
              const card = (
                document.activeElement as HTMLElement | null
              )?.closest<HTMLElement>('[data-job]');
              const job = jobs.find(({ id }) => id === card?.dataset.job);
              if (job?.state === 'running' && !event.repeat) {
                onAction(job.id, 'cancel');
              }
              return;
            }
            const cards = [...event.currentTarget.children];
            const here = all.indexOf(document.activeElement as HTMLElement);
            const card = cards.findIndex((one) =>
              one.contains(document.activeElement),
            );
            if (key === 'ArrowRight' || key === 'ArrowLeft') {
              event.preventDefault();
              const next = all[here + (key === 'ArrowRight' ? 1 : -1)];
              if (next && cards[card]?.contains(next)) next.focus();
            } else if (key === 'ArrowDown' || key === 'ArrowUp') {
              event.preventDefault();
              // In order both ways: the cards, the line under them, then
              // the list; and back up the same way.
              const to = stackStep(
                card,
                cards.length,
                key === 'ArrowDown' ? 1 : -1,
              );
              if (to === 'stay') return;
              const button =
                to === 'list'
                  ? null
                  : cards[to]?.querySelector<HTMLElement>(BUTTONS);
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
          {cards.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              inputRef={inputRef}
              onAction={(action) => onAction(job.id, action)}
              undoable={job.id === undoHint}
              teller={tellers.get(job.id)}
            />
          ))}
          {more > 0 && (
            // A row of its own in the stack, so ↑/↓ reach it as a card.
            <div className="shrink-0">
              <button
                type="button"
                data-says={SHOW_ALL}
                aria-label={showMoreLabel(more)}
                aria-expanded={false}
                onClick={(event) => {
                  // A double click isn't meant for the card opened under it.
                  if (event.detail > 1) return;
                  const first = jobs.find((job) => !cards.includes(job));
                  // From the keyboard (no click count), with its ring.
                  opened.current = first
                    ? { id: first.id, ring: event.detail === 0 }
                    : null;
                  setOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.repeat) {
                    event.preventDefault();
                  }
                }}
                className="h-launcher-card-button rounded-launcher-card-button-css squircle px-3 text-launcher-small font-medium text-launcher-soft outline-none hover:text-launcher-ink focus-visible:bg-launcher-press focus-visible:text-launcher-ink"
              >
                {more} more
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function JobCard({
  job,
  inputRef,
  onAction,
  undoable,
  teller,
}: {
  job: RunCard;
  inputRef: RefObject<HTMLInputElement | null>;
  onAction: (action: QuickJobAction) => void;
  /** ⌘Z would undo this run now, so the card says so. */
  undoable: boolean;
  /** What tells it from another card of the same title, if one is drawn. */
  teller?: string;
}) {
  const actions = quickJobActions(job);
  const main = actions[0];
  /** Whether the keys were here, as they are lost with a button that goes. */
  const held = useRef(false);

  // A card, a run's or one tried again, never takes the keys by itself:
  // they come only as the person moves into the cards. Its button with them
  // taken away, as Try Again goes once pressed or its run starts over or
  // ends, the keys go to the search field: not to nothing, where ↵ and
  // typing would do nothing, nor on to its new main button, where one ↵
  // after a run would press Copy.
  const buttons = actions.join(' ');
  useEffect(() => {
    if (keysLost(held.current, document.activeElement, document.body)) {
      held.current = false;
      inputRef.current?.focus();
    }
  }, [buttons, inputRef]);
  useEffect(
    () => () => {
      // Gone: to the search field, if the keys were here.
      if (held.current) inputRef.current?.focus();
    },
    [inputRef],
  );

  const { state, detail, progress } = job;
  const title = cardName(job.title, teller);
  // What describes the card's buttons while ⌘Z would undo its run, so a
  // person on any of them hears that ⌘Z undoes it.
  const hintId = useId();
  const describedBy = undoable ? hintId : undefined;
  return (
    <div
      data-job={job.id}
      onFocus={() => {
        held.current = true;
      }}
      onBlur={(event) => {
        // Not when its button is taken away: there is nowhere it went.
        if (event.relatedTarget) {
          held.current = event.currentTarget.contains(event.relatedTarget);
        }
      }}
      // Its own height, whatever the stack: a card that may shrink (as its
      // overflow is hidden) is squeezed below its lines once the stack runs
      // past its height, clipped top and bottom, rather than scrolled to.
      // A failed run's card has a fill its red text can be read on.
      className={`relative shrink-0 overflow-hidden rounded-launcher-card-css squircle border border-launcher-line px-3 py-2 ${state === 'failed' ? 'bg-launcher-card-failed' : 'bg-launcher-card'}`}
      // Named by its title, so VoiceOver says whose buttons they are as the
      // keys come into it.
      role="group"
      aria-label={title}
    >
      <div className="flex items-center gap-3">
        {state === 'running' ? (
          <LoaderCircle
            size={18}
            className="shrink-0 animate-spin text-launcher-soft motion-reduce:animate-none"
          />
        ) : job.undone ? (
          // Undone, not finished: a plain undo arrow, not the green tick
          // of a run that ended well.
          <Undo2 size={18} className="shrink-0 text-launcher-soft" />
        ) : state === 'done' && noteWarns(detail) ? (
          // Ended well, but its note says something was left out or
          // skipped: not the plain tick, nor the red of a failure.
          <CircleAlert size={18} className="shrink-0 text-launcher-warning" />
        ) : state === 'done' ? (
          <Check size={18} className="shrink-0 text-launcher-done" />
        ) : (
          <CircleAlert size={18} className="shrink-0 text-launcher-error" />
        )}
        <div className="min-w-0 flex-1" title={detail}>
          {/* The title's row: what ⌘Z would undo says so at its right, where
          the title gives way to it, cut short. So it never narrows the
          lines under it, whose saved name is never cut, and the card keeps
          its height as it comes and goes. */}
          <div className="flex min-w-0 items-baseline gap-2">
            {job.opens ? (
              // ↵ on it opens the run's tab in the main window.
              <button
                type="button"
                data-title
                data-says={quickJobTitles.session}
                // It opens the run's own tab in the main window, so it is
                // named as the core names that button.
                aria-label={`${title}: ${quickJobTitles.session}`}
                aria-describedby={describedBy}
                onClick={(event) => {
                  if (event.detail <= 1) onAction('session');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.repeat) {
                    event.preventDefault();
                  }
                }}
                className="block min-w-0 truncate rounded-launcher-code-css squircle text-left text-launcher-body font-medium text-launcher-ink outline-none focus-visible:underline"
              >
                {title}
              </button>
            ) : (
              <p className="min-w-0 truncate text-launcher-body font-medium text-launcher-ink">
                {title}
              </p>
            )}
            {undoable && (
              <span
                id={hintId}
                data-undo-hint
                className="ml-auto shrink-0 whitespace-nowrap text-launcher-small text-launcher-soft"
              >
                {UNDO_HINT}
              </span>
            )}
          </div>
          {/* Each line the core broke it into on its own: where and why it
          was saved, then what, with the tool's own note (what a conversion
          couldn't keep). Each wraps onto as many lines as it needs and is
          never cut, as its end is often the point; a long name with no
          spaces breaks rather than running off the card. What Undo did is
          one line, never broken at a stop in the name it says. */}
          {(job.undone ? [detail] : detailLines(detail)).map((line, index) => {
            // A long saved name is cut in the middle, so its size stays in
            // view; VoiceOver reads it whole.
            const shown = shortNames(line);
            return (
              <p
                key={index}
                className={`break-words text-launcher-small ${state === 'failed' ? 'text-launcher-error-soft' : 'text-launcher-soft'}`}
              >
                {shown === line ? (
                  line
                ) : (
                  <>
                    <span aria-hidden>{shown}</span>
                    <span className="sr-only">{line}</span>
                  </>
                )}
              </p>
            );
          })}
        </div>
        <div className="flex shrink-0 gap-1.5">
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              data-says={quickJobTitles[action]}
              // Dismiss is named with the card it takes away, as the cards'
              // Dismiss buttons are alike else; ↵ on it still says Dismiss.
              aria-label={
                action === 'dismiss'
                  ? `${quickJobTitles.dismiss} ${title}`
                  : undefined
              }
              aria-describedby={describedBy}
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
              className={`h-launcher-card-button rounded-launcher-card-button-css squircle border border-launcher-line px-2.5 text-launcher-small font-medium text-launcher-ink outline-none hover:bg-launcher-press focus-visible:border-launcher-focus-strong focus-visible:bg-launcher-press ${action === main ? 'bg-launcher-bar' : ''}`}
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
          className="mt-2 h-1 overflow-hidden rounded-launcher-pill-css squircle bg-launcher-line"
        >
          <svg
            aria-hidden
            viewBox="0 0 100 1"
            preserveAspectRatio="none"
            className={`h-full w-full text-launcher-ink ${progress === null ? 'animate-pulse motion-reduce:animate-none' : ''}`}
          >
            <rect width={progress ?? 12} height="1" fill="currentColor" />
          </svg>
        </div>
      )}
    </div>
  );
}
