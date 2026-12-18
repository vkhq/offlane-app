// SPDX-License-Identifier: GPL-3.0-or-later
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import {
  type ClashChoice,
  DEFAULT_CLASH,
} from 'offlane-core/shared/folder/opening';
import {
  type FolderInsideView,
  LAST_USED_ON,
  usedByWords,
} from '../../../shared/folderOpening';
import {
  type FolderPageView,
  type FolderPickView,
  foundInsideWords,
} from '../../../shared/offlaneFolder';
import { Folder, Info } from '../../components/icons';
import { ProgressBar } from '../../components/ProgressBar';
import {
  CLASH_OPTIONS,
  OPENING_POLL_MS,
  openingProgress,
  progressWords,
  setUpLikeWords,
  stillOpening,
} from './opening';
import {
  errorText,
  field,
  primaryButton,
  Problem,
  quietButton,
  StepDialog,
  usePresses,
} from './StepDialog';
import {
  openedLock,
  type OpenedLock,
  opensAskingPassword,
  PASSWORD_NEEDED,
} from './steps';
import { folderTrace } from './trace';

// An Offlane folder that is in use already, perhaps copied from another Mac:
// which Mac used it, what each part holds, its password, what is done where
// this Mac and the folder both have the same thing, and then how far taking
// it in has gone. The core reads the folder and takes it in; main keeps the
// folder shown, so this page holds only words, and sends only the choice.

/** A line of what the person should know, as the first screen draws it. */
function Note({ text }: { text: string }) {
  return (
    <p className="flex gap-1.5 text-xs text-ink-soft">
      <Info size={13} className="mt-px shrink-0" />
      {text}
    </p>
  );
}

/**
 * Which Mac used the folder. "Last used on" and the other Mac's name,
 * with its full stop, are kept together on one line, so "on" is never left
 * at the end of a line without the name; the name is cut with an ellipsis
 * only where they are longer than the whole line, its full stop going with
 * it. However much of the name is drawn, the line is read whole, with the
 * full name in it, and the name shows whole as the pointer rests on it.
 */
function UsedBy({ inside }: { inside: FolderInsideView | null }) {
  if (inside === null) {
    return <Note text="What’s in this folder couldn’t be read." />;
  }
  if (inside.usedBy !== 'other' || inside.macName === null) {
    return <Note text={inside.from} />;
  }
  return (
    <p className="flex gap-1.5 text-xs text-ink-soft">
      <Info size={13} className="mt-px shrink-0" />
      <span className="sr-only">{usedByWords('other', inside.macName)}</span>
      {/* Drawn in parts, which VoiceOver would read as parts: the line is
          read from the words above instead. */}
      <span aria-hidden="true" className="min-w-0 flex-1">
        <span className="inline-flex max-w-full align-bottom">
          <span className="shrink-0 whitespace-pre">{LAST_USED_ON.before}</span>
          <span className="min-w-0 truncate" title={inside.macName}>
            {inside.macName}.
          </span>
        </span>
        {LAST_USED_ON.after}
      </span>
    </p>
  );
}

/**
 * What an Offlane folder already holds, and how it is opened here. Back
 * goes to the first screen; Open Folder opens it as chosen, and is told the
 * folder as it then stands, with what is known of its password (see
 * `openedLock`).
 */
export function OpenScreen({
  pick,
  onBack,
  onOpened,
}: {
  pick: FolderPickView;
  onBack: () => void;
  onOpened: (view: FolderPageView, lock: OpenedLock | null) => void;
}) {
  const inside = pick.inside ?? null;
  const [clash, setClash] = useState<ClashChoice>(DEFAULT_CLASH);
  const [setUpLike, setSetUpLike] = useState(false);
  const [password, setPassword] = useState('');
  /** Whether Open Folder was pressed with the password needed and not
   *  typed, and was told so: pressed again, it opens the folder without. */
  const [asked, setAsked] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const bridge = window.offlaneFolder;
  const { press } = usePresses();
  const back = (how: 'button' | 'escape') => {
    folderTrace('open.back', how);
    onBack();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge || busy) return;
    // The password is asked for here, once, rather than on a screen of its
    // own straight after this one.
    if (opensAskingPassword(inside, password, asked)) {
      setAsked(true);
      setProblem(PASSWORD_NEEDED);
      passwordField.current?.focus();
      return;
    }
    folderTrace('open.submit');
    setBusy(true);
    setProblem('');
    // Whether a password went with it: only where the folder may have one,
    // as main sends it only then.
    const typed = inside?.locked !== false && password !== '';
    try {
      const view = await bridge.use({
        clash,
        ...(setUpLike && { setUpLike: true }),
        ...(typed && { password }),
      });
      setPassword('');
      onOpened(view, openedLock(inside?.locked, typed, asked));
    } catch (error) {
      // A password the folder doesn't take is said so, and stays to be put
      // right; main still keeps the folder shown, to try again.
      setProblem(errorText(error));
      setBusy(false);
    }
  };

  const setUpNote = inside ? setUpLikeWords(inside.savedAt, Date.now()) : '';
  return (
    <StepDialog
      title="Open Your Offlane Folder"
      text="Offlane takes in what’s in this folder, and saves to it from now on."
      onSubmit={(event) => void submit(event)}
      onEscape={busy ? undefined : () => back('escape')}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            {...press(() => back('button'))}
            className={`${quietButton} mr-auto`}
          >
            Back
          </button>
          {/* Return in the password sends the form through this button,
              as a click from the keyboard, which counts. */}
          <button
            type="submit"
            disabled={busy}
            {...press(() => {})}
            className={primaryButton}
          >
            {busy ? 'Opening…' : 'Open Folder'}
          </button>
        </>
      }
    >
      <div className="mt-3 flex items-center gap-3 rounded-xl bg-group/70 px-3.5 py-3">
        <Folder size={18} className="shrink-0 text-ink-soft" />
        <p className="min-w-0 flex-1 text-[13px] font-medium wrap-break-word">
          {pick.where}
        </p>
      </div>
      {/* Where it was found inside the folder the person chose, so the
          folder shown isn't taken for another. */}
      {pick.chosen && <Note text={foundInsideWords(pick.chosen)} />}
      <UsedBy inside={inside} />
      {pick.notes.map((note) => (
        <Note key={note} text={note} />
      ))}

      {inside && (
        <section aria-labelledby={`${id}-holds`} className="mt-2">
          <h2 id={`${id}-holds`} className="text-[13px] font-semibold">
            In This Folder
          </h2>
          {inside.holds.length === 0 ? (
            <p className="text-xs text-ink-soft">Nothing is saved in it yet.</p>
          ) : (
            <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-xs">
              {inside.holds.map(({ part, holds }) => (
                <div key={part} className="contents">
                  <dt className="text-ink-soft">{part}</dt>
                  <dd className="text-right text-ink tabular-nums">{holds}</dd>
                </div>
              ))}
            </dl>
          )}
          {inside.short && <Note text={inside.short} />}
          {inside.newer && <Note text={inside.newer} />}
        </section>
      )}

      <fieldset className="mt-2 flex flex-col gap-1.5">
        <legend className="mb-1 text-[13px] font-semibold">
          Where Both Have the Same Thing
        </legend>
        {CLASH_OPTIONS.map(({ choice, label, words }) => (
          <label key={choice} className="flex items-start gap-2.5">
            <input
              type="radio"
              name={`${id}-clash`}
              value={choice}
              checked={clash === choice}
              // The focus starts on the choice, or on the password where
              // the folder has one: never on Open Folder, which a stray ↵
              // would press.
              autoFocus={inside?.locked === false && choice === DEFAULT_CLASH}
              data-first-focus={
                inside?.locked === false && choice === DEFAULT_CLASH
                  ? ''
                  : undefined
              }
              disabled={busy}
              onChange={() => setClash(choice)}
              aria-describedby={`${id}-${choice}`}
              className="mt-0.5 accent-accent"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{label}</span>
              <span
                id={`${id}-${choice}`}
                className="block text-xs text-ink-soft"
              >
                {words}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {inside?.setUpLike && (
        <label className="mt-1 flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={setUpLike}
            disabled={busy}
            onChange={(event) => setSetUpLike(event.target.checked)}
            aria-describedby={`${id}-setup`}
            className="mt-0.5 accent-accent"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">
              {inside.setUpLabel}
            </span>
            <span id={`${id}-setup`} className="block text-xs text-ink-soft">
              Also takes that Mac’s own settings, except those that can’t work
              on this Mac.{setUpNote && ` ${setUpNote}`}
            </span>
          </span>
        </label>
      )}

      {inside?.locked !== false && (
        <div className="mt-1 flex flex-col gap-1">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 text-[13px]">
            <label htmlFor={`${id}-password`}>Password</label>
            <input
              ref={passwordField}
              id={`${id}-password`}
              type="password"
              autoFocus
              data-first-focus=""
              autoComplete="off"
              spellCheck={false}
              value={password}
              disabled={busy}
              aria-describedby={`${id}-password-note`}
              onChange={(event) => {
                setPassword(event.target.value);
                setProblem('');
              }}
              className={field}
            />
          </div>
          <p id={`${id}-password-note`} className="text-xs text-ink-soft">
            {inside
              ? 'This folder has a password. What’s locked in it is taken in once it’s typed, now or later.'
              : 'If this folder has a password, type it to take in what’s locked in it, now or later.'}
          </p>
        </div>
      )}
      <Problem text={problem} />
    </StepDialog>
  );
}

/**
 * The folder being taken in: a bar, and what is left. It asks main how the
 * folder stands until nothing can be taken in now, then says so (`onDone`),
 * as does Continue in Background: taking it in carries on all the same, and
 * one stopped half-way carries on at the next start.
 */
export function OpeningScreen({
  first,
  onDone,
}: {
  first: FolderPageView;
  onDone: (view: FolderPageView) => void;
}) {
  const [view, setView] = useState(first);
  const [most, setMost] = useState(first.opening?.leftCount ?? 0);
  const done = useRef(onDone);
  done.current = onDone;
  /** Said once, whether it ends or is sent to the background first. */
  const said = useRef(false);
  const finish = (now: FolderPageView) => {
    if (said.current) return;
    said.current = true;
    done.current(now);
  };
  const bridge = window.offlaneFolder;

  useEffect(() => {
    if (!bridge) return;
    let live = true;
    const timer = setInterval(() => {
      bridge.state().then(
        (now) => {
          if (!live) return;
          setView(now);
          setMost((was) => Math.max(was, now.opening?.leftCount ?? 0));
        },
        // Asked again at the next tick; the bar stays where it was.
        () => {},
      );
    }, OPENING_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [bridge]);

  const over = !stillOpening(view.opening);
  useEffect(() => {
    if (over) finish(view);
    // `finish` says it once, whichever view it is given.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [over, view]);

  const opening = view.opening;
  const { percent } = openingProgress(opening?.leftCount ?? 0, most);
  return (
    <StepDialog
      title="Taking In Your Folder"
      text="What’s in the folder is being added to this Mac. The launcher works meanwhile."
      onEscape={() => finish(view)}
      footer={
        <>
          <span className="flex-1" />
          <button
            type="button"
            data-first-focus=""
            onClick={() => finish(view)}
            className={quietButton}
          >
            Continue in Background
          </button>
        </>
      }
    >
      <div className="mt-3 flex flex-col gap-2">
        <ProgressBar value={percent} label="Taking in your folder" />
        <p role="status" className="text-xs text-ink-soft">
          {opening ? progressWords(opening, most) : 'Done.'}
        </p>
        {opening?.short && <Note text={opening.short} />}
      </div>
    </StepDialog>
  );
}
