// Reads a PDF's form fields: what each is, where, and what it holds.
//
// Fields are read from each page's widgets, so each is told with the page
// it is on and its box as the page is seen. A PDF with no form is answered
// at once, without going through its pages. Push buttons, which hold
// nothing and would run a script, and fields hidden from view are left out.
//
// No Electron import.
import {
  type FieldKind,
  type FormField,
  MAX_CHOICE,
  MAX_CHOICES,
  MAX_FIELDS,
  MAX_FIELD_NAME,
  MAX_FIELD_VALUE,
  told,
} from '../../../shared/pdf/text';
import { CANCELLED } from '../messages';
import { type AskWork, WorkFailure } from './context';
import type { Engine } from './engine';
import { heldDocument } from './open';

/** How many pages are read between letting messages through. */
const PAGES_BETWEEN_BREATHS = 50;
/** An annotation's flags for hidden, and for not shown on screen. */
const HIDDEN = 2;
const NO_VIEW = 32;

const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

type Widget = InstanceType<Engine['PDFWidget']>;

/** The engine's kinds of field, as they are told. */
const KINDS: Record<string, FieldKind> = {
  text: 'text',
  checkbox: 'tick',
  radiobutton: 'radio',
  combobox: 'choice',
  listbox: 'list',
  signature: 'signature',
};

/** A fact about a widget, or `fallback` if reading it fails. */
function fact<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** A name or choice as it is told: no hidden characters, not too long. */
const cleaned = (text: string, most: number) => told(text).slice(0, most);

/** The value a radio button gives its field when on: the name of its
 *  drawing for "on", whichever is not "Off". */
function onState(widget: Widget): string | null {
  return fact(() => {
    let found: string | null = null;
    widget
      .getObject()
      .get('AP', 'N')
      .forEach((_value, key) => {
        if (found === null && typeof key === 'string' && key !== 'Off')
          found = key;
      });
    return found;
  }, null);
}

/** What is chosen in a list, which may be several. */
function chosen(widget: Widget): string[] {
  return fact(() => {
    const value = widget.getObject().getInheritable('V');
    const all: string[] = [];
    if (value.isArray()) {
      for (let i = 0; i < value.length && all.length < MAX_CHOICES; i++) {
        const one = value.get(i);
        if (one.isString()) all.push(one.asString().slice(0, MAX_CHOICE));
      }
    } else if (value.isString()) {
      all.push(value.asString().slice(0, MAX_CHOICE));
    }
    return all;
  }, []);
}

/** A widget as a field on page `page`, whose box starts at `x0`, `y0`; or
 *  null for one that isn't told. */
function fieldOf(
  widget: Widget,
  page: number,
  x0: number,
  y0: number,
): FormField | null {
  const kind = KINDS[fact(() => widget.getFieldType(), '')];
  if (!kind) return null;
  const flags = fact(() => widget.getFlags(), 0);
  if (flags & (HIDDEN | NO_VIEW)) return null;
  const [left, top, right, bottom] = fact(
    () => widget.getBounds(),
    [0, 0, 0, 0],
  );
  if (
    ![left, top, right, bottom].every(Number.isFinite) ||
    right < left ||
    bottom < top
  ) {
    return null;
  }
  const name = cleaned(
    fact(() => widget.getName(), ''),
    MAX_FIELD_NAME,
  );
  const text = fact(() => widget.getValue(), '');
  const option = kind === 'radio' ? onState(widget) : null;
  let value: FormField['value'];
  switch (kind) {
    case 'text':
    case 'choice':
      value = text.slice(0, MAX_FIELD_VALUE);
      break;
    case 'tick':
      value = text !== '' && text !== 'Off';
      break;
    case 'radio':
      value = option !== null && text === option;
      break;
    case 'list':
      value = chosen(widget);
      break;
    case 'signature':
      value = fact(
        () => widget.getObject().getInheritable('V').isDictionary(),
        false,
      );
      break;
  }
  const fieldFlags = fact(() => widget.getFieldFlags(), 0);
  const maxLength = kind === 'text' ? fact(() => widget.getMaxLen(), 0) : 0;
  return {
    name,
    kind,
    page,
    box: [left - x0, top - y0, right - left, bottom - top],
    value,
    choices:
      kind === 'choice' || kind === 'list'
        ? fact(() => widget.getOptions(), [])
            .slice(0, MAX_CHOICES)
            .map((one) => cleaned(String(one), MAX_CHOICE))
        : [],
    option: option === null ? null : cleaned(option, MAX_CHOICE),
    readOnly: fact(() => widget.isReadOnly(), false),
    // Bit 2 of a field's flags: it must be filled in.
    needed: (fieldFlags & 2) !== 0,
    multiline: kind === 'text' && fact(() => widget.isMultiline(), false),
    maxLength:
      Number.isInteger(maxLength) && maxLength > 0 && maxLength <= 1_000_000
        ? maxLength
        : null,
  };
}

export const answerFields: AskWork<'fields'> = async (ask, { signal }) => {
  const document = await heldDocument(ask.doc);
  const pdf = document.asPDF();
  const hasForm = fact(() => {
    const list = pdf?.getTrailer().get('Root', 'AcroForm', 'Fields');
    return Boolean(list?.isArray() && list.length > 0);
  }, false);
  if (!hasForm) return [];
  const fields: FormField[] = [];
  const count = document.countPages();
  for (let index = 0; index < count && fields.length < MAX_FIELDS; index++) {
    if (index % PAGES_BETWEEN_BREATHS === PAGES_BETWEEN_BREATHS - 1) {
      await breathe();
    }
    if (signal.aborted) throw new WorkFailure(CANCELLED);
    let page;
    try {
      page = document.loadPage(index);
    } catch {
      continue;
    }
    try {
      if (!('getWidgets' in page)) continue;
      const [x0, y0] = fact(() => page.getBounds(), [0, 0, 0, 0]);
      for (const widget of fact(() => page.getWidgets(), [])) {
        if (fields.length >= MAX_FIELDS) break;
        const field = fieldOf(widget, index, x0, y0);
        if (field) fields.push(field);
      }
    } finally {
      page.destroy();
    }
  }
  return fields;
};
