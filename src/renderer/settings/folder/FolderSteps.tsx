// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  type FolderPageView,
  type FolderPickView,
  newPasswordProblem,
} from '../../../shared/offlaneFolder';
import { CircleAlert, Folder, Info } from '../../components/icons';
import { onBack, openSettings } from '../../settingsModal';
import { softButton } from '../../toolkit/styles';
import { DOWNLOADS, PREFERENCES_SEARCH } from '../searchGroups';
import { askPlace } from '../privacy/sharing';
import { useSharing } from '../privacy/useSharing';
import {
  changeLabel,
  closeButton,
  createCardAnswer,
  dialogKey,
  firstFocus,
  folderCardShows,
  folderIntro,
  type FolderKnown,
  passwordStep,
  resultsStay,
} from './steps';
import { FOLDER_GROUP } from './group';

// The Offlane folder, asked for in the window: two short screens, the
// folder and then its password, before a new install's toolkits; and a
// card on Home for an install set up before. The folder is the core's;
// main shows the dialog and keeps the folder shown, so this page holds
// only words.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * How the folder stands, asked of main once: null until it answers, and
 * `unknown` when it can't (the core away, or no bridge outside the app).
 */
export function useFolderKnown() {
  const [known, setKnown] = useState<FolderKnown>(null);
  useEffect(() => {
    let live = true;
    const bridge = window.offlaneFolder;
    if (!bridge) {
      setKnown('unknown');
      return;
    }
    bridge
      .state()
      .then((view) => live && setKnown(view.state))
      .catch((error: unknown) => {
        console.warn('How the Offlane folder stands was not read:', error);
        if (live) setKnown('unknown');
      });
    return () => {
      live = false;
    };
  }, []);
  return [known, setKnown] as const;
}

const primaryButton =
  'h-7.5 shrink-0 rounded-lg bg-ink px-3.5 font-semibold text-canvas disabled:opacity-50';
const quietButton =
  'h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium disabled:opacity-50';
const linkButton =
  'shrink-0 text-[13px] font-medium text-accent hover:underline disabled:opacity-50';
const field =
  'h-7.5 w-full rounded-lg bg-group px-2.5 text-[13px] outline-none select-text focus:ring-3 focus:ring-accent';

/** What can take the focus inside a dialog. */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Keeps the keys inside the dialog while it is open: Tab and Shift-Tab go
 * round its own controls and never out to the window behind, and Escape
 * is the dialog's alone. Both are taken before anything else hears them,
 * so Settings behind it stays open. `onEscape` closes the dialog where it
 * can be closed now.
 */
function useDialogKeys(
  dialog: { current: HTMLElement | null },
  onEscape: (() => void) | undefined,
) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const box = dialog.current;
      if (!box) return;
      const controls = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const focused = document.activeElement;
      const at = controls.indexOf(focused as HTMLElement);
      // Focus on the dialog itself, not one of its controls, counts as the
      // first, so Tab moves on from there.
      dialogKey(
        event,
        controls,
        at < 0 && box.contains(focused) ? 0 : at,
        escape.current,
      );
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dialog]);
}

/** The window a step is drawn in, as the toolkits' first screen is. */
function StepDialog({
  title,
  text,
  children,
  footer,
  onSubmit,
  onEscape,
}: {
  title: string;
  text: string;
  children?: ReactNode;
  footer: ReactNode;
  onSubmit?: (event: FormEvent) => void;
  /** What Escape does: closes the dialog, where it can be closed now. */
  onEscape?: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLElement | null>(null);
  useDialogKeys(box, onEscape);
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-12 py-12">
      <Body
        ref={(node: HTMLElement | null) => {
          box.current = node;
        }}
        role="dialog"
        aria-modal
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        onSubmit={onSubmit}
        className="flex max-h-full w-full max-w-128 flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl"
      >
        <div className="flex flex-col gap-2 overflow-y-auto px-7 pt-7 pb-5">
          <h1
            id={`${id}-title`}
            className="font-serif text-[24px] leading-tight font-bold"
          >
            {title}
          </h1>
          <p id={`${id}-text`} className="text-[13px] text-ink-soft">
            {text}
          </p>
          {children}
        </div>
        <div className="flex items-center gap-3 border-t border-rule px-7 py-4">
          {footer}
        </div>
      </Body>
    </div>
  );
}

/** What went wrong, said where the person is looking. */
function Problem({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="flex gap-1.5 text-xs text-brand">
      <CircleAlert size={13} className="mt-px shrink-0" />
      {text}
    </p>
  );
}

/** What else is said of the folder shown: what Offlane does with it, then
 *  where it is (a cloud folder, another disk, a place macOS asks about). */
function pickLines(pick: FolderPickView): string[] {
  const lines: string[] = [];
  if (pick.use === 'open') {
    lines.push('This is an Offlane folder already. Offlane uses what’s in it.');
  } else if (pick.use === 'inside') {
    lines.push(
      pick.found
        ? `The folder you chose has other things in it, so Offlane makes its own folder inside. To use the Offlane folder at ${pick.found}, choose I Already Have an Offlane Folder.`
        : 'The folder you chose has other things in it, so Offlane makes its own folder inside.',
    );
  }
  return [...lines, ...pick.notes];
}

/** The first screen: the folder Offlane suggests, Change…, and a folder
 *  made before. */
function FolderScreen({
  keepsResults,
  cancellable,
  onUsed,
  onLater,
}: {
  keepsResults: boolean;
  /** Opened from Home, so it can be closed at any time. On a first start
   *  it can be left only once something fails, so nobody is held there. */
  cancellable: boolean;
  onUsed: (view: FolderPageView) => void;
  onLater: () => void;
}) {
  const [pick, setPick] = useState<FolderPickView | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');
  const [failed, setFailed] = useState(false);
  const [using, setUsing] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  /** The button to give the focus once it can take it. */
  const [focusOn, setFocusOn] = useState<'cancel' | 'change' | 'open' | null>(
    firstFocus(cancellable),
  );
  const bridge = window.offlaneFolder;

  /** Runs one of main's steps, saying why if it fails. */
  const step = async <T,>(work: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setProblem('');
    try {
      return await work();
    } catch (error) {
      setProblem(errorText(error));
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!bridge) return;
    void step(() => bridge.suggest()).then((shown) => {
      if (shown) setPick(shown);
      else setFailed(true);
    });
    // Asked once, as the screen opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The focus starts on Cancel, or Change… on a first start, and goes back
  // to the button that opened the folder dialog once it closes. A button
  // waits until it can be pressed. It never starts on Use This Folder,
  // which a stray Return would press.
  useEffect(() => {
    if (focusOn === null) return;
    const button = {
      cancel: cancelButton,
      change: changeButton,
      open: openButton,
    }[focusOn].current;
    if (button && !button.disabled) {
      button.focus();
      setFocusOn(null);
    }
  }, [focusOn, busy, pick, failed]);

  if (!bridge) return null;

  /** A folder from the dialog; a closed dialog keeps the one shown. */
  const choose = async (open: boolean) => {
    const shown = await step(() => (open ? bridge.open() : bridge.change()));
    if (shown) setPick(shown);
    setFocusOn(open ? 'open' : 'change');
  };
  const use = async () => {
    setUsing(true);
    const view = await step(() => bridge.use());
    setUsing(false);
    if (view) onUsed(view);
    else setFailed(true);
  };

  const lines = pick ? pickLines(pick) : [];
  const close = closeButton({ cancellable, failed, busy, using });
  return (
    <StepDialog
      title="Choose a Folder for Offlane"
      text={folderIntro(keepsResults)}
      onEscape={close === 'on' ? onLater : undefined}
      footer={
        <>
          <button
            ref={openButton}
            type="button"
            disabled={busy}
            onClick={() => void choose(true)}
            className={`${linkButton} mr-auto`}
          >
            I Already Have an Offlane Folder…
          </button>
          {close !== 'none' && (
            <button
              ref={cancelButton}
              type="button"
              disabled={close === 'off'}
              onClick={onLater}
              className={quietButton}
            >
              {cancellable ? 'Cancel' : 'Choose Later'}
            </button>
          )}
          <button
            type="button"
            disabled={busy || pick === null}
            onClick={() => void use()}
            className={primaryButton}
          >
            Use This Folder
          </button>
        </>
      }
    >
      <div className="mt-3 flex items-center gap-3 rounded-xl bg-group/70 px-3.5 py-3">
        <Folder size={18} className="shrink-0 text-ink-soft" />
        <p className="min-w-0 flex-1 text-[13px] font-medium wrap-break-word">
          {pick?.where ?? '\u00a0'}
        </p>
        <button
          ref={changeButton}
          type="button"
          disabled={busy}
          aria-label={changeLabel(pick?.where ?? null)}
          onClick={() => void choose(false)}
          className={`${softButton} shrink-0`}
        >
          Change…
        </button>
      </div>
      {lines.map((line) => (
        <p key={line} className="flex gap-1.5 text-xs text-ink-soft">
          <Info size={13} className="mt-px shrink-0" />
          {line}
        </p>
      ))}
      {keepsResults && (
        <p className="text-xs text-ink-faint">
          {resultsStay(`${PREFERENCES_SEARCH.name} › ${DOWNLOADS.name}`)}
        </p>
      )}
      <Problem text={problem} />
    </StepDialog>
  );
}

/** The second screen: a password that locks what's private in the folder. */
function PasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const bridge = window.offlaneFolder;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge || busy) return;
    const wrong = newPasswordProblem(password, again);
    if (wrong) {
      setProblem(wrong);
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await bridge.setPassword(password);
      setPassword('');
      setAgain('');
      onDone();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StepDialog
      title="Protect What’s Private"
      text="A password locks your snippets, notes, recipes, signatures and history in this folder. You’ll type it once on a new Mac. If you forget it, nobody can open them, us included."
      onSubmit={(event) => void submit(event)}
      onEscape={busy ? undefined : onDone}
      footer={
        <>
          <span className="flex-1" />
          <button
            type="button"
            disabled={busy}
            onClick={onDone}
            className={quietButton}
          >
            Not Now
          </button>
          <button type="submit" disabled={busy} className={primaryButton}>
            Set Password
          </button>
        </>
      }
    >
      <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[13px]">
        <label htmlFor={`${id}-password`}>Password</label>
        <input
          id={`${id}-password`}
          type="password"
          autoFocus
          autoComplete="new-password"
          spellCheck={false}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setProblem('');
          }}
          className={field}
        />
        <label htmlFor={`${id}-again`}>Type It Again</label>
        <input
          id={`${id}-again`}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          value={again}
          onChange={(event) => {
            setAgain(event.target.value);
            setProblem('');
          }}
          className={field}
        />
      </div>
      <p className="text-xs text-ink-faint">
        Until a password is set, these stay on this Mac only.
      </p>
      <Problem text={problem} />
    </StepDialog>
  );
}

/** For a folder made before that has a password: type it on this Mac. */
function UnlockScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const bridge = window.offlaneFolder;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge || busy || password === '') return;
    setBusy(true);
    setProblem('');
    try {
      const view = await bridge.unlock(password);
      setPassword('');
      if (view.private !== 'locked') onDone();
      else setProblem(view.privateWords);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StepDialog
      title="Type the Folder’s Password"
      text="Your snippets, notes, recipes, signatures and history in this folder are locked. Type its password to use them on this Mac."
      onSubmit={(event) => void submit(event)}
      onEscape={busy ? undefined : onDone}
      footer={
        <>
          <span className="flex-1" />
          <button
            type="button"
            disabled={busy}
            onClick={onDone}
            className={quietButton}
          >
            Not Now
          </button>
          <button
            type="submit"
            disabled={busy || password === ''}
            className={primaryButton}
          >
            Unlock
          </button>
        </>
      }
    >
      <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-3 text-[13px]">
        <label htmlFor={`${id}-password`}>Password</label>
        <input
          id={`${id}-password`}
          type="password"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setProblem('');
          }}
          className={field}
        />
      </div>
      <Problem text={problem} />
    </StepDialog>
  );
}

/**
 * The folder's screens, one after the other: the folder, then its
 * password. `onDone` is told the folder's state once they are over, or
 * null when the person chose to do it later.
 */
export function FolderSteps({
  keepsResults,
  onDone,
}: {
  /** Opened from Home, for an install set up before: it keeps its save
   *  folder, which the screen says, and can be closed at any time. */
  keepsResults: boolean;
  onDone: (state: FolderKnown) => void;
}) {
  const [screen, setScreen] = useState<'folder' | 'password' | 'unlock'>(
    'folder',
  );
  const [used, setUsed] = useState<FolderPageView | null>(null);
  const finish = () => onDone(used?.state ?? null);
  // Once the screens close, the focus goes back to what opened them
  // (Choose Folder…), where that is still on the page. It is noted as they
  // first draw, before a screen moves the focus into itself.
  const [opener] = useState(() =>
    typeof document === 'undefined' ? null : document.activeElement,
  );
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );

  if (screen === 'password') return <PasswordScreen onDone={finish} />;
  if (screen === 'unlock') return <UnlockScreen onDone={finish} />;
  return (
    <FolderScreen
      keepsResults={keepsResults}
      cancellable={keepsResults}
      onLater={() => onDone(null)}
      onUsed={(view) => {
        setUsed(view);
        const next = passwordStep(view);
        if (next) setScreen(next);
        else onDone(view.state);
      }}
    />
  );
}

/** One copy for the page: every Home tab closes with the same answer. */
const card = createCardAnswer(() => localStorage);

/** Whether Home's card was answered: Settings › Support offers to show it
 *  again only once it was. The same before the page is drawn, as tests
 *  draw it to markup. */
export const useFolderCardAnswered = () =>
  useSyncExternalStore(card.subscribe, card.get, card.get);

/** Drops the card's answer, so Home puts it again while no folder is
 *  chosen. */
export const showFolderCardAgain = () => card.forget();

/** Opens Settings › Offlane Folder, where a folder can be chosen at any
 *  time: the card's last line says so, as Not Now closes it for good. */
export const openFolderSettings = () => openSettings(FOLDER_GROUP);

/** The card itself, as Home draws it while it asks. */
export function FolderCardView({
  onNotNow,
  onChoose,
}: {
  onNotNow: () => void;
  onChoose: () => void;
}) {
  const later = useId();
  return (
    <section
      aria-label="Choose a folder for Offlane"
      className="mx-auto mb-6 flex w-full max-w-208 px-10"
    >
      <div className="flex w-full flex-wrap items-center justify-end gap-x-3 gap-y-2.5 rounded-2xl bg-canvas px-5 py-3.5 shadow-float">
        <p className="min-w-60 flex-1 text-[13px] text-ink">
          Offlane can now save your settings and everything you make to one
          folder, so you can copy it to another Mac.
        </p>
        <button
          type="button"
          aria-describedby={later}
          onClick={onNotNow}
          className="h-7.5 shrink-0 rounded-lg bg-group px-3.5 font-medium"
        >
          Not Now
        </button>
        <button
          type="button"
          onClick={onChoose}
          className="h-7.5 shrink-0 rounded-lg bg-brand px-3.5 font-semibold text-canvas"
        >
          Choose Folder…
        </button>
        <p id={later} className="basis-full text-xs text-ink-soft">
          You can choose a folder later in{' '}
          <button
            type="button"
            onClick={openFolderSettings}
            className="font-medium text-accent hover:underline"
          >
            Settings › Offlane Folder
          </button>
          .
        </p>
      </div>
    </section>
  );
}

/**
 * The card on Home for an install set up before: put once, and nothing
 * moves until the person chooses. Choose Folder… opens the same screens a
 * new install sees; Not Now only closes it, for good, so the line under
 * the buttons says where a folder can be chosen later.
 */
export function FolderCard() {
  const [known, setKnown] = useFolderKnown();
  // One question on Home at a time: the one about usage data goes first.
  const sharing = useSharing();
  const asking = askPlace(sharing.state, sharing.stage) === 'home';
  const answered = useFolderCardAnswered();
  const [choosing, setChoosing] = useState(false);
  // Read once, as Home first shows: the card is for an install past its
  // first start, which has chosen its toolkits.
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    window.downloader
      .getSettings()
      .then((settings) => live && setOnboarded(settings.toolkitsOnboarded))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // A folder chosen in Settings, which the card's last line opens, takes
  // the card away as the person comes back from it.
  useEffect(
    () =>
      onBack(() => {
        window.offlaneFolder
          ?.state()
          .then((view) => setKnown(view.state))
          .catch(() => {});
      }),
    [setKnown],
  );

  const shows = folderCardShows({
    onboarded,
    folder: known,
    answered,
    asking,
  });
  if (!shows && !choosing) return null;

  return (
    <>
      {shows && (
        <FolderCardView
          onNotNow={() => card.answer()}
          onChoose={() => setChoosing(true)}
        />
      )}
      {choosing && (
        <FolderSteps
          keepsResults
          onDone={(state) => {
            setChoosing(false);
            if (state !== null) {
              setKnown(state);
              card.answer();
            }
          }}
        />
      )}
    </>
  );
}
