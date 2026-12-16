import { type FormEvent, type ReactNode, useEffect, useState } from 'react';

import { FORGOTTEN_PASSWORD_NOTE } from 'offlane-core/shared/folder/password';
import {
  damagedWords,
  type FolderAsk,
  type FolderChoice,
  type FolderDone,
  type FolderSize,
  LOCKED_PARTS,
  listWords,
  missingWords,
  NEVER_SAVED,
  newerWords,
  NOT_SAVED_UNLESS_ON,
  type OfflaneFolderView,
  PART_WORDS,
  PRIVACY_WORDS,
  READABLE_PARTS,
  resultsHereRefusal,
  savedWords,
  waitingWords,
} from '../../../shared/offlaneFolder';
import { formatBytes } from '../../downloads';
import { Row, Section, softButton } from '../../components/settingsParts';
import { goButton } from '../../toolkit/styles';

// Settings › Offlane Folder: the folder Offlane saves everything to, so it
// can be copied to another Mac. Where it is and how it stands, its
// password, where results go, what is saved in it and who can read it, and
// Move, Check Folder, Show in Finder and Stop Using. With no folder yet,
// the one Offlane suggests, or another chosen in macOS's own dialog.
//
// The core owns the folder; this page only shows what main tells it, which
// never holds a path, and asks main to act.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** How often how the folder stands is asked again while the page shows,
 *  so a save, a move or an update to the folder shows as it happens. */
const REFRESH_MS = 3000;

/** A destructive action's final button. */
const dangerButton = goButton.replace('bg-ink', 'bg-brand');

/** A password field, as the other Settings fields are drawn. */
const fieldClass =
  'h-7 w-52 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50';

/** A question asked before a step, under the rows. Its step can't be
 *  started while anything else on the page is under way. */
export function Confirm({
  children,
  action,
  danger = false,
  disabled = false,
  onConfirm,
  onCancel,
}: {
  children: ReactNode;
  action: string;
  danger?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-lg bg-group/70 px-3 py-2.5 text-xs text-ink-soft">
      {children}
      <div className="flex justify-end gap-1 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className={softButton}
          // Cancel is the default: ↵ changes nothing.
          autoFocus
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className={danger ? dangerButton : goButton}
        >
          {action}
        </button>
      </div>
    </div>
  );
}

/** What is said under a section: what went wrong, or what was done. */
function Said({ error, said }: { error: string; said: string }) {
  if (error) {
    return (
      <p role="alert" className="text-xs text-brand">
        {error}
      </p>
    );
  }
  return said ? (
    <p role="status" className="text-xs text-ink-soft">
      {said}
    </p>
  ) : null;
}

/** The question for a place that needs the person's word. */
function askWords(ask: FolderAsk, moving: boolean): ReactNode {
  if (ask.use === 'open') {
    return (
      <>
        <p>That’s an Offlane folder already, at {ask.place}.</p>
        <p className="pt-1">
          Offlane uses it as it is, and saves to it from now on.
        </p>
      </>
    );
  }
  return (
    <>
      <p>
        That folder has other things in it, so Offlane{' '}
        {moving ? 'moves' : 'makes'} your folder inside it, at {ask.place}.
      </p>
      {ask.found && (
        <p className="pt-1">
          There’s an Offlane folder in it already, at {ask.found}. To use that
          one, choose it instead.
        </p>
      )}
    </>
  );
}

const askAction = (ask: FolderAsk, moving: boolean) =>
  moving ? 'Move Here' : ask.use === 'open' ? 'Use This Folder' : 'Make Folder';

export function OfflaneFolder() {
  const api = window.offlaneFolder;
  const [view, setView] = useState<OfflaneFolderView | null>(null);
  const [size, setSize] = useState<FolderSize | null | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  /** Why how the folder stands couldn't be read, shown only until it has
   *  been once: a later poll that fails keeps what was shown. */
  const [loadError, setLoadError] = useState('');
  const [said, setSaid] = useState('');
  /** A place main asked about, and whether it is for a move. */
  const [asking, setAsking] = useState<{
    ask: FolderAsk;
    moving: boolean;
  } | null>(null);
  const [stopping, setStopping] = useState(false);
  /** Asks for the folder to be measured again, after a choice or a move. */
  const [measures, setMeasures] = useState(0);
  const measure = () => setMeasures((count) => count + 1);

  useEffect(() => {
    let live = true;
    const load = () =>
      api.state().then(
        (now) => {
          if (!live) return;
          setView(now);
          setLoadError('');
        },
        (failure: unknown) => live && setLoadError(errorText(failure)),
      );
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    window.addEventListener('focus', load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [api]);

  // Measured once there is a folder, and again when asked, not on every
  // poll, as measuring reads the whole disk's use.
  const inUse = view?.place != null;
  useEffect(() => {
    if (!inUse) return;
    let live = true;
    setSize(undefined);
    api.size().then(
      (measured) => live && setSize(measured),
      () => live && setSize(null),
    );
    return () => {
      live = false;
    };
  }, [api, inUse, measures]);

  if (!view) {
    return loadError ? (
      <p role="alert" className="px-1 text-[13px] text-brand">
        {loadError}
      </p>
    ) : null;
  }

  /** Runs an action, showing it as busy, and takes in what it answers. */
  const act = async <T,>(
    which: string,
    action: () => Promise<T>,
    take: (answer: T) => void,
  ) => {
    setError('');
    setSaid('');
    setBusy(which);
    try {
      take(await action());
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const tookDone = ({ view: now, said: words }: FolderDone) => {
    setView(now);
    setSaid(words ?? '');
  };

  const tookChoice = (moving: boolean) => (choice: FolderChoice) => {
    setAsking(null);
    if (choice === null) return;
    if (!choice.done) {
      setAsking({ ask: choice.ask, moving });
      return;
    }
    setView(choice.view);
    setSaid(choice.said ?? '');
    if (choice.view.place !== null) measure();
  };

  const disabled = busy !== null;
  const question = asking && (
    <Confirm
      action={askAction(asking.ask, asking.moving)}
      disabled={disabled}
      onConfirm={() => {
        // Main keeps the place for one confirmation only, so the question
        // goes as it is answered, and can't be answered twice.
        const { moving } = asking;
        setAsking(null);
        void act(
          moving ? 'move' : 'choose',
          moving ? api.confirmMove : api.confirmChoose,
          tookChoice(moving),
        );
      }}
      // Main keeps the place until the next choice, which replaces it.
      onCancel={() => setAsking(null)}
    >
      {askWords(asking.ask, asking.moving)}
      {asking.ask.notes.map((note) => (
        <p key={note} className="pt-1">
          {note}
        </p>
      ))}
    </Confirm>
  );

  if (view.place === null) {
    return (
      <>
        <Section
          title="Offlane Folder"
          intro="Your results, settings and everything you make are saved here. To move to another Mac, copy this folder to it."
          footer={
            <>
              {question}
              <Said error={error} said={said} />
            </>
          }
        >
          <Row
            label={view.suggested}
            note="Offlane makes it if it isn’t there."
          >
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void act('choose', api.choose, tookChoice(false))
                }
                className={softButton}
              >
                Change…
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void act('choose', api.chooseSuggested, tookChoice(false))
                }
                className={goButton}
              >
                {busy === 'choose' ? 'Making…' : 'Use This Folder'}
              </button>
            </span>
          </Row>
        </Section>
        <WhatIsSaved view={view} size={undefined} />
      </>
    );
  }

  const moving = view.moving;
  // A folder in a state this app doesn't know is read as `none`, which
  // refuses as any state that writes nothing does.
  const resultsRefusal = resultsHereRefusal(view.state, moving !== null);
  const notes = [
    waitingWords(view.waiting),
    newerWords(view.newer, view.newerIn),
    damagedWords(view.damaged, view.damagedIn),
    missingWords(view.missingIn),
  ].filter(Boolean);

  return (
    <>
      <Section
        title="Offlane Folder"
        detail="Copy this folder to another Mac to have everything there"
        footer={
          <>
            {question}
            <Said error={error} said={said} />
          </>
        }
      >
        <Row
          label={view.place}
          note={
            view.notes.length > 0 ? (
              <>
                {view.notes.map((note) => (
                  <span key={note} className="block">
                    {note}
                  </span>
                ))}
              </>
            ) : undefined
          }
        >
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void act('reveal', api.reveal, () => {})}
              className={softButton}
            >
              Show in Finder
            </button>
            <button
              type="button"
              disabled={disabled || moving !== null}
              onClick={() => void act('move', api.move, tookChoice(true))}
              className={softButton}
            >
              {busy === 'move' ? 'Moving…' : 'Move…'}
            </button>
          </span>
        </Row>
        <Row
          label={moving ? `Moving to ${moving.to}…` : view.words}
          note={
            <>
              <span className="block">
                {savedWords(view.savedAt, Date.now())}
              </span>
              {notes.map((note) => (
                <span key={note} className="block">
                  {note}
                </span>
              ))}
            </>
          }
        >
          {view.state === 'elsewhere' && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void act('here', api.useHere, tookDone)}
              className={goButton}
            >
              Use It on This Mac
            </button>
          )}
        </Row>
      </Section>

      <Password
        view={view}
        busy={busy === 'password'}
        disabled={disabled}
        onBusy={(on) => setBusy(on ? 'password' : null)}
        onDone={tookDone}
      />

      {view.results && (
        <Section title="Results">
          <Row
            label={view.results.place}
            note={
              view.results.inFolder ? (
                'Results are saved in your Offlane folder, so they come along when you copy it.'
              ) : (
                <>
                  <span className="block">
                    Results are saved outside your Offlane folder, so they don’t
                    come along when you copy it.
                  </span>
                  {resultsRefusal && (
                    <span className="block">{resultsRefusal}</span>
                  )}
                </>
              )
            }
          >
            {view.results.inFolder ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void act(
                    'results',
                    () => window.downloader.chooseDownloadDir(),
                    () => void api.state().then(setView, () => {}),
                  )
                }
                className={softButton}
              >
                Keep Results Somewhere Else…
              </button>
            ) : (
              <button
                type="button"
                disabled={disabled || resultsRefusal !== null}
                onClick={() => void act('results', api.resultsHere, tookDone)}
                className={softButton}
              >
                Save in Offlane Folder
              </button>
            )}
          </Row>
        </Section>
      )}

      <WhatIsSaved view={view} size={size} />

      <Section
        title="Folder"
        footer={
          stopping && (
            <Confirm
              action="Stop Using"
              danger
              disabled={disabled}
              onConfirm={() => {
                setStopping(false);
                void act('stop', api.stop, tookDone);
              }}
              onCancel={() => setStopping(false)}
            >
              <p>
                Offlane stops saving to this folder. Your scripts are copied
                back out of it first. The folder stays as it is, and this Mac
                keeps everything it has.
              </p>
            </Confirm>
          )
        }
      >
        <Row
          label="Check Folder"
          note="Compares this Mac, the folder and the launcher’s lists, and puts right what it can."
        >
          <button
            type="button"
            disabled={disabled || moving !== null}
            onClick={() => void act('check', api.check, tookDone)}
            className={softButton}
          >
            {busy === 'check' ? 'Checking…' : 'Check Folder'}
          </button>
        </Row>
        <Row
          label="Stop Using This Folder"
          note="Offlane carries on with what this Mac has, and saves to no folder."
        >
          <button
            type="button"
            disabled={disabled || moving !== null}
            onClick={() => setStopping(true)}
            className={`${softButton} text-brand`}
          >
            {busy === 'stop' ? 'Stopping…' : 'Stop Using…'}
          </button>
        </Row>
      </Section>
    </>
  );
}

/**
 * The folder's password: set one, so what is private is saved too; type
 * it, where this Mac doesn't have the folder's key; or a line saying what
 * it locks. The fields are emptied once a password has gone to main.
 */
function Password({
  view,
  busy,
  disabled,
  onBusy,
  onDone,
}: {
  view: OfflaneFolderView;
  /** Whether a password is being set or typed now. */
  busy: boolean;
  /** Whether anything on the page is under way, this included. */
  disabled: boolean;
  /** Marks the whole page busy, so nothing else starts meanwhile. */
  onBusy: (on: boolean) => void;
  onDone: (answer: FolderDone) => void;
}) {
  const api = window.offlaneFolder;
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const setting = view.private === 'no-password';
  const typing = view.private === 'locked';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Nothing starts while anything else on the page is under way.
    if (disabled) return;
    setError('');
    if (setting && password !== again) {
      setError('The two passwords aren’t the same.');
      return;
    }
    onBusy(true);
    try {
      onDone(
        await (setting ? api.setPassword(password) : api.unlock(password)),
      );
      setPassword('');
      setAgain('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      onBusy(false);
    }
  };

  return (
    <Section title="Password" footer={<Said error={error} said="" />}>
      <Row
        label={
          view.private === 'saved'
            ? 'Password Set'
            : setting
              ? 'Set a Password'
              : 'Type Password'
        }
        note={
          <>
            <span className="block">{view.privateWords}</span>
            {setting && (
              <span className="block">{FORGOTTEN_PASSWORD_NOTE}</span>
            )}
          </>
        }
      />
      {(setting || typing) && (
        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-end gap-2">
            <input
              type="password"
              aria-label={setting ? 'New password' : 'Password'}
              placeholder={setting ? 'New password' : 'Password'}
              autoComplete={setting ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={fieldClass}
            />
            {setting && (
              <input
                type="password"
                aria-label="New password again"
                placeholder="Again"
                autoComplete="new-password"
                value={again}
                onChange={(event) => setAgain(event.target.value)}
                className={fieldClass}
              />
            )}
            <button
              type="submit"
              disabled={disabled || password === ''}
              className={goButton}
            >
              {busy
                ? setting
                  ? 'Setting…'
                  : 'Unlocking…'
                : setting
                  ? 'Set Password'
                  : 'Unlock'}
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** What is saved to the folder, who can read it, what stays out until it
 *  is turned on, and what never goes in. */
function WhatIsSaved({
  view,
  size,
}: {
  view: OfflaneFolderView;
  /** Undefined while measuring, or with no folder; null if it couldn't
   *  be measured. */
  size: FolderSize | null | undefined;
}) {
  const sizeWords =
    view.place === null
      ? undefined
      : size === undefined
        ? 'Measuring…'
        : size === null
          ? undefined
          : `${formatBytes(size.bytes)}${
              size.files === null
                ? ''
                : ` · ${size.files} ${size.files === 1 ? 'file' : 'files'}`
            }`;
  return (
    <Section
      title="What’s Saved"
      detail={sizeWords}
      footer={<p className="text-xs text-ink-faint">{PRIVACY_WORDS.stays}</p>}
    >
      <Row
        label="Readable"
        note={
          <>
            <span className="block">
              {listWords(READABLE_PARTS.map((part) => PART_WORDS[part]))}.
            </span>
            <span className="block">{PRIVACY_WORDS.readable}</span>
          </>
        }
      />
      <Row
        label="Locked"
        note={
          <>
            <span className="block">
              {listWords(LOCKED_PARTS.map((part) => PART_WORDS[part]))}.
            </span>
            <span className="block">
              {view.private === 'no-password'
                ? PRIVACY_WORDS.lockedWithout
                : PRIVACY_WORDS.locked}
            </span>
          </>
        }
      />
      <Row
        label="Not Saved Unless Turned On"
        note={
          <>
            <span className="block">{listWords(NOT_SAVED_UNLESS_ON)}.</span>
            <span className="block">{PRIVACY_WORDS.unlessOn}</span>
          </>
        }
      />
      <Row
        label="Never Saved"
        note={
          <>
            <span className="block">{NEVER_SAVED}</span>
            <span className="block">{PRIVACY_WORDS.never}</span>
          </>
        }
      />
    </Section>
  );
}
