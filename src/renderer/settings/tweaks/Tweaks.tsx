import { useCallback, useEffect, useRef, useState } from 'react';

import { acceleratorFromKey } from 'offlane-core/shared/launcher/hotkey';
import type {
  TweakChange,
  TweakNeed,
  TweakRow,
} from 'offlane-core/shared/tweaks/types';
import {
  hotkeyWords,
  isAppList,
  listItems,
  macosWords,
  needsWords,
  optionChange,
  optionNote,
  optionProblem,
  optionValue,
  PRIVATE_API_NOTE,
  settingsNeed,
  type ShownOption,
  shownOptions,
  switchChange,
  tweakSections,
  tweakStatus,
  withItem,
  withoutItem,
} from '../../../shared/tweaks';
import { Select } from '../../components/LauncherSettings';
import {
  Row,
  Section,
  softButton,
  Switch,
} from '../../components/settingsParts';
import { tweaksAnchor } from '../searchGroups';

// Settings › Tweaks: the switches that change how the whole Mac behaves,
// each off until the person turns it on, grouped as the core groups them.
// Each row says what the tweak needs from macOS and whether it is allowed,
// the oldest macOS it runs on and whether it uses a part of macOS Apple
// doesn't publish, and, once on, what it is waiting for, with Open System
// Settings. The core keeps them and asks macOS for a permission as one is
// turned on; the pane only draws what it says, and asks again whenever the
// core says the list changed or the window comes back to the front (a
// permission may have been allowed in System Settings meanwhile). A setting
// that lists apps, such as where Typed Expansions is off, takes apps chosen
// with Add App… rather than typed bundle ids, and a shortcut, such as the
// one a Button Mapper button presses, is recorded as it is pressed.

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function Tweaks() {
  const api = window.tweaks;
  const [rows, setRows] = useState<TweakRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest list is kept: an older answer arriving late would put
  // back what a change just replaced.
  const asked = useRef(0);

  const refresh = useCallback(() => {
    const ask = ++asked.current;
    api
      .list()
      .then((list) => {
        if (ask !== asked.current) return;
        setRows(list);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (ask === asked.current) setError(errorText(failure));
      });
  }, [api]);

  useEffect(() => {
    refresh();
    const stop = api.onChanged(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, [api, refresh]);

  const change = useCallback(
    (next: TweakChange) => {
      // A list asked for before this change must not overwrite its answer.
      asked.current++;
      api
        .set(next)
        .then((row) => {
          setRows((now) =>
            now ? now.map((each) => (each.id === row.id ? row : each)) : now,
          );
          setError(null);
        })
        .catch((failure: unknown) => setError(errorText(failure)));
    },
    [api],
  );

  const openSettings = useCallback(
    (need: TweakNeed) => {
      api.openSettings(need).catch((failure: unknown) => {
        setError(errorText(failure));
      });
    },
    [api],
  );

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[13px] text-ink-soft">
        Small switches that change how your Mac behaves. Each is off until you
        turn it on, and macOS is asked for what one needs only then.
      </p>
      {error && (
        <p role="alert" className="text-xs text-brand-text">
          {error}
        </p>
      )}
      {rows === null
        ? !error && <p className="text-xs text-ink-faint">Loading…</p>
        : tweakSections(rows).map((section) => (
            <Section
              key={section.group}
              title={section.title}
              anchor={tweaksAnchor(section.group)}
            >
              {section.rows.map((row) => (
                <TweakRowView
                  key={row.id}
                  row={row}
                  onChange={change}
                  onOpenSettings={openSettings}
                />
              ))}
            </Section>
          ))}
    </div>
  );
}

/** One tweak: its switch and what it says, then its settings. */
function TweakRowView({
  row,
  onChange,
  onOpenSettings,
}: {
  row: TweakRow;
  onChange: (change: TweakChange) => void;
  onOpenSettings: (need: TweakNeed) => void;
}) {
  const status = tweakStatus(row);
  const need = settingsNeed(row);
  const lines = [
    needsWords(row),
    macosWords(row),
    row.privateApi ? PRIVATE_API_NOTE : null,
  ].filter((line): line is string => line !== null);
  const options = shownOptions(row);
  return (
    <div className="flex flex-col gap-2">
      <Row
        label={row.title}
        note={
          <>
            <span className="block">{row.detail}</span>
            {lines.map((line) => (
              <span key={line} className="block text-ink-faint">
                {line}
              </span>
            ))}
            {status && (
              <span
                role={status.wrong ? 'alert' : undefined}
                className={`block ${status.wrong ? 'text-danger' : ''}`}
              >
                {status.text}
              </span>
            )}
          </>
        }
      >
        {need && (
          <button
            type="button"
            onClick={() => onOpenSettings(need)}
            className={softButton}
          >
            Open System Settings
          </button>
        )}
        <Switch
          label={row.title}
          checked={row.on}
          onChange={(on) => onChange(switchChange(row, on))}
        />
      </Row>
      {options.length > 0 && (
        <div className="flex flex-col gap-2 border-l border-rule pl-3">
          {options.map((field) => (
            <OptionView
              key={field.id}
              row={row}
              field={field}
              onChange={onChange}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** One of a tweak's settings, saved as it is changed: a choice or a switch
 *  at once, typed text as the field is left or ↵ is pressed. Settings the
 *  core would refuse are said so here and not sent. */
function OptionView({
  row,
  field,
  onChange,
}: {
  row: TweakRow;
  field: ShownOption;
  onChange: (change: TweakChange) => void;
}) {
  const value = optionValue(row, field);
  const [problem, setProblem] = useState<string | null>(null);
  const save = (next: string | boolean) => {
    if (next === value) return setProblem(null);
    const why = optionProblem(row, field.id, next);
    setProblem(why);
    if (!why) onChange(optionChange(row, field.id, next));
  };
  const appList = isAppList(row, field);
  const note = optionNote(row, field);
  return (
    <div className="flex flex-col gap-1">
      <Row label={field.label} note={note}>
        {field.kind === 'checkbox' ? (
          <Switch
            label={field.label}
            checked={value === true}
            onChange={save}
          />
        ) : field.kind === 'dropdown' ? (
          <Select
            label={field.label}
            value={String(value)}
            options={field.options}
            onChange={save}
          />
        ) : field.kind === 'hotkey' ? (
          <HotkeyOption
            label={field.label}
            value={String(value)}
            onSave={save}
          />
        ) : appList ? (
          <AppListOption
            label={field.label}
            value={String(value)}
            onSave={save}
            onProblem={setProblem}
          />
        ) : (
          <TextOption
            label={field.label}
            value={String(value)}
            placeholder={field.placeholder}
            onSave={save}
          />
        )}
      </Row>
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A setting that lists apps by bundle id: Add App… asks for one in a
 *  dialog, and Remove takes one off. */
function AppListOption({
  label,
  value,
  onSave,
  onProblem,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  onProblem: (problem: string | null) => void;
}) {
  const apps = listItems(value);
  const add = () => {
    window.tweaks
      .chooseApp()
      .then((app) => {
        if (app) onSave(withItem(value, app.bundleId));
      })
      .catch((failure: unknown) => onProblem(errorText(failure)));
  };
  return (
    <>
      {apps.length > 0 && (
        <Select
          label={`Remove an app from ${label}`}
          value=""
          placeholder="Remove"
          options={apps.map((app) => ({ value: app, label: app }))}
          onChange={(app) => onSave(withoutItem(value, app))}
        />
      )}
      <button type="button" onClick={add} className={softButton}>
        Add App…
      </button>
    </>
  );
}

/**
 * A shortcut setting: a click starts recording, and the next shortcut
 * pressed is saved. Esc stops without a change, and ⌫ clears it. While it
 * records, the app's own hotkeys and the launcher's are held, as they are
 * when the launcher's hotkey is changed, so the shortcut reaches here
 * rather than doing what it does.
 */
function HotkeyOption({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  // Holding the hotkeys must end even if the pane closes mid-recording.
  const recordingRef = useRef(false);
  const start = () => {
    recordingRef.current = true;
    setRecording(true);
    window.launcherSettings?.startRecording().catch(() => undefined);
  };
  const stop = () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    window.launcherSettings?.stopRecording().catch(() => undefined);
  };
  useEffect(
    () => () => {
      if (recordingRef.current) {
        window.launcherSettings?.stopRecording().catch(() => undefined);
      }
    },
    [],
  );
  const shown = hotkeyWords(value);
  return (
    <button
      type="button"
      aria-label={`${label}: ${
        recording ? 'press the shortcut' : (shown ?? 'none')
      }`}
      aria-pressed={recording}
      onClick={() => (recording ? stop() : start())}
      onBlur={stop}
      onKeyDown={(event) => {
        if (!recording) return;
        const { metaKey, ctrlKey, altKey, shiftKey } = event;
        const plain = !metaKey && !ctrlKey && !altKey && !shiftKey;
        if (plain && event.key === 'Tab') {
          stop();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (plain && event.key === 'Escape') return stop();
        if (plain && (event.key === 'Backspace' || event.key === 'Delete')) {
          stop();
          return onSave('');
        }
        const accelerator = acceleratorFromKey(event);
        if (!accelerator) return; // still holding modifiers
        stop();
        onSave(accelerator);
      }}
      className={`min-w-28 rounded-lg px-3 py-1 text-center font-sans text-[13px] font-medium ${
        recording
          ? 'bg-canvas text-ink-soft ring-2 ring-accent'
          : 'bg-group text-ink'
      }`}
    >
      {recording ? 'Press Keys…' : (shown ?? 'Record Shortcut')}
    </button>
  );
}

/** A setting typed as text: kept as typed until it is left or ↵ is
 *  pressed, then saved if it changed. */
function TextOption({
  label,
  value,
  placeholder,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  // What the core now says replaces what was typed, once it is saved.
  useEffect(() => setDraft(value), [value]);
  const commit = () => onSave(draft.trim());
  return (
    <input
      type="text"
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
      className="h-7.5 w-56 min-w-0 rounded-lg bg-group px-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint focus:ring-3 focus:ring-accent/50"
    />
  );
}
