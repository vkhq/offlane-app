// SPDX-License-Identifier: GPL-3.0-or-later
// A PDF's form, filled in right on its pages in the Viewer: text fields,
// ticks, radio buttons, drop-downs and lists, each drawn over its own box.
// Tab goes through them in the order they are read, page after page, even
// to pages not drawn yet. Needed fields still empty are outlined; read-only
// fields are left as the page shows them. What is filled in is kept with
// the tab and sent when the copy is saved; the PDF given is never changed.
//
// The screen keeps the form with `useFormFilling`, draws `<Fields>` over
// the pages under its things, and shows `<FormPanel>` in its panel.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  CALCULATED,
  type Filled,
  type FillValue,
  type FormEntry,
  XFA_FORM,
  filledCount,
  formEntries,
  inTabOrder,
  keptFilled,
  neededEmpty,
  nextPlace,
  placeKey,
  valueOf,
  withValue,
} from 'offlane-core/shared/pdf/fill';
import { toPixels } from 'offlane-core/shared/pdf/place';
import type { FormField } from 'offlane-core/shared/pdf/text';
import type { PdfInfo } from 'offlane-core/shared/pdf/types';
import { Check } from '../../components/icons';
import { smallButton } from '../../toolkit/styles';
import { PanelSection } from '../desk/Panel';
import type { Viewer } from '../viewer/usePages';

export interface FormFilling {
  /** The fields that can be filled in, in Tab order; empty until read. */
  entries: FormEntry[];
  /** Every place a field is shown, in Tab order. */
  order: FormField[];
  /** An XFA form, which only its own app fills in: none are offered. */
  xfa: boolean;
  /** What has been filled in, by field name: only those changed. */
  filled: Filled;
  /** How many fields are filled in. */
  count: number;
  set: (entry: FormEntry, value: FillValue) => void;
  /** Takes the focus to a place, going to its page first if it isn't
   *  drawn. */
  focus: (place: FormField) => void;
  /** The place that should take the focus as soon as it is drawn. */
  wanted: string | null;
  focusTaken: () => void;
  /** Each place's control while it is drawn, by its key. */
  elements: Map<string, HTMLElement>;
}

const NOTHING: Filled = {};

/**
 * The form of `doc` and what is filled in on it. `saved` is what
 * `onChange` gave before, from the tab, read once the fields have come,
 * against them.
 */
export function useFormFilling({
  doc,
  viewer,
  saved,
  onChange,
}: {
  doc: PdfInfo | null;
  viewer: Viewer;
  saved?: unknown;
  onChange?: (filled: Filled) => void;
}): FormFilling {
  const which = doc ? `${doc.id}@${doc.version}` : '';
  const xfa = doc?.xfa ?? false;
  const [fields, setFields] = useState<{
    which: string;
    list: readonly FormField[];
  } | null>(null);
  const [filled, setFilled] = useState<Filled>(NOTHING);
  const [wanted, setWanted] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLElement>()).current;

  // The fields, once for each version of the file. An XFA form isn't
  // filled in here, and a PDF with no form has none to ask for.
  useEffect(() => {
    if (!doc) return;
    let live = true;
    const done = (list: readonly FormField[]) => {
      if (live) setFields({ which, list });
    };
    if (!doc.forms || doc.xfa) done([]);
    else
      window.pdf
        .fields(doc.id)
        .then(done)
        .catch(() => done([]));
    return () => {
      live = false;
    };
    // `which` stands for the file and its version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which]);

  const list = fields?.which === which ? fields.list : null;
  const entries = useMemo(() => (list ? formEntries(list) : []), [list]);
  const order = useMemo(
    () => inTabOrder(entries.flatMap((entry) => entry.places)),
    [entries],
  );

  // What the tab kept is read once there are fields to fill in.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !list) return;
    seeded.current = true;
    if (saved === undefined) return;
    const kept = keptFilled(saved, entries);
    if (Object.keys(kept).length > 0) setFilled(kept);
  }, [list, saved, entries]);

  const tell = useRef(onChange);
  useLayoutEffect(() => {
    tell.current = onChange;
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    tell.current?.(filled);
  }, [filled]);

  const set = useCallback((entry: FormEntry, value: FillValue) => {
    setFilled((now) => withValue(now, entry, value));
  }, []);

  const go = useRef(viewer.go);
  useLayoutEffect(() => {
    go.current = viewer.go;
  });
  const focus = useCallback(
    (place: FormField) => {
      const key = placeKey(place);
      const element = elements.get(key);
      if (element) {
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        setWanted(null);
        return;
      }
      // Not drawn: its page is brought into view, and it takes the focus
      // as it is drawn.
      go.current(place.page);
      setWanted(key);
    },
    [elements],
  );

  return {
    entries,
    order,
    xfa,
    filled,
    count: filledCount(entries, filled),
    set,
    focus,
    wanted,
    focusTaken: () => setWanted(null),
    elements,
  };
}

/** Drawn over the Viewer's pages, under what is placed on them. */
export function Fields({
  viewer,
  filling,
}: {
  viewer: Viewer;
  filling: FormFilling;
}) {
  const { layout, drawn } = viewer;
  const { scale, boxes } = layout;
  const { entries, order, filled, wanted, elements } = filling;
  const [focused, setFocused] = useState<string | null>(null);
  const byName = useMemo(
    () => new Map(entries.map((entry) => [entry.name, entry])),
    [entries],
  );

  // A place asked to take the focus takes it as soon as it is drawn.
  useLayoutEffect(() => {
    const element = wanted ? elements.get(wanted) : undefined;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    filling.focusTaken();
  });

  if (order.length === 0) return null;

  /** Tab and ⇧Tab go to the next place in order, wherever it is; past
   *  either end they leave the form as they would. Other keys stay with
   *  the field, so the Viewer doesn't turn pages as one types. */
  const onKeyDown = (place: FormField) => (event: React.KeyboardEvent) => {
    if (
      event.key === 'Tab' &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      const next = nextPlace(order, placeKey(place), event.shiftKey);
      if (!next) return;
      event.preventDefault();
      filling.focus(next);
      return;
    }
    event.stopPropagation();
  };

  // Places on the pages drawn, and the one with the focus wherever it is,
  // so it keeps it as the pages scroll; in Tab order.
  const shown = order.filter(
    (place) =>
      (place.page >= drawn.first && place.page < drawn.last) ||
      placeKey(place) === focused,
  );

  return (
    <div className="pointer-events-none absolute inset-0">
      {shown.map((place) => {
        const entry = byName.get(place.name);
        const page = boxes[place.page];
        if (!entry || !page) return null;
        const key = placeKey(place);
        const rect = toPixels(place.box, page, scale);
        const value = valueOf(entry, filled);
        const missing = entry.needed && neededEmpty([entry], filled).length > 0;
        return (
          <div
            key={key}
            className="pointer-events-auto absolute"
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
            onFocus={() => setFocused(key)}
            onBlur={() => setFocused((now) => (now === key ? null : now))}
          >
            <Control
              entry={entry}
              place={place}
              value={value}
              missing={missing}
              height={rect.h}
              scale={scale}
              onChange={(next) => filling.set(entry, next)}
              onKeyDown={onKeyDown(place)}
              refer={(node) => {
                if (node) elements.set(key, node);
                else elements.delete(key);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

/** What every control shares: white, so what the page drew for the field
 *  doesn't show through, with a ring for focus, and a red one while a
 *  needed field is empty. */
const base = (missing: boolean) =>
  `size-full rounded-[2px] bg-white text-ink outline-none focus:ring-2 focus:ring-accent ${
    missing ? 'ring-2 ring-red-600/70' : 'ring-1 ring-accent/40'
  }`;

/** A field's own control, by its kind. */
function Control({
  entry,
  place,
  value,
  missing,
  height,
  scale,
  onChange,
  onKeyDown,
  refer,
}: {
  entry: FormEntry;
  place: FormField;
  value: FillValue;
  missing: boolean;
  /** Its box's height, in CSS pixels. */
  height: number;
  scale: number;
  onChange: (value: FillValue) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  refer: (node: HTMLElement | null) => void;
}) {
  const label = entry.title;
  const hint = entry.calculated
    ? `${label}: worked out by the form, which Offlane doesn’t do. Type it in yourself.`
    : label;
  // Text is as tall as a line of the box holds, and never more than a
  // page's ordinary text at this zoom.
  const fontSize = Math.max(
    8,
    entry.multiline
      ? Math.min(12 * scale, 16)
      : Math.min(height * 0.65, 12 * scale),
  );
  const common = {
    'aria-label': label,
    'aria-required': entry.needed || undefined,
    title: hint,
    onKeyDown,
  };

  switch (entry.kind) {
    case 'text': {
      const text = typeof value === 'string' ? value : '';
      const props = {
        ...common,
        value: text,
        spellCheck: false,
        autoComplete: 'off',
        ...(entry.maxLength !== null && { maxLength: entry.maxLength }),
        style: { fontSize },
      };
      return entry.multiline ? (
        <textarea
          {...props}
          ref={refer}
          onChange={(event) => onChange(event.target.value)}
          className={`${base(missing)} resize-none px-1 leading-tight select-text`}
        />
      ) : (
        <input
          {...props}
          ref={refer}
          type="text"
          onChange={(event) => onChange(event.target.value)}
          className={`${base(missing)} px-1 select-text`}
        />
      );
    }
    case 'tick': {
      const on = value === true;
      return (
        <button
          {...common}
          ref={refer}
          type="button"
          role="checkbox"
          aria-checked={on}
          onClick={() => onChange(!on)}
          className={`${base(missing)} grid cursor-pointer place-items-center`}
        >
          {on && <Check size={Math.max(8, Math.min(height, 40) * 0.8)} />}
        </button>
      );
    }
    case 'radio': {
      const option = place.option ?? '';
      const on = option !== '' && value === option;
      return (
        <button
          {...common}
          aria-label={`${label}: ${option}`}
          ref={refer}
          type="button"
          role="radio"
          aria-checked={on}
          // A radio button is never turned off by itself: another is
          // chosen instead.
          onClick={() => {
            if (option !== '' && !on) onChange(option);
          }}
          className={`${base(missing)} grid cursor-pointer place-items-center rounded-full`}
        >
          {on && <span className="size-1/2 rounded-full bg-ink" />}
        </button>
      );
    }
    case 'choice': {
      const text = typeof value === 'string' ? value : '';
      const offered = withStart(entry.choices, entry.start);
      if (entry.typed) {
        const listId = `choices-${placeKey(place).replace(/[^\w-]/gu, '_')}`;
        return (
          <>
            <input
              {...common}
              ref={refer}
              type="text"
              list={listId}
              value={text}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => onChange(event.target.value)}
              className={`${base(missing)} px-1 select-text`}
              style={{ fontSize }}
            />
            <datalist id={listId}>
              {offered.map((choice) => (
                <option key={choice} value={choice} />
              ))}
            </datalist>
          </>
        );
      }
      return (
        <select
          {...common}
          ref={refer}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          className={`${base(missing)} cursor-pointer`}
          style={{ fontSize }}
        >
          <option value="" aria-label="No Choice" />
          {offered.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      );
    }
    case 'list': {
      const chosen = Array.isArray(value) ? value : [];
      const offered = withStart(entry.choices, entry.start);
      return entry.several ? (
        <select
          {...common}
          ref={refer}
          multiple
          value={chosen}
          onChange={(event) =>
            onChange(
              Array.from(event.target.selectedOptions, (one) => one.value),
            )
          }
          className={`${base(missing)} cursor-pointer`}
          style={{ fontSize }}
        >
          {offered.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      ) : (
        <select
          {...common}
          ref={refer}
          size={Math.max(2, offered.length)}
          value={chosen[0] ?? ''}
          onChange={(event) =>
            onChange(event.target.value === '' ? [] : [event.target.value])
          }
          className={`${base(missing)} cursor-pointer`}
          style={{ fontSize }}
        >
          {offered.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      );
    }
  }
}

/** What a choice or list offers, with what the PDF held already if it
 *  isn't among them, so it can be kept. */
function withStart(choices: readonly string[], start: FillValue): string[] {
  const held = Array.isArray(start)
    ? start
    : typeof start === 'string' && start !== ''
      ? [start]
      : [];
  const all = [...choices];
  for (const one of held) if (!all.includes(one)) all.push(one);
  return [...new Set(all)];
}

/** The panel's part for the form: how much is filled in, the needed ones
 *  still empty, and what isn't done here. Nothing for a PDF with no form. */
export function FormPanel({ filling }: { filling: FormFilling }) {
  const { entries, filled, count, xfa } = filling;
  if (xfa) {
    return (
      <PanelSection title="Form">
        <p className="text-[12px] text-ink-soft">{XFA_FORM}</p>
      </PanelSection>
    );
  }
  if (entries.length === 0) return null;
  const empty = neededEmpty(entries, filled);
  const calculated = entries.some((entry) => entry.calculated);
  const fields = (n: number) => `${n} ${n === 1 ? 'field' : 'fields'}`;
  return (
    <PanelSection title="Form">
      <p className="text-[13px] text-ink" role="status" aria-live="polite">
        {count === 0
          ? `${fields(entries.length)} to fill in`
          : `${count} of ${fields(entries.length)} filled in`}
      </p>
      {empty.length > 0 && (
        <div className="flex flex-col items-start gap-1">
          <p className="text-[12px] text-red-600">
            {empty.length === 1
              ? '1 needed field is empty.'
              : `${empty.length} needed fields are empty.`}
          </p>
          <button
            type="button"
            onClick={() => filling.focus(empty[0].places[0])}
            className={smallButton}
          >
            Go to Needed Field
          </button>
        </div>
      )}
      <p className="text-[12px] text-ink-soft">
        Click a field on the page to fill it in. Tab goes to the next.
      </p>
      {calculated && <p className="text-[12px] text-ink-soft">{CALCULATED}</p>}
    </PanelSection>
  );
}
