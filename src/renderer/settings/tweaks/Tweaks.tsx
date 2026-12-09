import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  TweakChange,
  TweakNeed,
  TweakRow,
} from 'offlane-core/shared/tweaks/types';
import {
  macosWords,
  needsWords,
  optionChange,
  optionValue,
  PRIVATE_API_NOTE,
  settingsNeed,
  type ShownOption,
  shownOptions,
  switchChange,
  tweakSections,
  tweakStatus,
} from '../../../shared/tweaks';
import { Select } from '../../components/LauncherSettings';
import {
  Row,
  Section,
  softButton,
  Switch,
} from '../../components/settingsParts';

// Settings › Tweaks: the switches that change how the whole Mac behaves,
// each off until the person turns it on, grouped as the core groups them.
// Each row says what the tweak needs from macOS and whether it is allowed,
// the oldest macOS it runs on and whether it uses a part of macOS Apple
// doesn't publish, and, once on, what it is waiting for, with Open System
// Settings. The core keeps them and asks macOS for a permission as one is
// turned on; the pane only draws what it says, and asks again whenever the
// core says the list changed or the window comes back to the front (a
// permission may have been allowed in System Settings meanwhile).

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
        <p role="alert" className="text-xs text-brand">
          {error}
        </p>
      )}
      {rows === null
        ? !error && <p className="text-xs text-ink-faint">Loading…</p>
        : tweakSections(rows).map((section) => (
            <Section key={section.group} title={section.title}>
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
                className={`block ${status.wrong ? 'text-red-600' : ''}`}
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
 *  at once, typed text as the field is left or ↵ is pressed. */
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
  const save = (next: string | boolean) => {
    if (next !== value) onChange(optionChange(row, field.id, next));
  };
  return (
    <Row label={field.label} note={field.hint}>
      {field.kind === 'checkbox' ? (
        <Switch label={field.label} checked={value === true} onChange={save} />
      ) : field.kind === 'dropdown' ? (
        <Select
          label={field.label}
          value={String(value)}
          options={field.options}
          onChange={save}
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
