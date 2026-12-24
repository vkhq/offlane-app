// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type {
  StillNeededPlace,
  StillNeededView,
} from '../../../shared/stillNeeded';
import {
  middleEllipsis,
  scriptsOffParts,
  stillNeededIntro,
  stillNeededWords,
} from '../../../shared/stillNeeded';
import { Row, softButton } from '../../components/settingsParts';
import { closeSettings, openSettings } from '../../settingsModal';
import { askKeysRow } from '../keys/askedRow';
import { KEYS_GROUP } from '../keys/group';
import { LAUNCHER_GROUP, LAUNCHER_SCRIPTS } from '../launcher/group';
import {
  anyBusy,
  anythingListed,
  busyWords,
  byKind,
  type CallerApi,
  callerApi,
  inTurn,
  loadMore,
  loadStillNeeded,
  oneAtATime,
  scriptsOffCount,
  STILL_NEEDED_LOOK_MS,
  STILL_NEEDED_POLL_MS,
  type StillNeededList,
} from './stillNeededTurns';
import {
  errorText,
  linkButton,
  primaryButton,
  Problem,
  quietButton,
  StepDialog,
} from './StepDialog';

// What this Mac still needs once an Offlane folder from another Mac is
// opened on it: what can't come in a folder, each with its button. The
// core works the list out again each time it is asked, so what was done
// drops off by itself. Nothing is done until a button is pressed; the page
// names the thing by its key alone, and main does what the core listed.
// The screen and Settings' row each ask as themselves, so one asking afresh
// never takes away the buttons the other shows.

/** The list's bridge for a new part of the page, where there is one. */
const bridgeFor = (name: string): CallerApi | null =>
  window.stillNeeded ? callerApi(window.stillNeeded, name) : null;

/**
 * Calls `read` each time there may be more to list: every little while
 * (STILL_NEEDED_LOOK_MS) while the page is shown, as nothing tells it when
 * a script is put in the scripts folder, and at once as the window comes
 * back to the front or the page is shown again. The timer stops while the
 * page is hidden, and for good once stopped. Returns what stops it.
 */
function askAgainOn(read: () => void): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const look = () => {
    timer ??= setInterval(read, STILL_NEEDED_LOOK_MS);
  };
  const rest = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const shown = () => {
    if (document.visibilityState === 'hidden') {
      rest();
      return;
    }
    look();
    read();
  };
  if (document.visibilityState !== 'hidden') look();
  window.addEventListener('focus', read);
  document.addEventListener('visibilitychange', shown);
  return () => {
    rest();
    window.removeEventListener('focus', read);
    document.removeEventListener('visibilitychange', shown);
  };
}

/** A file's name beside a button: kept on one line, never broken at a
 *  hyphen, and cut in its middle where it is long, as Finder cuts one. It
 *  is read whole, and shown whole under the pointer. */
function WholeName({ name }: { name: string }) {
  const shown = middleEllipsis(name);
  if (shown === name) return <span className="whitespace-nowrap">{name}</span>;
  return (
    <span title={name} className="whitespace-nowrap">
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}

/** One thing, its words and its button, or what is under way; and why its
 *  button couldn't do what it says, where it couldn't. */
function Thing({
  item,
  disabled,
  problem,
  onPress,
}: {
  item: StillNeededView;
  disabled: boolean;
  problem: string;
  onPress: (key: string) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1">
        <span
          id={`${id}-title`}
          className={`block text-[13px] font-medium ${item.kind === 'script' ? 'truncate' : 'wrap-break-word'}`}
        >
          {/* A script is named by its file, as often as not: kept whole. */}
          {item.kind === 'script' ? (
            <WholeName name={item.title} />
          ) : (
            item.title
          )}
        </span>
        <span className="block text-xs text-ink-soft">
          {item.detail}
          {item.size !== null && ` ${item.size}.`}
        </span>
        <Problem text={problem} />
      </span>
      {item.busy ? (
        <span className="shrink-0 text-xs text-ink-soft">
          {busyWords(item.kind)}
        </span>
      ) : (
        item.label !== '' && (
          <button
            type="button"
            disabled={disabled}
            aria-describedby={`${id}-title`}
            onClick={() => onPress(item.key)}
            className={quietButton}
          >
            {item.label}
          </button>
        )
      )}
    </li>
  );
}

/**
 * The list itself, as `list` holds it: each kind under its heading, and
 * how many there are. Drawn alone, so it can be tested without a window.
 */
export function NeedsList({
  list,
  disabled,
  problems = {},
  onPress,
  onScripts,
}: {
  list: StillNeededList;
  disabled: boolean;
  /** Why a thing's button couldn't do what it says, by its key. */
  problems?: Readonly<Record<string, string>>;
  onPress: (key: string) => void;
  /** Takes the person to where Script Commands are turned on. */
  onScripts: () => void;
}) {
  const id = useId();
  return (
    <>
      <p role="status" className="text-xs text-ink-soft">
        {stillNeededWords(list.total, scriptsOffCount(list))}
      </p>
      {byKind(list.items).map(({ kind, heading, items }) => (
        <section key={kind} aria-labelledby={`${id}-${kind}`} className="mt-1">
          <h2 id={`${id}-${kind}`} className="text-[13px] font-semibold">
            {heading}
          </h2>
          <ul className="flex flex-col divide-y divide-rule">
            {items.map((item) => (
              <Thing
                key={item.key}
                item={item}
                disabled={disabled}
                problem={
                  Object.hasOwn(problems, item.key) ? problems[item.key] : ''
                }
                onPress={onPress}
              />
            ))}
          </ul>
        </section>
      ))}
      {list.scriptsOff && list.scriptsOff.length > 0 && (
        // Its button only takes the person to the setting: turning Script
        // Commands on is their own choice, made in Settings › Launcher.
        <section aria-labelledby={`${id}-scripts-off`} className="mt-1">
          <h2 id={`${id}-scripts-off`} className="text-[13px] font-semibold">
            Scripts That Stay Off
          </h2>
          <div className="flex items-center gap-3 py-1.5">
            <p
              id={`${id}-scripts-off-words`}
              className="min-w-0 flex-1 text-xs text-ink-soft wrap-break-word"
            >
              {scriptsOffParts(list.scriptsOff).map((part, at) =>
                typeof part === 'string' ? (
                  part
                ) : (
                  <WholeName key={at} name={part.name} />
                ),
              )}
            </p>
            <button
              type="button"
              disabled={disabled}
              aria-describedby={`${id}-scripts-off-words`}
              onClick={onScripts}
              className={quietButton}
            >
              Turn On Script Commands
            </button>
          </div>
        </section>
      )}
    </>
  );
}

/**
 * The screen: the list, asked for as it opens, as the window comes back to
 * the front and after each press, every little while as it stays shown,
 * and more often while something on it is under way. `first` is the list where it was already asked for,
 * with `api`, the bridge it was asked with. `onGo` takes the person to the
 * page's own place a button names, and `onScripts` to where Script
 * Commands are turned on; `onDone` closes the screen, as Done and Escape
 * do. A thing shown in the launcher leaves the screen as it is.
 */
export function StillNeededScreen({
  first = null,
  api = null,
  onGo,
  onScripts,
  onDone,
}: {
  first?: StillNeededList | null;
  api?: CallerApi | null;
  /** `item` is the launcher item a button names, for Keys and Names. */
  onGo: (place: StillNeededPlace, item?: string) => void;
  onScripts: () => void;
  onDone: () => void;
}) {
  const [list, setList] = useState<StillNeededList | null>(first);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  /** Why a thing's button couldn't do what it says, by its key: said in
   *  its own row. */
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [bridge] = useState(() => api ?? bridgeFor('screen'));
  /** Its readings and presses, a press only once the list is read. */
  const [turn] = useState(() => (bridge ? inTurn(bridge) : null));
  /** How many things are shown, so asking again keeps them all. */
  const shown = useRef(first?.items.length ?? 0);
  shown.current = list?.items.length ?? shown.current;

  /** Whether the screen is still there, for a press answered after it was
   *  closed: that one takes the person nowhere. */
  const there = useRef(true);
  useEffect(() => {
    there.current = true;
    return () => void (there.current = false);
  }, []);

  const refresh = useRef(async () => {});
  refresh.current = async () => {
    if (!turn) return;
    try {
      setList(await turn.load(shown.current));
    } catch (error) {
      setProblem(errorText(error));
    }
  };

  useEffect(() => {
    if (first === null) void refresh.current();
    return askAgainOn(oneAtATime(() => refresh.current()));
    // Asked as the screen opens; `first` is only where it starts.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const waiting = anyBusy(list);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(
      () => void refresh.current(),
      STILL_NEEDED_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [waiting]);

  /** Sets or clears what is said in `key`'s row. */
  const sayIn = (key: string, text: string) =>
    setProblems((was) => {
      const { [key]: _gone, ...rest } = was;
      return text === '' ? rest : { ...rest, [key]: text };
    });

  const press = async (key: string) => {
    if (!turn || busy) return;
    setBusy(true);
    setProblem('');
    sayIn(key, '');
    try {
      const { go, item } = await turn.press(key);
      if (go !== null && go !== 'launcher') {
        if (there.current) onGo(go, item);
        return;
      }
      await refresh.current();
    } catch (error) {
      sayIn(key, errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const more = async () => {
    if (!bridge || !list || busy) return;
    setBusy(true);
    setProblem('');
    try {
      setList(await loadMore(bridge, list));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StepDialog
      title="What This Mac Still Needs"
      // Once the list is counted, its count says what can't come in a
      // folder: the first sentence would say it twice.
      text={stillNeededIntro(list !== null)}
      onEscape={onDone}
      footer={
        <>
          {list?.next != null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void more()}
              className={`${linkButton} mr-auto`}
            >
              Show More
            </button>
          )}
          <span className="flex-1" />
          <button
            type="button"
            // The focus starts on Done, which only closes the screen: never
            // on a button that downloads or opens something.
            autoFocus
            onClick={onDone}
            className={primaryButton}
          >
            Done
          </button>
        </>
      }
    >
      {list === null ? (
        <p className="text-xs text-ink-soft">Looking…</p>
      ) : (
        <NeedsList
          list={list}
          disabled={busy}
          problems={problems}
          onPress={(key) => void press(key)}
          onScripts={onScripts}
        />
      )}
      <Problem text={problem} />
    </StepDialog>
  );
}

/**
 * The screen in the main window, where it takes the person to the Recipes
 * page, to Settings › Keys and Names, or to Script Commands in Settings ›
 * Launcher, and closes as it goes. `onDone` is told whether the person
 * stays on the page that opened it, as after Done and Escape, rather than
 * going on to the place a button named.
 */
export function StillNeededDialog({
  first = null,
  api = null,
  onDone,
}: {
  first?: StillNeededList | null;
  api?: CallerApi | null;
  onDone: (stays: boolean) => void;
}) {
  const navigate = useNavigate();
  const go = (place: StillNeededPlace, item?: string) => {
    onDone(false);
    if (place === 'keys') {
      // At the item's row, where main named one.
      askKeysRow(item);
      openSettings(KEYS_GROUP);
      return;
    }
    closeSettings();
    navigate('/recipes');
  };
  const scripts = () => {
    onDone(false);
    openSettings(LAUNCHER_GROUP, LAUNCHER_SCRIPTS.id);
  };
  return (
    <StillNeededScreen
      first={first}
      api={api}
      onGo={go}
      onScripts={scripts}
      onDone={() => onDone(true)}
    />
  );
}

/**
 * Settings › Offlane Folder's row for the list: how many things this Mac
 * still needs, asked as the page shows, every little while as it stays
 * shown, as the window comes back, as how
 * the folder stands changes (`folder`), as while a folder just opened is
 * still being taken in, and as Check Folder ends (`checked`), which may
 * have taken something back; and Show List…, which opens the screen.
 * Nothing where the list can't be had.
 */
export function StillNeededRow({
  disabled,
  folder = '',
  checked = 0,
}: {
  disabled: boolean;
  /** How the folder stands, in short (`folderStandsKey`): the list is
   *  asked for again each time it changes. */
  folder?: string;
  /** How many times Check Folder has ended: the list is asked for again
   *  each time. */
  checked?: number;
}) {
  const [bridge] = useState(() => bridgeFor('row'));
  const [list, setList] = useState<StillNeededList | null>(null);
  const [showing, setShowing] = useState(false);
  const [reads, setReads] = useState(0);
  /** How many times the screen was closed with the person staying here. */
  const [closed, setClosed] = useState(0);
  const showButton = useRef<HTMLButtonElement>(null);
  const rowLine = useRef<HTMLSpanElement>(null);
  /** Whether the list read as the screen closed is still to come. */
  const closing = useRef(false);

  // The screen goes as Done closes it, and the focus with it: it comes back
  // to Show List…, which opened it, rather than dropping to the page. One
  // that took the person elsewhere leaves the focus to that place.
  const seenClosed = useRef(closed);
  useEffect(() => {
    if (seenClosed.current === closed) return;
    seenClosed.current = closed;
    closing.current = true;
    showButton.current?.focus();
  }, [closed]);

  // What was done on the screen may leave nothing to show, which turns
  // Show List… off as the list is read again and takes the focus from it:
  // it goes to the row's line then, which says so, rather than to the page.
  useEffect(() => {
    if (!closing.current || list === null) return;
    closing.current = false;
    const button = showButton.current;
    if (button === null || !button.disabled) return;
    const at = document.activeElement;
    if (at === button || at === null || at === document.body) {
      rowLine.current?.focus();
    }
  }, [list]);

  useEffect(() => {
    if (!bridge) return;
    let live = true;
    const read = () =>
      loadStillNeeded(bridge, 0).then(
        (now) => live && setList(now),
        // Asked again as the window comes back; the row keeps what it had.
        () => {},
      );
    void read();
    const stop = askAgainOn(oneAtATime(read));
    return () => {
      live = false;
      stop();
    };
    // `folder` and `checked` are only reasons to ask again: the core works
    // the list out from the folder itself.
  }, [bridge, reads, folder, checked]);

  if (!bridge || list === null) return null;
  return (
    <>
      <Row
        label="What This Mac Still Needs"
        note={
          <span ref={rowLine} tabIndex={-1} className="outline-none">
            {stillNeededWords(list.total, scriptsOffCount(list))}
          </span>
        }
      >
        <button
          ref={showButton}
          type="button"
          disabled={disabled || !anythingListed(list)}
          onClick={() => setShowing(true)}
          className={softButton}
        >
          Show List…
        </button>
      </Row>
      {showing && (
        <StillNeededDialog
          onDone={(stays) => {
            setShowing(false);
            setReads((count) => count + 1);
            if (stays) setClosed((count) => count + 1);
          }}
        />
      )}
    </>
  );
}
