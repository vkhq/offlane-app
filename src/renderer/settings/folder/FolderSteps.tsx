// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type FormEvent,
  useCallback,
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
  PASSWORDS_DIFFER,
  passwordWaits,
} from '../../../shared/offlaneFolder';
import { Folder, Info } from '../../components/icons';
import { onBack, openSettings } from '../../settingsModal';
import { FOLDER_RESULTS, FOLDER_SEARCH } from '../searchGroups';
import { askPlace } from '../privacy/sharing';
import { useSharing } from '../privacy/useSharing';
import {
  changeLabel,
  closeButton,
  cardWords,
  createCardAnswer,
  createFolderUsed,
  firstFocus,
  folderCardShows,
  CHOOSE_FOLDER_WORDS,
  folderIntro,
  type FolderKnown,
  type OpenedLock,
  PASSWORD_SET_WORDS,
  passwordStep,
  resultsStay,
} from './steps';
import { useFolderChoosing } from './choosing';
import { FOLDER_GROUP } from './group';
import { stillOpening } from './opening';
import { OpeningScreen, OpenScreen } from './OpenFolder';
import { StillNeededDialog } from './StillNeeded';
import {
  type CallerApi,
  anythingListed,
  callerApi,
  loadStillNeeded,
  type StillNeededList,
} from './stillNeededTurns';
import {
  errorText,
  field,
  linkButton,
  primaryButton,
  Problem,
  quietButton,
  StepDialog,
  usePresses,
} from './StepDialog';
import { folderTrace } from './trace';

// The Offlane folder, asked for in the window: two short screens, the
// folder and then its password, before a new install's toolkits; and a
// card on Home for an install set up before. The folder is the core's;
// main shows the dialog and keeps the folder shown, so this page holds
// only words.

/** What the page was last told of the folder, and whether the toolkits were
 *  chosen, so that Home come back to has its card, or none, from its first
 *  frame. A card that came in only once main had answered would move the
 *  page, whose scroll is put back before then. Main is still asked. */
const last: { folder: FolderKnown; onboarded: boolean | null } = {
  folder: null,
  onboarded: null,
};

/**
 * How the folder stands, asked of main once: what it was last known to be
 * until it answers, null if it never has, and `unknown` when it can't (the
 * core away, or no bridge outside the app).
 */
export function useFolderKnown() {
  const [known, setShown] = useState(last.folder);
  const setKnown = useCallback((state: FolderKnown) => {
    last.folder = state;
    setShown(state);
  }, []);
  useEffect(() => {
    let live = true;
    const bridge = window.offlaneFolder;
    if (!bridge) {
      setKnown('unknown');
      return;
    }
    bridge
      .state()
      .then((view) => {
        if (view.where !== null) noteFolderUsed();
        if (live) setKnown(view.state);
      })
      .catch((error: unknown) => {
        console.warn('How the Offlane folder stands was not read:', error);
        if (live) setKnown('unknown');
      });
    return () => {
      live = false;
    };
  }, [setKnown]);
  return [known, setKnown] as const;
}

/** What else is said of the folder shown: what Offlane does with it, then
 *  where it is (a cloud folder, another disk, a place macOS asks about). */
function pickLines(pick: FolderPickView): string[] {
  const lines: string[] = [];
  if (pick.use === 'open') {
    lines.push(
      'This is an Offlane folder already. Offlane shows what’s in it before it’s used.',
    );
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
 *  made before. An Offlane folder already, from either, is opened on the
 *  next screen (`onExisting`), which shows what it holds first. */
function FolderScreen({
  keepsResults,
  cancellable,
  onUsed,
  onExisting,
  onLater,
}: {
  keepsResults: boolean;
  /** Opened from Home, so it can be closed at any time. On a first start
   *  it can be left only once something fails, so nobody is held there. */
  cancellable: boolean;
  onUsed: (view: FolderPageView) => void;
  onExisting: (pick: FolderPickView) => void;
  onLater: () => void;
}) {
  const [pick, setPick] = useState<FolderPickView | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');
  const [failed, setFailed] = useState(false);
  const [using, setUsing] = useState(false);
  /** Whether macOS's folder dialog is over the window. */
  const [asking, setAsking] = useState(false);
  const { guard, press } = usePresses();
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

  /** A folder from the dialog; a closed dialog keeps the one shown. One
   *  asked for as made before goes straight to what it holds. */
  const choose = async (open: boolean) => {
    // Nothing pressed while the dialog is over the window, or as it closes,
    // is taken as a press of this screen.
    setAsking(true);
    guard.hidden();
    const shown = await step(() => (open ? bridge.open() : bridge.change()));
    guard.shown();
    setAsking(false);
    if (shown && open && shown.use === 'open') {
      onExisting(shown);
      return;
    }
    if (shown) setPick(shown);
    setFocusOn(open ? 'open' : 'change');
  };
  const use = async () => {
    if (pick?.use === 'open') {
      onExisting(pick);
      return;
    }
    setUsing(true);
    const view = await step(() => bridge.use());
    setUsing(false);
    if (view) onUsed(view);
    else setFailed(true);
  };

  const lines = pick ? pickLines(pick) : [];
  const close = closeButton({ cancellable, failed, busy, using, asking });
  return (
    <StepDialog
      title="Choose a Folder for Offlane"
      text={folderIntro(keepsResults)}
      onEscape={close === 'on' ? onLater : undefined}
      footer={
        // Tab goes from Cancel to Change… above, then Use This Folder and
        // I Already Have an Offlane Folder…, so the buttons are on the page
        // in that turn, and drawn in the footer's own order.
        <>
          <button
            type="button"
            disabled={busy || pick === null}
            onClick={() => void use()}
            className={`${primaryButton} order-last`}
          >
            {pick?.use === 'open' ? 'Use This Folder…' : 'Use This Folder'}
          </button>
          <button
            ref={openButton}
            type="button"
            disabled={busy}
            onClick={() => void choose(true)}
            className={`${linkButton} order-first mr-auto`}
          >
            I Already Have an Offlane Folder…
          </button>
          {close !== 'none' && (
            <button
              ref={cancelButton}
              data-first-focus={cancellable ? '' : undefined}
              type="button"
              disabled={close === 'off'}
              {...press(onLater)}
              className={quietButton}
            >
              {cancellable ? 'Cancel' : 'Choose Later'}
            </button>
          )}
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
          data-first-focus={cancellable ? undefined : ''}
          type="button"
          disabled={busy}
          aria-label={changeLabel(pick?.where ?? null)}
          onClick={() => void choose(false)}
          className={quietButton}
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
        <p className="text-xs text-ink-soft">
          {resultsStay(`${FOLDER_SEARCH.name} › ${FOLDER_RESULTS.name}`)}
        </p>
      )}
      <Problem text={problem} />
    </StepDialog>
  );
}

/** The second screen: a password that locks what's private in the folder.
 *  It is done with what to say once it has closed: that the password was
 *  set, or nothing where it was put off. */
export function PasswordScreen({
  onDone,
}: {
  onDone: (said?: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const againField = useRef<HTMLInputElement>(null);
  const bridge = window.offlaneFolder;
  /** Why Set Password can't be pressed yet, said under the fields, as
   *  Settings says it: off and grey with no reason, it reads as broken. */
  const waits = passwordWaits(password, again);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge || busy) return;
    const wrong = newPasswordProblem(password, again);
    if (wrong) {
      setProblem(wrong);
      // Typed differently, the second is the one to type again: it is
      // there to check the first, so what is in it is chosen to type over.
      if (wrong === PASSWORDS_DIFFER) {
        againField.current?.focus();
        againField.current?.select();
      }
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await bridge.setPassword(password);
      setPassword('');
      setAgain('');
      onDone(PASSWORD_SET_WORDS);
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
      onEscape={busy ? undefined : () => onDone()}
      footer={
        <>
          <span className="flex-1" />
          <button
            type="button"
            disabled={busy}
            onClick={() => onDone()}
            className={quietButton}
          >
            Not Now
          </button>
          <button
            type="submit"
            disabled={busy || waits !== null}
            // Said to be at work while it says Setting…, as Settings ›
            // Offlane Folder's own Set Password is.
            aria-busy={busy || undefined}
            aria-describedby={waits === null ? undefined : `${id}-waits`}
            className={primaryButton}
          >
            {busy ? 'Setting…' : 'Set Password'}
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
          data-first-focus=""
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
          ref={againField}
          type="password"
          // The passwords typed differ: this field is the one wrong, and
          // is read with why.
          aria-invalid={problem === PASSWORDS_DIFFER || undefined}
          aria-describedby={
            problem === PASSWORDS_DIFFER ? `${id}-problem` : undefined
          }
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
      {waits !== null && (
        <p id={`${id}-waits`} className="text-xs text-ink-soft">
          {waits}
        </p>
      )}
      <p className="text-xs text-ink-faint">
        Until a password is set, these stay on this Mac only.
      </p>
      <Problem id={`${id}-problem`} text={problem} />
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
          data-first-focus=""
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
 * The folder's screens, one after the other: the folder; for an Offlane
 * folder already, what it holds and how it is opened, then how far taking
 * it in has gone; then its password; and last, for an Offlane folder
 * already, what this Mac still needs, where it needs anything. `onDone` is
 * told the folder's state once they are over, or null when the person
 * chose to do it later.
 */
export function FolderSteps({
  keepsResults,
  onDone,
}: {
  /** Opened from Home, for an install set up before: it keeps its save
   *  folder, which the screen says, and can be closed at any time. */
  keepsResults: boolean;
  /** The screens are over: how the folder stands, and what the page that
   *  had them says now that they are gone ("Password set"), if anything. */
  onDone: (state: FolderKnown, said?: string) => void;
}) {
  const [screen, setScreen] = useState<
    'folder' | 'open' | 'opening' | 'password' | 'unlock' | 'needs'
  >('folder');
  /** What is said once the screens close: a password set is said by the
   *  page, as the screen that would say it goes. */
  const said = useRef<string | undefined>(undefined);
  /** Tells whoever opened the screens that they are over. */
  const told = (state: FolderKnown) => {
    folderTrace('steps.done', state ?? undefined);
    if (state !== null) last.folder = state;
    onDone(state, said.current);
  };
  // Noted for the trace, which is off unless asked for: when the screens
  // are drawn and taken away, and each screen shown between.
  useEffect(() => {
    folderTrace('steps.mount');
    return () => folderTrace('steps.unmount');
  }, []);
  useEffect(() => folderTrace('steps.screen', screen), [screen]);
  const [used, setUsed] = useState<FolderPageView | null>(null);
  /** The Offlane folder already shown on the screen that opens it. */
  const [existing, setExisting] = useState<FolderPickView | null>(null);
  /** Whether an Offlane folder already was opened, so what this Mac still
   *  needs is shown last. */
  const opened = useRef(false);
  /** What the screen that opened it knew of its password, kept for the
   *  password's step, which may come only once it is taken in. */
  const lock = useRef<OpenedLock | null>(null);
  /** What this Mac still needs, once asked for. */
  const [needs, setNeeds] = useState<{
    list: StillNeededList;
    api: CallerApi;
  } | null>(null);
  /** The end, or first what this Mac still needs, where an Offlane folder
   *  already was opened and the list has anything on it. A list that can't
   *  be had is left for Settings › Offlane Folder to show. */
  const end = (state: FolderKnown) => {
    const bridge = window.stillNeeded;
    if (!opened.current || !bridge) {
      told(state);
      return;
    }
    opened.current = false;
    // Asked as the screen that shows it, which goes on asking as itself.
    const api = callerApi(bridge, 'screen');
    loadStillNeeded(api, 0).then(
      (list) => {
        if (!anythingListed(list)) {
          told(state);
          return;
        }
        setNeeds({ list, api });
        setScreen('needs');
      },
      () => told(state),
    );
  };
  const finish = () => end(used?.state ?? null);
  /** The password's screen once a folder is in use, or the end. */
  const afterUse = (view: FolderPageView) => {
    setUsed(view);
    const next = passwordStep(view, lock.current);
    if (next) setScreen(next);
    else end(view.state);
  };
  // Once the screens close, the focus goes back to what opened them
  // (Choose Offlane Folder…), where that is still on the page. It is noted as they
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

  if (screen === 'needs') {
    return (
      <StillNeededDialog
        first={needs?.list ?? null}
        api={needs?.api ?? null}
        onDone={() => told(used?.state ?? null)}
      />
    );
  }
  if (screen === 'password') {
    return (
      <PasswordScreen
        onDone={(words) => {
          said.current = words;
          finish();
        }}
      />
    );
  }
  if (screen === 'unlock') return <UnlockScreen onDone={finish} />;
  if (screen === 'opening' && used) {
    return <OpeningScreen first={used} onDone={afterUse} />;
  }
  if (screen === 'open' && existing) {
    return (
      <OpenScreen
        pick={existing}
        // The first screen suggests a folder again, and that is the one
        // main keeps to be used from then on.
        onBack={() => setScreen('folder')}
        onOpened={(view, known) => {
          opened.current = true;
          lock.current = known;
          if (stillOpening(view.opening)) {
            setUsed(view);
            setScreen('opening');
          } else afterUse(view);
        }}
      />
    );
  }
  return (
    <FolderScreen
      keepsResults={keepsResults}
      cancellable={keepsResults}
      onLater={() => {
        folderTrace('steps.later');
        onDone(null);
      }}
      onUsed={afterUse}
      onExisting={(pick) => {
        setExisting(pick);
        setScreen('open');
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
 *  chosen: from Settings › Support, and once a folder is no longer used. */
export const showFolderCardAgain = () => card.forget();

/** One copy for the page, as for the card's answer. */
const used = createFolderUsed(() => localStorage);

/** Whether a folder was in use on this Mac before, so what is said while
 *  none is says so. */
export const useFolderUsedBefore = () =>
  useSyncExternalStore(used.subscribe, used.get, used.get);

/** Notes that a folder is in use, as the page is told of one. Home, come
 *  back to, then doesn't start with the card that asks for one. */
export const noteFolderUsed = () => {
  used.note();
  if (last.folder === 'none') last.folder = null;
};

/** Opens Settings › Offlane Folder, where a folder can be chosen at any
 *  time: the card's last line says so, as Not Now closes it for good. */
export const openFolderSettings = () => openSettings(FOLDER_GROUP);

/** The card itself, as Home draws it while it asks. */
export function FolderCardView({
  usedBefore = false,
  onNotNow,
  onChoose,
}: {
  /** Whether a folder was in use on this Mac before, which the card's
   *  words say plainly rather than as news. */
  usedBefore?: boolean;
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
          {cardWords(usedBefore)}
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
          className="h-7.5 shrink-0 rounded-lg bg-brand-strong px-3.5 font-semibold text-white"
        >
          {/* Which folder, in the words VoiceOver reads too: what is seen
          and what is spoken are the same, here and in Settings. */}
          {CHOOSE_FOLDER_WORDS}
        </button>
        <p id={later} className="basis-full text-xs text-ink-soft">
          You can choose a folder later in{' '}
          <button
            type="button"
            onClick={openFolderSettings}
            className="font-medium text-accent-text hover:underline"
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
 * moves until the person chooses. Choose Offlane Folder… opens the same screens a
 * new install sees; Not Now only closes it, for good, so the line under
 * the buttons says where a folder can be chosen later. `afterGone` is
 * where the focus goes then, as the button that had it goes with the card,
 * and once the screens close with a folder chosen, which takes the card
 * away too. What they say once closed ("Password set") is said here, as
 * the screen that would say it has gone.
 */
export function FolderCard({ afterGone }: { afterGone?: () => void }) {
  const [known, setKnown] = useFolderKnown();
  // One question on Home at a time: the one about usage data goes first.
  const sharing = useSharing();
  const asking = askPlace(sharing.state, sharing.stage) === 'home';
  const answered = useFolderCardAnswered();
  const usedBefore = useFolderUsedBefore();
  const [choosing, setChoosing] = useState(false);
  /** What the screens said as they closed, and how many times they closed
   *  with a folder chosen, each a reason to look for the focus. */
  const [said, setSaid] = useState('');
  const [chosen, setChosen] = useState(0);
  // The card goes once a folder is chosen, and the screens' own Choose
  // Folder… with it: the focus would drop to the page, so it goes where
  // Not Now sends it. It is looked for once the screens have gone, which
  // give it back to what opened them where that is still there.
  const seenChosen = useRef(chosen);
  useEffect(() => {
    if (seenChosen.current === chosen) return;
    seenChosen.current = chosen;
    const at = document.activeElement;
    if (at === null || at === document.body || !at.isConnected) afterGone?.();
  }, [chosen, afterGone]);
  // Read once, as Home first shows: the card is for an install past its
  // first start, which has chosen its toolkits.
  const [onboarded, setOnboarded] = useState(last.onboarded);
  useEffect(() => {
    let live = true;
    window.downloader
      .getSettings()
      .then(({ toolkitsOnboarded }) => {
        if (!live) return;
        last.onboarded = toolkitsOnboarded;
        setOnboarded(toolkitsOnboarded);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // A folder chosen in Settings, which the card's last line opens, takes
  // the card away as the person comes back from it, and as Settings'
  // screens for it end: Home is drawn behind Settings, and its card
  // mustn't still ask for a folder that is in use.
  const look = useRef(() => {
    window.offlaneFolder
      ?.state()
      .then((view) => setKnown(view.state))
      .catch(() => {});
  });
  useEffect(() => onBack(() => look.current()), []);
  const { ended } = useFolderChoosing();
  const seenEnd = useRef(ended);
  useEffect(() => {
    if (seenEnd.current === ended) return;
    seenEnd.current = ended;
    look.current();
  }, [ended]);

  const shows = folderCardShows({
    onboarded,
    folder: known,
    answered,
    asking,
  });

  return (
    <>
      {/* Always drawn while Home is, so what is put in it is announced. */}
      <p role="status" className="sr-only">
        {said}
      </p>
      {shows && (
        <FolderCardView
          usedBefore={usedBefore}
          onNotNow={() => {
            card.answer();
            afterGone?.();
          }}
          onChoose={() => {
            setSaid('');
            setChoosing(true);
          }}
        />
      )}
      {choosing && (
        <FolderSteps
          keepsResults
          onDone={(state, words) => {
            setChoosing(false);
            setSaid(words ?? '');
            if (state !== null) {
              setKnown(state);
              card.answer();
              setChosen((count) => count + 1);
            }
          }}
        />
      )}
    </>
  );
}
