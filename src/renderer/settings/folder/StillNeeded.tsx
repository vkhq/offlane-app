// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  anythingNeeded,
  scriptsOffWords,
  type StillNeededPlace,
  type StillNeededView,
  stillNeededWords,
} from '../../../shared/stillNeeded';
import { Row, softButton } from '../../components/settingsParts';
import { closeSettings, openSettings } from '../../settingsModal';
import { askKeysRow } from '../keys/askedRow';
import { KEYS_GROUP } from '../keys/group';
import { LAUNCHER_GROUP, LAUNCHER_SCRIPTS } from '../launcher/group';
import {
  anyBusy,
  busyWords,
  byKind,
  type CallerApi,
  callerApi,
  inTurn,
  loadMore,
  loadStillNeeded,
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
          className="block text-[13px] font-medium wrap-break-word"
        >
          {item.title}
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
 * The folder's scripts, while script commands are off on this Mac: none of
 * them is listed to approve, so how many there are is said here, with the
 * way to Settings › Launcher's Script Commands, where they are turned on.
 */
function ScriptsOff({ count }: { count: number }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-heading`} className="mt-1">
      <h2 id={`${id}-heading`} className="text-[13px] font-semibold">
        Scripts That Stay Off
      </h2>
      <p className="flex items-center gap-3 py-1.5">
        <span
          id={`${id}-words`}
          className="min-w-0 flex-1 text-xs text-ink-soft"
        >
          {scriptsOffWords(count)}
        </span>
        <button
          type="button"
          aria-describedby={`${id}-words`}
          onClick={() => openSettings(LAUNCHER_GROUP, LAUNCHER_SCRIPTS.id)}
          className={quietButton}
        >
          Show Script Commands
        </button>
      </p>
    </section>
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
}: {
  list: StillNeededList;
  disabled: boolean;
  /** Why a thing's button couldn't do what it says, by its key. */
  problems?: Readonly<Record<string, string>>;
  onPress: (key: string) => void;
}) {
  const id = useId();
  return (
    <>
      <p role="status" className="text-xs text-ink-soft">
        {stillNeededWords(list.total, list.scriptsOff)}
      </p>
      {list.scriptsOff > 0 && <ScriptsOff count={list.scriptsOff} />}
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
    </>
  );
}

/**
 * The screen: the list, asked for as it opens, as the window comes back to
 * the front and after each press, and every little while while something
 * on it is under way. `first` is the list where it was already asked for,
 * with `api`, the bridge it was asked with. `onGo` takes the person to the
 * page's own place a button names; `onDone` closes the screen, as Done and
 * Escape do. A thing shown in the launcher leaves the screen as it is.
 */
export function StillNeededScreen({
  first = null,
  api = null,
  onGo,
  onDone,
}: {
  first?: StillNeededList | null;
  api?: CallerApi | null;
  /** `item` is the launcher item a button names, for Keys and Names. */
  onGo: (place: StillNeededPlace, item?: string) => void;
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
    const again = () => void refresh.current();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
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
        onGo(go, item);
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
      text="Some things can’t come in a folder. Nothing here is done until you press its button, and what’s done drops off the list."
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
        />
      )}
      <Problem text={problem} />
    </StepDialog>
  );
}

/**
 * The screen in the main window, where it takes the person to the Recipes
 * page, or to Settings › Keys and Names, and closes as it goes.
 */
export function StillNeededDialog({
  first = null,
  api = null,
  onDone,
}: {
  first?: StillNeededList | null;
  api?: CallerApi | null;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const go = (place: StillNeededPlace, item?: string) => {
    onDone();
    if (place === 'keys') {
      // At the item's row, where main named one.
      askKeysRow(item);
      openSettings(KEYS_GROUP);
      return;
    }
    closeSettings();
    navigate('/recipes');
  };
  return (
    <StillNeededScreen first={first} api={api} onGo={go} onDone={onDone} />
  );
}

/**
 * Settings › Offlane Folder's row for the list: how many things this Mac
 * still needs, asked as the page shows and as the window comes back, and
 * Show List…, which opens the screen. Nothing where the list can't be had.
 */
export function StillNeededRow({ disabled }: { disabled: boolean }) {
  const [bridge] = useState(() => bridgeFor('row'));
  const [list, setList] = useState<StillNeededList | null>(null);
  const [showing, setShowing] = useState(false);
  const [reads, setReads] = useState(0);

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
    window.addEventListener('focus', read);
    return () => {
      live = false;
      window.removeEventListener('focus', read);
    };
  }, [bridge, reads]);

  if (!bridge || list === null) return null;
  return (
    <>
      <Row
        label="What This Mac Still Needs"
        note={stillNeededWords(list.total, list.scriptsOff)}
      >
        <button
          type="button"
          disabled={disabled || !anythingNeeded(list)}
          onClick={() => setShowing(true)}
          className={softButton}
        >
          Show List…
        </button>
      </Row>
      {showing && (
        <StillNeededDialog
          onDone={() => {
            setShowing(false);
            setReads((count) => count + 1);
          }}
        />
      )}
    </>
  );
}
