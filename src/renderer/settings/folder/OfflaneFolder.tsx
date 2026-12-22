import {
  type FormEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { FORGOTTEN_PASSWORD_NOTE } from 'offlane-core/shared/folder/password';
import {
  damagedWords,
  type FolderDetailsView,
  type FolderDone,
  type FolderPickView,
  type FolderSize,
  folderStandsKey,
  FORGOT_WORDS,
  LOCKED_PARTS,
  listSentence,
  missingWords,
  NEVER_SAVED,
  NO_FOLDER_WORDS,
  noFolderIntro,
  passwordWaits,
  newerWords,
  newPasswordProblem,
  PASSWORDS_DIFFER,
  NOT_SAVED_UNLESS_ON,
  OLD_COPY_WORDS,
  PART_WORDS,
  passwordChangeOf,
  PRIVACY_WORDS,
  READABLE_PARTS,
  resultsHereRefusal,
  resultsPlaceWords,
  type SaveResults,
  savedWords,
  resultsChosenWords,
  STOP_WORDS,
  stopResultsLine,
  SUGGESTED_WORDS,
  waitingWords,
} from '../../../shared/offlaneFolder';
import { formatBytes } from '../../downloads';
import { LoaderCircle } from '../../components/icons';
import { Row, Section, softButton } from '../../components/settingsParts';
import { brandGoButton, goButton } from '../../toolkit/styles';
import { FOLDER_PLACE, FOLDER_SAVED } from '../searchGroups';
import { startFolderChoosing, useFolderChoosing } from './choosing';
import {
  noteFolderUsed,
  showFolderCardAgain,
  useFolderUsedBefore,
} from './FolderSteps';
import {
  CHOOSE_FOLDER_WORDS,
  PASSWORD_CHANGED_WORDS,
  PASSWORD_NEWS_MS,
  PASSWORD_SET_WORDS,
} from './steps';
import { StillNeededRow } from './StillNeeded';

// Settings › Offlane Folder: the folder Offlane saves everything to, so it
// can be copied to another Mac. Where it is and how it stands, its
// password and a new one for it, where results go, what is saved in it and
// who can read it, and Move, Check Folder, Show in Finder and Stop Using.
// Once the folder has moved, its old copy, to keep or put in the Trash.
// With no folder yet, the one Offlane suggests, and the same screens a
// first start shows to choose it and set its password.
//
// The core owns the folder; this page only shows what main tells it, which
// never holds a path, and asks main to act.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** How often how the folder stands is asked again while the page shows,
 *  so a save, a move or an update to the folder shows as it happens. */
const REFRESH_MS = 3000;

/** A destructive action's final button. */
const dangerButton = brandGoButton;

/** A password field, as the other Settings fields are drawn. */
const fieldClass =
  'h-7 w-52 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50';

/** The actions whose answer is said by their button, rather than under
 *  the folder's own section at the top, which may be scrolled out of view:
 *  Check Folder's under its row, Stop Using's under the section. And what
 *  comes of the Results row's button is said in that row's note: said at
 *  the top, under how the folder stands, a folder refused for results read
 *  as if it were about the Offlane folder. */
const SAID_BY_BUTTON: ReadonlySet<string> = new Set([
  'check',
  'stop',
  'results',
]);

/** Whether the focus was lost: on the page itself, or on something that
 *  has gone from it, as when the button that had it was turned off while
 *  its action ran, or taken away with its row. */
const focusLost = () => {
  const at = document.activeElement;
  return at === null || at === document.body || !at.isConnected;
};

/** Whether `button` has the focus. */
const focusedOn = (button: RefObject<HTMLElement | null>) =>
  button.current !== null && document.activeElement === button.current;

/** An action that ended, what had the focus as it started, and whether
 *  it failed. */
type Ended = { which: string; from: Element | null; failed: boolean };

/** A button's look while its own action runs: not greyed out as the other
 *  buttons are meanwhile, as it is at work, not unavailable. */
const busyLook = (look: string) =>
  look
    .split(' ')
    .filter((name) => !name.startsWith('disabled:'))
    .join(' ');

/**
 * A button on the page whose action can take a while. While it runs, the
 * button is off, as everything else on the page is, but shows that it is
 * the one at work: a turning sign, its busy words where it has them, and
 * `aria-busy` for VoiceOver. One that `holdsFocus` is only said to be off
 * while it runs, and does nothing when pressed, so it keeps the focus the
 * person gave it, as a button turned off can't, rather than dropping it to
 * the page.
 */
function ActionButton({
  busy,
  busyWords,
  disabled,
  holdsFocus = false,
  look,
  onClick,
  buttonRef,
  children,
}: {
  /** Whether its own action is running now. */
  busy: boolean;
  /** What it says while it runs, where that differs from its name. */
  busyWords?: string;
  disabled: boolean;
  /** Whether it keeps the focus while it runs. */
  holdsFocus?: boolean;
  look: string;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  const holding = busy && holdsFocus;
  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={!holding && (disabled || busy)}
      aria-disabled={holding || undefined}
      aria-busy={busy || undefined}
      onClick={holding ? undefined : onClick}
      className={busy ? busyLook(look) : look}
    >
      {busy && (
        <LoaderCircle size={12} className="shrink-0 motion-safe:animate-spin" />
      )}
      {busy ? (busyWords ?? children) : children}
    </button>
  );
}

/** A question asked before a step, under the rows. Its step can't be
 *  started while anything else on the page is under way. The words and the
 *  buttons share one row while they fit, so a one-line question leaves no
 *  empty band under it; longer words wrap beside the buttons, and on a
 *  narrow page the buttons go under them. Escape in it is Cancel: it puts
 *  the question away, and Settings behind it stays open. As it opens it is
 *  brought whole into view: Cancel taking the focus would scroll only as
 *  far as itself, leaving a last line of the words, such as where Stop
 *  Using sends results, below the page's end. It sits at the foot of its
 *  section's panel, so the panel's own room under it, its padding and
 *  border, is brought into view with it: the question then reads as the
 *  end of its box, not cut off at the page's edge. */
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
  const here = useRef<HTMLDivElement>(null);
  const wordsId = useId();
  // Only as it opens; the focus stays on Cancel.
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div
      ref={here}
      // The question and its two buttons are one thing, described by the
      // question: a description on an element with no role is never
      // exposed.
      role="group"
      aria-describedby={wordsId}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        // Settings hears Escape on the window, after the page: stopped
        // here, it closes only the question.
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      // The margin covers the footer's and the panel's padding under it and
      // the panel's border (see `Section`), with a little to spare.
      className="flex scroll-mb-6 flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-lg bg-group/70 px-3 py-2.5 text-xs text-ink-soft"
    >
      <div id={wordsId} className="min-w-0 flex-1 basis-64">
        {children}
      </div>
      <div className="flex shrink-0 gap-1">
        <button
          type="button"
          onClick={onCancel}
          className={softButton}
          // Cancel is the default: ↵ changes nothing.
          autoFocus
          // The focus lands here as the question opens, so the question is
          // read with the button: "Cancel, button" alone says nothing of
          // what is being asked.
          aria-describedby={wordsId}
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

/**
 * What is said under a section further down the page, by the button that
 * asked for it: brought into view as it is said, so it is seen where the
 * button is. Its own role says it to VoiceOver, and the focus stays on the
 * button.
 */
function SaidHere({ error, said }: { error: string; said: string }) {
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error === '' && said === '') return;
    here.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, said]);
  return (
    <div ref={here}>
      <Said error={error} said={said} />
    </div>
  );
}

/** What came of the Results row's button, as lines of that row's note: a
 *  folder refused for results, or that the one chosen changes nothing.
 *  Each has its own role, so VoiceOver says it as it comes. */
function ResultsSaid({ error, said }: { error: string; said: string }) {
  return error ? (
    <span role="alert" className="block text-brand-text">
      {error}
    </span>
  ) : (
    <span role="status" className="block">
      {said}
    </span>
  );
}

/** What is said under a section: what went wrong, or what was done. */
function Said({
  error,
  said,
  id,
}: {
  error: string;
  said: string;
  /** The error's id, so the field it is about can point at it. */
  id?: string;
}) {
  if (error) {
    return (
      <p id={id} role="alert" className="text-xs text-brand-text">
        {error}
      </p>
    );
  }
  if (said) {
    return (
      <p role="status" className="text-xs text-ink-soft">
        {said}
      </p>
    );
  }
  return null;
}

/** The question before the folder is moved: where it goes, and what else
 *  the person should know of that place. */
function moveWords(pick: FolderPickView): string[] {
  const lines =
    pick.use === 'open'
      ? [
          `That’s an Offlane folder already, at ${pick.where}. Offlane uses it as it is, and saves to it from now on.`,
        ]
      : pick.use === 'inside'
        ? [
            `That folder has other things in it, so Offlane moves your folder inside it, at ${pick.where}.`,
          ]
        : [`Offlane moves your folder to ${pick.where}.`];
  if (pick.found) {
    lines.push(
      `There’s an Offlane folder in it already, at ${pick.found}. To use that one, choose it instead.`,
    );
  }
  return [...lines, ...pick.notes];
}

export function OfflaneFolder() {
  const api = window.offlaneFolder;
  const [view, setView] = useState<FolderDetailsView | null>(null);
  const [size, setSize] = useState<FolderSize | null | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  /** Why how the folder stands couldn't be read, shown only until it has
   *  been once: a later poll that fails keeps what was shown. */
  const [loadError, setLoadError] = useState('');
  const [said, setSaid] = useState('');
  /** The button further down the page whose answer is said now
   *  (`SAID_BY_BUTTON`), and is said by it; null when it is said at the
   *  top. */
  const [saidBy, setSaidBy] = useState<string | null>(null);
  /** A password's news, said beside the Password section's heading for a
   *  while and then let go: a new one each time, so the same words drawn
   *  again are given their time again. */
  const [news, setNews] = useState<{ words: string } | null>(null);
  useEffect(() => {
    if (news === null) return;
    const timer = setTimeout(() => setNews(null), PASSWORD_NEWS_MS);
    return () => clearTimeout(timer);
  }, [news]);
  /** Says a password's news, in place of anything said at the top: an
   *  error left there by something earlier goes too, or the page would
   *  still show it while VoiceOver hears the news. */
  const sayNews = (words: string) => {
    if (words !== '') setError('');
    setSaid('');
    setSaidBy(null);
    setNews(words === '' ? null : { words });
  };
  /** Where the folder would move to, kept by main until Move Here. */
  const [asking, setAsking] = useState<FolderPickView | null>(null);
  /** Whether the screens that choose a folder are open, which the window
   *  holds (see SettingsSteps.tsx), and how many times they have ended. */
  const {
    open: choosing,
    ended: screensEnded,
    said: screensSaid,
  } = useFolderChoosing();
  const [stopping, setStopping] = useState(false);
  /** Whether the question before the old copy goes in the Trash is open. */
  const [trashing, setTrashing] = useState(false);
  /** How many times that question was cancelled, each sending the focus
   *  back to the button that asked it. */
  const [trashKept, setTrashKept] = useState(0);
  /** How many times Check Folder has ended: what this Mac still needs is
   *  asked for again each time, as it may have taken something back. */
  const [checks, setChecks] = useState(0);
  /** Asks for the folder to be measured again, after a choice or a move. */
  const [measures, setMeasures] = useState(0);
  const measure = () => setMeasures((count) => count + 1);
  /** How many times Stop Using ended, and whether the last left no folder
   *  in use: each sends the focus to what the page then offers, as the
   *  question and its buttons are gone. */
  const [stops, setStops] = useState({ count: 0, none: false });
  const chooseButton = useRef<HTMLButtonElement>(null);
  const noFolderStatus = useRef<HTMLSpanElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const revealButton = useRef<HTMLButtonElement>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const usedBefore = useFolderUsedBefore();
  /** Whether the focus waits on Moving… for the old copy's Keep It, from
   *  Move Here until the move is over. */
  const waitingOnMove = useRef(false);
  /** The action that ended last, for the focus to go back where it was. */
  const [ended, setEnded] = useState<Ended | null>(null);
  /** How many times the screens for choosing a folder ended and the page
   *  then read how the folder stands, each a reason to look for the
   *  focus. */
  const [readAfterScreens, setReadAfterScreens] = useState(0);

  useEffect(() => {
    if (!api) return;
    let live = true;
    const load = () =>
      api.details().then(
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

  // Once the screens end, how the folder stands now, and its size. A page
  // drawn after they ended reads both as it first draws. What they said
  // as they closed ("Password set") is said for a while (see `news`), as
  // their screen has gone with its button; a page drawn later doesn't say
  // it again.
  const seenEnd = useRef(screensEnded);
  useEffect(() => {
    if (!api || seenEnd.current === screensEnded) return;
    seenEnd.current = screensEnded;
    if (screensSaid !== '') sayNews(screensSaid);
    let live = true;
    api.details().then(
      (now) => {
        if (!live) return;
        setView(now);
        setReadAfterScreens((count) => count + 1);
      },
      (failure: unknown) => live && setError(errorText(failure)),
    );
    setMeasures((count) => count + 1);
    return () => {
      live = false;
    };
  }, [api, screensEnded, screensSaid]);

  // The screens give the focus back to Choose Offlane Folder…, which opened them,
  // but a folder opened on them takes that button away with the part of
  // the page that had it: the focus then goes to the folder's first
  // button, Show in Finder, rather than dropping to the page. Where no
  // folder is in use still, it goes to Choose Offlane Folder…, or to the line
  // saying none is in use where that can't be pressed.
  const seenRead = useRef(readAfterScreens);
  useEffect(() => {
    if (seenRead.current === readAfterScreens) return;
    seenRead.current = readAfterScreens;
    if (!focusLost()) return;
    if (revealButton.current) {
      revealButton.current.focus();
      return;
    }
    const button = chooseButton.current;
    if (button && !button.disabled) button.focus();
    else noFolderStatus.current?.focus();
  }, [readAfterScreens]);

  // A button is off while its action runs, which takes the focus from it,
  // and from the person using the keys: once the action is over, the focus
  // goes back to it, where nothing else took it meanwhile. Keep It goes
  // with the old copy's row, so the focus goes to the folder's first
  // button instead. Move Here goes with its question as it is answered:
  // the focus waits on Moving… while the folder moves, then goes to Keep
  // It, the old copy's first button, as what to do with the old copy is
  // the next thing to decide. A move that failed sends it to Move…, to try
  // again, even where an earlier move's old copy is still offered. Stop
  // Using sends it on by itself, below.
  useEffect(() => {
    if (ended === null) return;
    const { which, from, failed } = ended;
    const waitedOnMove =
      which === 'moveHere' &&
      moveButton.current !== null &&
      document.activeElement === moveButton.current;
    if (!focusLost() && !waitedOnMove) return;
    if (!waitedOnMove && from instanceof HTMLElement && from.isConnected) {
      from.focus();
      if (!focusLost()) return;
    }
    const next =
      which === 'keep'
        ? [revealButton]
        : which === 'moveHere'
          ? failed
            ? [moveButton, revealButton]
            : [keepButton, moveButton, revealButton]
          : [];
    for (const button of next) {
      button.current?.focus();
      if (!focusLost()) break;
    }
    // Keep It had it, or the move failed: nothing more to wait for. A move
    // that goes on still has it on Moving…, below.
    if (which === 'moveHere' && (failed || focusedOn(keepButton))) {
      waitingOnMove.current = false;
    }
  }, [ended]);

  // A move that goes on after Move Here was answered is seen on a later
  // reading, with the old copy's Keep It: the focus goes there from
  // Moving…, where it waited. A move over with no old copy leaves it on
  // Move…, itself again.
  const oldCopy = view?.old ?? null;
  const moveOn = view?.moving != null;
  useEffect(() => {
    if (!waitingOnMove.current || moveOn) return;
    waitingOnMove.current = false;
    if (oldCopy !== null && (focusLost() || focusedOn(moveButton))) {
      keepButton.current?.focus();
    }
  }, [oldCopy, moveOn]);

  // Measured once there is a folder, and again when asked, not on every
  // poll, as measuring reads the whole disk's use.
  const inUse = view?.where != null;
  // A folder in use is noted, so that once it no longer is, the page says
  // no folder is in use rather than that none was chosen yet.
  useEffect(() => {
    if (inUse) noteFolderUsed();
  }, [inUse]);

  // Once Stop Using is done the page offers a folder again: the focus goes
  // to Choose Offlane Folder…, or to the line saying none is in use where that
  // button can't be pressed, rather than dropping to the page. One that
  // failed sends it back to Stop Using…, under what went wrong.
  const seenStop = useRef(stops.count);
  useEffect(() => {
    if (seenStop.current === stops.count) return;
    seenStop.current = stops.count;
    if (!stops.none) {
      stopButton.current?.focus();
      return;
    }
    const button = chooseButton.current;
    if (button && !button.disabled) button.focus();
    else noFolderStatus.current?.focus();
  }, [stops]);

  useEffect(() => {
    if (!api || !inUse) return;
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

  if (!api) return null;
  // Always drawn while the page is, even before how the folder stands is
  // read, so what is put in it is announced: a line first drawn with its
  // words in it is only text to VoiceOver.
  const newsStatus = (
    <p role="status" className="sr-only">
      {news?.words ?? ''}
    </p>
  );
  if (!view) {
    return (
      <>
        {newsStatus}
        {loadError ? (
          <p role="alert" className="px-1 text-[13px] text-brand-text">
            {loadError}
          </p>
        ) : null}
      </>
    );
  }

  /** Runs an action, showing it as busy, and takes in what it answers. */
  const act = async <T,>(
    which: string,
    action: () => Promise<T>,
    take: (answer: T) => void,
  ) => {
    setError('');
    setSaid('');
    setNews(null);
    setSaidBy(SAID_BY_BUTTON.has(which) ? which : null);
    const from = document.activeElement;
    let failed = false;
    setBusy(which);
    try {
      take(await action());
    } catch (failure) {
      failed = true;
      setError(errorText(failure));
    } finally {
      setBusy(null);
      setEnded({ which, from, failed });
    }
  };

  const tookDone = ({ view: now, said: words }: FolderDone) => {
    setView(now);
    setSaid(words ?? '');
  };

  /** Asks main how the folder stands now, after an action that answers
   *  only part of it. */
  const reload = () =>
    void api
      .details()
      .then(setView, (failure: unknown) => setError(errorText(failure)));

  const disabled = busy !== null;
  const old = view.old;
  // Asked only while the core still offers the old copy: one it no longer
  // does takes the question away with it.
  const trashQuestion = trashing && old !== null && (
    <Confirm
      action="Move to Trash"
      danger
      disabled={disabled}
      onConfirm={() => {
        setTrashing(false);
        // Main asks the core to put in the Trash the copy it kept, never
        // anything the page names.
        void act('trash', api.trashOld, tookDone);
      }}
      onCancel={() => {
        setTrashing(false);
        setTrashKept((count) => count + 1);
      }}
    >
      <p>{OLD_COPY_WORDS.ask}</p>
    </Confirm>
  );
  const question = asking && (
    <Confirm
      action="Move Here"
      disabled={disabled}
      onConfirm={() => {
        // The question goes as it is answered, so it can't be answered
        // twice; main moves the folder to the place it kept, not to
        // anything the page sends. The focus goes with it to Move…, which
        // says Moving… and keeps it while the folder moves.
        moveButton.current?.focus();
        waitingOnMove.current = true;
        setAsking(null);
        void act('moveHere', api.confirmMove, (answer) => {
          tookDone(answer);
          measure();
        });
      }}
      // Main keeps the place until the next move, which replaces it.
      onCancel={() => setAsking(null)}
    >
      {moveWords(asking).map((line) => (
        <p key={line} className="pt-1 first:pt-0">
          {line}
        </p>
      ))}
    </Confirm>
  );

  /** The page behind the screens: no folder yet, or the one in use. */
  const page = (): ReactNode => {
    if (view.where === null) {
      return (
        <>
          <NoFolder
            suggested={view.suggested}
            suggestedLeft={view.suggestedLeft}
            usedBefore={usedBefore}
            saveResults={view.saveResults}
            chooseRef={chooseButton}
            statusRef={noFolderStatus}
            // With no folder in use, only Stop Using's answer is said here,
            // and it says where results go now.
            resultsSaid={said !== '' && saidBy === 'stop'}
            disabled={disabled || choosing}
            onChoose={startFolderChoosing}
            footer={<Said error={error} said={said} />}
          />
          <WhatIsSaved view={view} size={undefined} />
        </>
      );
    }

    const moving = view.moving;
    // A folder in a state this app doesn't know is shown as one that needs
    // checking, which refuses as any state that writes nothing does.
    const resultsRefusal = resultsHereRefusal(view.state, moving !== null);
    // What the question before Stop Using says of results: where they go
    // back to, or that they keep saving where they are.
    const stopResults = stopResultsLine(view);
    // What came of the Results row's button, said in its own note.
    const resultsSaid = saidBy === 'results' &&
      (error !== '' || said !== '') && (
        <ResultsSaid error={error} said={said} />
      );
    const notes = [
      waitingWords(view.waiting),
      newerWords(view.newer, view.newerIn),
      damagedWords(view.damaged, view.damagedIn),
      missingWords(view.missingIn),
    ].filter(Boolean);

    return (
      <>
        <Section
          title={FOLDER_PLACE.name}
          anchor={FOLDER_PLACE.id}
          detail="Copy this folder to another Mac to have everything there"
          footer={
            <>
              {question}
              {trashQuestion}
              {saidBy === null && <Said error={error} said={said} />}
            </>
          }
        >
          <Row
            label={view.where}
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
              <ActionButton
                buttonRef={revealButton}
                busy={busy === 'reveal'}
                disabled={disabled}
                onClick={() => void act('reveal', api.reveal, () => {})}
                look={softButton}
              >
                Show in Finder
              </ActionButton>
              <ActionButton
                buttonRef={moveButton}
                // Busy while the place is chosen in macOS's dialog and
                // judged, and while the folder moves there after Move Here,
                // only then saying it moves. It keeps the focus meanwhile.
                busy={busy === 'move' || busy === 'moveHere' || moving !== null}
                busyWords={busy === 'move' ? 'Choosing…' : 'Moving…'}
                holdsFocus
                disabled={disabled || moving !== null}
                onClick={() => {
                  setAsking(null);
                  setTrashing(false);
                  void act('move', api.move, setAsking);
                }}
                look={softButton}
              >
                Move…
              </ActionButton>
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
              <ActionButton
                busy={busy === 'here'}
                disabled={disabled}
                onClick={() => void act('here', api.useHere, tookDone)}
                look={goButton}
              >
                Use It on This Mac
              </ActionButton>
            )}
          </Row>
          {old !== null && (
            <OldCopy
              old={old}
              // The core says no to either while the folder moves.
              disabled={disabled || moving !== null}
              trashing={busy === 'trash'}
              keeping={busy === 'keep'}
              keepRef={keepButton}
              cancelled={trashKept}
              onKeep={() => {
                setTrashing(false);
                void act('keep', api.keepOld, tookDone);
              }}
              onTrash={() => {
                setAsking(null);
                setTrashing(true);
              }}
            />
          )}
        </Section>

        <Password
          view={view}
          busy={busy === 'password'}
          disabled={disabled}
          news={news?.words}
          onBusy={(on) => setBusy(on ? 'password' : null)}
          onDone={(words) => {
            // Said for a while: the section's own words say a password
            // is set from then on, and the two read as one thing twice.
            sayNews(words);
            reload();
          }}
        />

        {view.results && (
          <Section title="Results">
            <Row
              label={view.results.place}
              note={
                <>
                  <span className="block">
                    {resultsPlaceWords(view.results.inFolder, view.saveResults)}
                  </span>
                  {!view.results.inFolder && resultsRefusal && (
                    <span className="block">{resultsRefusal}</span>
                  )}
                  {resultsSaid}
                </>
              }
            >
              {view.results.inFolder ? (
                <ActionButton
                  busy={busy === 'results'}
                  disabled={disabled}
                  onClick={() =>
                    void act(
                      'results',
                      // How the folder stands is asked again once a folder
                      // was chosen, so the row can say when nothing changed
                      // for results: the one in use, or another still
                      // inside the Offlane folder.
                      // Only the choice itself can fail here: a folder
                      // that was taken must never read as refused because
                      // the page couldn't be read again just then. The
                      // page is read again shortly in any case.
                      async () => ({
                        chose:
                          (await window.downloader.chooseDownloadDir()) !==
                          null,
                        now: await api.details().catch(() => null),
                      }),
                      ({ chose, now }) => {
                        if (now === null) return;
                        setView(now);
                        setSaid(resultsChosenWords(chose, now));
                      },
                    )
                  }
                  look={softButton}
                >
                  Keep Results Somewhere Else…
                </ActionButton>
              ) : (
                <ActionButton
                  busy={busy === 'results'}
                  disabled={disabled || resultsRefusal !== null}
                  onClick={() => void act('results', api.resultsHere, tookDone)}
                  look={softButton}
                >
                  Save in Offlane Folder
                </ActionButton>
              )}
            </Row>
          </Section>
        )}

        <WhatIsSaved view={view} size={size} />

        <Section
          title="Folder"
          footer={
            (stopping ||
              (saidBy === 'stop' && (error !== '' || said !== ''))) && (
              <>
                {stopping && (
                  <Confirm
                    action="Stop Using"
                    danger
                    disabled={disabled}
                    onConfirm={() => {
                      setStopping(false);
                      let none = false;
                      // `act` takes in any failure itself, so this runs once
                      // the page is no longer busy, whatever the answer.
                      void act('stop', api.stop, (done) => {
                        tookDone(done);
                        none = done.view.state === 'none';
                        // With no folder now, Home asks for one again, once:
                        // the card's answer, written when a folder was chosen
                        // from it, would otherwise keep it away for good.
                        if (none) showFolderCardAgain();
                      })
                        .then(() =>
                          setStops(({ count }) => ({ count: count + 1, none })),
                        )
                        .catch((failure: unknown) =>
                          setError(errorText(failure)),
                        );
                    }}
                    // The question goes, and with it the button that had
                    // the focus: it goes back to the button that asked it.
                    onCancel={() => {
                      setStopping(false);
                      stopButton.current?.focus();
                    }}
                  >
                    <p>{STOP_WORDS}</p>
                    {stopResults !== null && (
                      <p className="mt-1">{stopResults}</p>
                    )}
                  </Confirm>
                )}
                {saidBy === 'stop' && <SaidHere error={error} said={said} />}
              </>
            )
          }
        >
          <StillNeededRow
            disabled={disabled}
            folder={folderStandsKey(view)}
            checked={checks}
          />
          {/* The row is named for what it looks after, as its button already
              says Check Folder. Its answer is said right under it, within
              the row, so it reads as Check Folder's. */}
          <div className="flex flex-col gap-2">
            <Row
              label="Folder Health"
              note="Compares this Mac, the folder and the launcher’s lists, and puts right what it can."
            >
              <ActionButton
                busy={busy === 'check'}
                busyWords="Checking…"
                disabled={disabled || moving !== null}
                onClick={() =>
                  // What this Mac still needs is asked for again however
                  // the check ended.
                  void act('check', api.check, tookDone)
                    .then(() => setChecks((count) => count + 1))
                    .catch((failure: unknown) => setError(errorText(failure)))
                }
                look={softButton}
              >
                Check Folder
              </ActionButton>
            </Row>
            {saidBy === 'check' && (error !== '' || said !== '') && (
              <SaidHere error={error} said={said} />
            )}
          </div>
          <Row
            label="Stop Using This Folder"
            note="Offlane carries on with what this Mac has, and saves to no folder."
          >
            <ActionButton
              buttonRef={stopButton}
              busy={busy === 'stop'}
              busyWords="Stopping…"
              disabled={disabled || moving !== null}
              onClick={() => setStopping(true)}
              look={`${softButton} text-brand-text`}
            >
              Stop Using…
            </ActionButton>
          </Row>
        </Section>
      </>
    );
  };

  // The screens a first start shows, the folder then its password, are
  // drawn by the window, not here (see SettingsSteps.tsx), so this page
  // drawn afresh never takes them away.
  return (
    <>
      {newsStatus}
      {page()}
    </>
  );
}

/**
 * The old copy of a moved folder, left whole where it was: Keep It, which
 * stops offering it, or Move to Trash…, which asks first.
 */
export function OldCopy({
  old,
  disabled,
  trashing,
  keeping = false,
  keepRef,
  cancelled = 0,
  onKeep,
  onTrash,
}: {
  /** Where it is, as words. */
  old: string;
  disabled: boolean;
  /** Whether it is being put in the Trash now. */
  trashing: boolean;
  /** Whether Keep It's answer is awaited now. */
  keeping?: boolean;
  /** Keep It, for the page to send the focus to. */
  keepRef?: Ref<HTMLButtonElement>;
  /** How many times the question Move to Trash… asks was cancelled. */
  cancelled?: number;
  onKeep: () => void;
  onTrash: () => void;
}) {
  // The question goes as it is cancelled, and with it the button that had
  // the focus: the focus comes back to the button that asked it.
  const trashButton = useRef<HTMLButtonElement>(null);
  const seenCancel = useRef(cancelled);
  useEffect(() => {
    if (seenCancel.current === cancelled) return;
    seenCancel.current = cancelled;
    trashButton.current?.focus();
  }, [cancelled]);
  return (
    <Row label={`Old copy at ${old}`} note={OLD_COPY_WORDS.note}>
      <span className="flex shrink-0 items-center gap-1">
        <ActionButton
          buttonRef={keepRef}
          busy={keeping}
          disabled={disabled}
          onClick={onKeep}
          look={softButton}
        >
          Keep It
        </ActionButton>
        <ActionButton
          buttonRef={trashButton}
          busy={trashing}
          busyWords="Moving to Trash…"
          disabled={disabled}
          onClick={onTrash}
          look={`${softButton} text-brand-text`}
        >
          Move to Trash…
        </ActionButton>
      </span>
    </Row>
  );
}

/**
 * The page while no folder is in use: it says so, and that results still
 * go where Save Results says, to the Download Folder or beside the
 * original, where nothing under it says where they go already, then offers
 * the folder Offlane suggests, or the one Stop Using just let go of.
 */
export function NoFolder({
  suggested,
  suggestedLeft = false,
  usedBefore = false,
  saveResults = null,
  resultsSaid = false,
  chooseRef,
  statusRef,
  disabled,
  onChoose,
  footer,
}: {
  /** The folder Offlane suggests, as words. */
  suggested: string;
  /** Whether that is the folder Stop Using just let go of. */
  suggestedLeft?: boolean;
  /** Whether a folder was in use on this Mac before. */
  usedBefore?: boolean;
  /** Where Save Results puts results; null while that isn't known. */
  saveResults?: SaveResults;
  /** Whether what is said under the section says where results go now. */
  resultsSaid?: boolean;
  /** Choose Offlane Folder… and the line saying none is in use, for the page to
   *  send the focus to. */
  chooseRef?: Ref<HTMLButtonElement>;
  statusRef?: Ref<HTMLSpanElement>;
  disabled: boolean;
  onChoose: () => void;
  footer?: ReactNode;
}) {
  return (
    <Section
      title={FOLDER_PLACE.name}
      anchor={FOLDER_PLACE.id}
      intro={noFolderIntro(usedBefore, saveResults, resultsSaid)}
      footer={footer}
    >
      <Row
        label={
          // Focusable only from the page, never by Tab, for when Choose
          // Folder… can't take the focus.
          <span ref={statusRef} tabIndex={-1} className="outline-none">
            {NO_FOLDER_WORDS.status}
          </span>
        }
      />
      <Row
        label={suggested}
        note={suggestedLeft ? SUGGESTED_WORDS.left : SUGGESTED_WORDS.usual}
      >
        <button
          ref={chooseRef}
          type="button"
          disabled={disabled}
          onClick={onChoose}
          className={goButton}
        >
          {CHOOSE_FOLDER_WORDS}
        </button>
      </Row>
    </Section>
  );
}

/**
 * The folder's password: set one, so what is private is saved too; type
 * it, where this Mac doesn't have the folder's key; or a line saying what
 * it locks, with Change Password… to set a new one. A new one is set with
 * the current password, or without it where it was forgotten, as this Mac
 * keeps the folder's key. The fields are emptied once a password has gone
 * to main and been taken.
 */
export function Password({
  view,
  busy,
  disabled,
  news = '',
  onBusy,
  onDone,
}: {
  view: FolderDetailsView;
  /** A password's news ("Password set"), drawn for a while beside the
   *  section's heading: in the heading's own line, whose height is fixed,
   *  so nothing on the page moves as it comes or goes. */
  news?: string;
  /** Whether a password is being set or typed now. */
  busy: boolean;
  /** Whether anything on the page is under way, this included. */
  disabled: boolean;
  /** Marks the whole page busy, so nothing else starts meanwhile. */
  onBusy: (on: boolean) => void;
  /** Told what to say once a password is set or typed. */
  onDone: (said: string) => void;
}) {
  const api = window.offlaneFolder;
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [current, setCurrent] = useState('');
  const [error, setError] = useState('');
  /** Whether Change Password… was pressed, and whether the person said they
   *  forgot the current one. */
  const [changeAsked, setChangeAsked] = useState(false);
  const [forgot, setForgot] = useState(false);
  const setting = view.private === 'no-password';
  const typing = view.private === 'locked';
  // Only a folder whose key this Mac keeps has a password to change here.
  const changing = changeAsked && view.private === 'saved';
  const newOne = setting || changing;
  /** Why the button can't be pressed yet, said under it: off and grey with
   *  no reason, it reads as broken. */
  const waits = passwordWaits(password, newOne ? again : null);
  const waitsId = useId();
  const againField = useRef<HTMLInputElement>(null);
  const errorId = useId();
  /** The passwords typed differ: the second field is the one wrong, and
   *  is read with why. */
  const againWrong = error === PASSWORDS_DIFFER;

  const closeChange = () => {
    setChangeAsked(false);
    setForgot(false);
    setPassword('');
    setAgain('');
    setCurrent('');
    setError('');
  };
  // A poll that finds the folder otherwise puts the form away, and what was
  // typed in it goes too, so none of it turns up in another form, such as
  // the one that unlocks the folder, or when the form is opened again.
  if (changeAsked && view.private !== 'saved') closeChange();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Nothing starts while anything else on the page is under way.
    if (!api || disabled) return;
    setError('');
    const asked = changing
      ? passwordChangeOf({ password, again, current, forgot })
      : null;
    const wrong =
      asked !== null && 'problem' in asked
        ? asked.problem
        : setting
          ? newPasswordProblem(password, again)
          : null;
    if (wrong) {
      setError(wrong);
      // Typed differently, the second is the one to type again: it is
      // there to check the first, so what is in it is chosen to type over.
      if (wrong === PASSWORDS_DIFFER) {
        againField.current?.focus();
        againField.current?.select();
      }
      return;
    }
    onBusy(true);
    try {
      if (asked !== null && 'change' in asked) {
        // What the core notes of it, that a forgotten password opens
        // nothing, is in the form already: said after, under the folder's
        // own line, it read as if it were about the folder.
        await api.changePassword(asked.change);
        closeChange();
        onDone(PASSWORD_CHANGED_WORDS);
      } else if (setting) {
        await api.setPassword(password);
        onDone(PASSWORD_SET_WORDS);
      } else {
        const now = await api.unlock(password);
        // A password the folder doesn't take leaves it locked, and says so.
        if (now.private === 'locked') setError(now.privateWords);
        onDone('');
      }
      setPassword('');
      setAgain('');
      setCurrent('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      onBusy(false);
    }
  };

  return (
    <Section
      title="Password"
      detail={
        // Hidden from VoiceOver, which has the same words in the page's
        // status: read here too, they would be met twice. In the ink
        // that reads at 4.5:1 on the page, as it is news to be read, not
        // the fainter one a heading's aside is drawn in.
        news ? (
          <span aria-hidden="true" data-news className="text-ink-soft">
            {news}
          </span>
        ) : undefined
      }
      footer={<Said id={errorId} error={error} said="" />}
    >
      <Row
        label={
          view.private === 'saved'
            ? 'Password Set'
            : setting
              ? 'Set a Password'
              : typing
                ? 'Type Password'
                : // Not read yet: the core's words say so, and no form
                  // is offered until it is known which one is needed.
                  'Password Not Checked Yet'
        }
        note={
          <>
            <span className="block">{view.privateWords}</span>
            {newOne && <span className="block">{FORGOTTEN_PASSWORD_NOTE}</span>}
            {typing && <span className="block">{FORGOT_WORDS.elsewhere}</span>}
            {changing && forgot && (
              <span className="block">{FORGOT_WORDS.here}</span>
            )}
          </>
        }
      >
        {view.private === 'saved' && !changing && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setChangeAsked(true)}
            className={softButton}
          >
            Change Password…
          </button>
        )}
      </Row>
      {(setting || typing || changing) && (
        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            {changing && !forgot && (
              <input
                type="password"
                aria-label="Current password"
                placeholder="Current password"
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                className={fieldClass}
              />
            )}
            <input
              type="password"
              aria-label={newOne ? 'New password' : 'Password'}
              placeholder={newOne ? 'New password' : 'Password'}
              autoComplete={newOne ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={fieldClass}
            />
            {newOne && (
              <input
                ref={againField}
                type="password"
                aria-label="New password again"
                aria-invalid={againWrong || undefined}
                aria-describedby={againWrong ? errorId : undefined}
                placeholder="Again"
                autoComplete="new-password"
                value={again}
                onChange={(event) => setAgain(event.target.value)}
                className={fieldClass}
              />
            )}
            <button
              type="submit"
              disabled={disabled || waits !== null}
              // Said to be at work while it says Setting… or Unlocking…,
              // as the page's other busy buttons are.
              aria-busy={busy || undefined}
              aria-describedby={waits === null ? undefined : waitsId}
              className={goButton}
            >
              {busy
                ? newOne
                  ? 'Setting…'
                  : 'Unlocking…'
                : newOne
                  ? 'Set Password'
                  : 'Unlock'}
            </button>
          </div>
          {waits !== null && (
            <p id={waitsId} className="text-right text-xs text-ink-soft">
              {waits}
            </p>
          )}
          {changing && (
            <div className="flex justify-end gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setForgot(!forgot);
                  setCurrent('');
                  setError('');
                }}
                className={softButton}
              >
                {forgot ? 'I Know the Current One' : 'Forgot Password?'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={closeChange}
                className={softButton}
              >
                Cancel
              </button>
            </div>
          )}
        </form>
      )}
    </Section>
  );
}

/** What is saved to the folder, who can read it, what stays out until it
 *  is turned on, and what never goes in. */
export function WhatIsSaved({
  view,
  size,
}: {
  view: FolderDetailsView;
  /** Undefined while measuring, or with no folder; null if it couldn't
   *  be measured. */
  size: FolderSize | null | undefined;
}) {
  const sizeWords =
    view.where === null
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
      title={FOLDER_SAVED.name}
      anchor={FOLDER_SAVED.id}
      detail={sizeWords}
      footer={<p className="text-xs text-ink-soft">{PRIVACY_WORDS.stays}</p>}
    >
      <Row
        label="Readable"
        heading
        note={
          <>
            <span className="block">
              {listSentence(READABLE_PARTS.map((part) => PART_WORDS[part]))}
            </span>
            <span className="block">{PRIVACY_WORDS.readable}</span>
          </>
        }
      />
      <Row
        label="Locked"
        heading
        note={
          <>
            <span className="block">
              {listSentence(LOCKED_PARTS.map((part) => PART_WORDS[part]))}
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
        heading
        note={
          <>
            <span className="block">{listSentence(NOT_SAVED_UNLESS_ON)}</span>
            <span className="block">{PRIVACY_WORDS.unlessOn}</span>
          </>
        }
      />
      <Row
        label="Never Saved"
        heading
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
