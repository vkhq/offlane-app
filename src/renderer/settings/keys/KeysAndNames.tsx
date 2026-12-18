import { useCallback, useEffect, useRef, useState } from 'react';

import { formatAccelerator } from 'offlane-core/shared/launcher/hotkey';
import type {
  KeysChanged,
  KeysPage,
  KeysRow,
} from 'offlane-core/shared/launcher/keysPage';
import {
  aliasChange,
  errorLines,
  type KeysChange,
  keysSections,
  offNote,
  problemLines,
  recordedKey,
  recordingNote,
  removal,
  suggestionButton,
  wholeKeysPage,
} from '../../../shared/launcher/keysPage';
import { Row, Section, softButton } from '../../components/settingsParts';
import { takeKeysRow } from './askedRow';

// Settings › Keys and Names: every short name and hotkey in the launcher,
// by kind, each changed or removed in its row. The core says what is wrong
// with each (macOS has the keys, or another row has the same) and offers
// hotkeys for what is used most and has none; the page only draws that.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** What the core couldn't do of the last change, and for which row. */
type Refused = { itemId: string; lines: string[] };

export function KeysAndNames() {
  const api = window.launcherKeys;
  const hotkeys = window.launcherSettings;
  const [page, setPage] = useState<KeysPage | null>(null);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [recording, setRecording] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Recording suspends every hotkey; this makes sure it ends if the window
  // closes mid-recording.
  const recordingRef = useRef(false);
  // Only the newest answer is drawn: one that was asked for before a
  // change and comes back after it would show the row as it was.
  const asked = useRef(0);
  /** Each row's hotkey button, by its item, to show one asked for. */
  const hotkeyButtons = useRef(new Map<string, HTMLButtonElement>());

  /** Draws the page from its first part, once the rest of it is read. */
  const show = useCallback(
    async (first: Promise<KeysPage>) => {
      if (!api) return;
      const mine = (asked.current += 1);
      try {
        const whole = await wholeKeysPage(await first, (from) => api.get(from));
        if (mine === asked.current) setPage(whole);
      } catch (failure) {
        if (mine === asked.current) setError(errorText(failure));
      }
    },
    [api],
  );

  useEffect(() => {
    if (!api) return undefined;
    const load = () => void show(api.get());
    load();
    // Back from the launcher, where ⌘K may have changed one.
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('focus', load);
      if (recordingRef.current) void hotkeys?.stopRecording();
    };
  }, [api, hotkeys, show]);

  // Opened for one item, from what this Mac still needs: its row is
  // brought into view, with the focus on its hotkey's button, so the
  // person can press it and type the new keys.
  useEffect(() => {
    if (!page) return;
    const itemId = takeKeysRow(page.rows);
    if (itemId === null) return;
    const button = hotkeyButtons.current.get(itemId);
    button?.scrollIntoView?.({ block: 'center' });
    button?.focus();
  }, [page]);

  if (!api || !page) {
    return error ? (
      <p role="alert" className="px-1 text-xs text-red-600">
        {error}
      </p>
    ) : null;
  }

  const change = (itemId: string, asking: KeysChange) => {
    setError('');
    setRefused(null);
    const answer = api.set(itemId, asking);
    answer.then(
      ({ errors }: KeysChanged) => {
        const lines = errorLines(errors);
        if (lines.length > 0) setRefused({ itemId, lines });
      },
      // Said by `show`, which waits on the same answer.
      () => undefined,
    );
    void show(answer.then((changed) => changed.page));
  };

  const startRecording = async (itemId: string) => {
    setError('');
    setRefused(null);
    recordingRef.current = true;
    setRecording(itemId);
    await hotkeys?.startRecording();
  };

  const stopRecording = async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(null);
    await hotkeys?.stopRecording();
  };

  const suggestions = page.suggestions ?? [];
  // A change refused for something with no row yet, as an offered hotkey
  // is, is said under the page instead.
  const unplaced =
    refused && !page.rows.some((row) => row.itemId === refused.itemId)
      ? refused.lines.join(' ')
      : '';

  return (
    <>
      {suggestions.length > 0 && (
        <Section
          title="Suggested Hotkeys"
          detail="For what you use most in the launcher."
        >
          {suggestions.map((suggestion) => (
            <Row key={suggestion.itemId} label={suggestion.title}>
              <button
                type="button"
                aria-label={`${suggestionButton(suggestion)} for ${suggestion.title}`}
                onClick={() =>
                  change(suggestion.itemId, { hotkey: suggestion.hotkey })
                }
                className={softButton}
              >
                {suggestionButton(suggestion)}
              </button>
            </Row>
          ))}
        </Section>
      )}
      {keysSections(page.rows).map((section) => (
        <Section key={section.kind} title={section.title}>
          {section.rows.map((row) => (
            <KeysRowLine
              key={row.itemId}
              row={row}
              refused={refused?.itemId === row.itemId ? refused.lines : []}
              recording={recording === row.itemId}
              hotkeyRef={(button) => {
                if (button) hotkeyButtons.current.set(row.itemId, button);
                else hotkeyButtons.current.delete(row.itemId);
              }}
              onChange={(asking) => change(row.itemId, asking)}
              onRecord={() =>
                void (
                  recording === row.itemId
                    ? stopRecording()
                    : startRecording(row.itemId)
                ).catch((failure) => setError(errorText(failure)))
              }
              onStop={() =>
                stopRecording().catch((failure) => setError(errorText(failure)))
              }
            />
          ))}
        </Section>
      ))}
      <p className="px-1 text-xs text-ink-faint">
        In the launcher, press ⌘K on an app, tool, command, setting or quicklink
        and choose Set Alias or Set Hotkey to give it a short name or a hotkey.
        {!page.systemKnown &&
          ' The shortcuts macOS keeps for itself couldn’t be read, so hotkeys aren’t checked against them.'}
      </p>
      {(error || unplaced) && (
        <p role="alert" className="px-1 text-xs text-red-600">
          {error || unplaced}
        </p>
      )}
    </>
  );
}

/** One item: its name, what is wrong with it, then its short name, its
 *  hotkey and Remove. */
function KeysRowLine({
  row,
  refused,
  recording,
  hotkeyRef,
  onChange,
  onRecord,
  onStop,
}: {
  row: KeysRow;
  refused: string[];
  recording: boolean;
  /** Told its hotkey's button, where it has one. */
  hotkeyRef: (button: HTMLButtonElement | null) => void;
  onChange: (change: KeysChange) => void;
  onRecord: () => void;
  /** Ends recording; settled once every hotkey works again. */
  onStop: () => Promise<void>;
}) {
  // The launcher's own hotkey can be changed, never taken away.
  const mayClear = row.can.remove && row.hotkey !== undefined;
  const wrong = [...refused, ...problemLines(row)];
  const off = offNote(row);
  const all = removal(row);
  const hotkey = row.hotkey ? formatAccelerator(row.hotkey) : '';

  return (
    <Row
      label={row.title}
      note={
        recording ? (
          recordingNote(mayClear)
        ) : wrong.length > 0 || off ? (
          <>
            {wrong.length > 0 && (
              <span role="alert" className="block text-red-600">
                {wrong.join(' ')}
              </span>
            )}
            {off && <span className="block">{off}</span>}
          </>
        ) : undefined
      }
    >
      {row.can.alias ? (
        <AliasField row={row} onChange={onChange} />
      ) : (
        row.alias && (
          <span className="rounded-md bg-group px-2 py-0.5 text-xs text-ink-soft">
            {row.alias}
          </span>
        )
      )}
      {row.can.hotkey ? (
        <button
          ref={hotkeyRef}
          type="button"
          aria-label={
            hotkey
              ? `Hotkey of ${row.title}: ${hotkey}`
              : `Set a hotkey for ${row.title}`
          }
          onClick={onRecord}
          onBlur={() => void onStop()}
          onKeyDown={(event) => {
            if (!recording) return;
            event.preventDefault();
            event.stopPropagation();
            const pressed = recordedKey(event, mayClear);
            if (pressed.kind === 'wait') return; // still holding modifiers
            void onStop().then(() => {
              if (pressed.kind === 'clear') onChange({ hotkey: null });
              if (pressed.kind === 'hotkey') {
                onChange({ hotkey: pressed.accelerator });
              }
            });
          }}
          className={`min-w-24 rounded-lg px-3 py-1 text-center font-sans text-[13px] font-medium ${
            recording
              ? 'bg-canvas text-ink-soft ring-2 ring-accent'
              : hotkey
                ? 'bg-group text-ink'
                : 'bg-group text-ink-faint'
          }`}
        >
          {recording ? 'Press keys…' : hotkey || 'Hotkey'}
        </button>
      ) : (
        hotkey && (
          // A setting macOS no longer has keeps its hotkey, which can't work,
          // so it is drawn in the soft colour with its note.
          <span
            className={`rounded-md bg-group px-2 py-0.5 text-xs ${
              row.missing ? 'text-ink-soft' : 'text-ink'
            }`}
          >
            {hotkey}
          </span>
        )
      )}
      {all && (
        <button
          type="button"
          aria-label={`Remove the short name and hotkey of ${row.title}`}
          onClick={() => onChange(all)}
          className={softButton}
        >
          Remove
        </button>
      )}
    </Row>
  );
}

/** A row's short name, saved on Return or when it loses focus, so a
 *  half-typed one isn't refused on every key. */
function AliasField({
  row,
  onChange,
}: {
  row: KeysRow;
  onChange: (change: KeysChange) => void;
}) {
  const kept = row.alias ?? '';
  const [draft, setDraft] = useState(kept);
  // What the core kept replaces what was typed, a refused name too.
  useEffect(() => setDraft(kept), [kept, row]);

  const save = () => {
    const asking = aliasChange(row, draft);
    if (asking) onChange(asking);
    else setDraft(kept);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onBlur={save}
    >
      <input
        type="text"
        aria-label={`Short name of ${row.title}`}
        value={draft}
        placeholder="Short Name"
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        className="h-7 w-32 rounded-lg bg-group px-2.5 text-right text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50"
      />
    </form>
  );
}
