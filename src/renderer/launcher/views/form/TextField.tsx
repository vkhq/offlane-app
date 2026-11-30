import { useEffect, useRef, useState } from 'react';

import type { FormField } from '../../../../shared/launcher/views';
import { Folder, InsertText } from '../../../components/icons';
import { Menu } from './Menu';
import { BoxButton, boxClass, inputClass } from './parts';

/** What can be put in a link, and what each becomes. */
const PLACEHOLDERS = [
  { value: '{query}', label: 'Query', note: undefined },
  { value: '{argument name=""}', label: 'Argument' },
  { value: '{clipboard}', label: 'Copied Text' },
  { value: '{date}', label: 'Date' },
  { value: '{time}', label: 'Time' },
  { value: '{datetime}', label: 'Date and Time' },
  { value: '{uuid}', label: 'Unique ID' },
];

type TextFieldProps = {
  id: string;
  field: Extract<FormField, { kind: 'text' }>;
  value: string;
  described: string | undefined;
  invalid: boolean;
  /** Bumped to open the placeholders, from the hint. */
  openPlaceholders: number;
  /** Asks main for a file's link. */
  onChooseFile: () => Promise<string | null>;
  onChange: (value: string) => void;
};

/** A line of text; or, for a link, a tall box with what can be put in it. */
export function TextField({
  id,
  field,
  value,
  described,
  invalid,
  openPlaceholders,
  onChooseFile,
  onChange,
}: TextFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insertRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  /** Where the cursor was as the menu opened. */
  const at = useRef<[number, number]>([0, 0]);

  const open = () => {
    const box = ref.current;
    at.current = box
      ? [box.selectionStart, box.selectionEnd]
      : [value.length, value.length];
    setMenu(true);
  };
  useEffect(() => {
    if (openPlaceholders > 0) open();
    // Only when asked: not as what is typed changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [openPlaceholders]);

  if (!field.link) {
    return (
      <div className={`${boxClass(invalid)} h-8.5`}>
        <input
          id={id}
          data-field={field.id}
          value={value}
          placeholder={field.placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid}
          aria-describedby={described}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} size-full px-3 select-text`}
        />
      </div>
    );
  }

  const insert = (placeholder: string) => {
    const [start, end] = at.current;
    onChange(value.slice(0, start) + placeholder + value.slice(end));
    // An argument's name is next; after anything else, what follows it.
    const quotes = placeholder.indexOf('""');
    const cursor = start + (quotes < 0 ? placeholder.length : quotes + 1);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <div className={`${boxClass(invalid)} relative h-25.5`}>
      <textarea
        ref={ref}
        id={id}
        data-field={field.id}
        value={value}
        placeholder={field.placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={invalid}
        aria-describedby={described}
        // A link is one line, however long it looks.
        onChange={(event) =>
          onChange(event.target.value.replace(/\s*[\r\n]+\s*/g, ''))
        }
        className={`${inputClass} h-17 w-full resize-none px-3 pt-2 leading-snug select-text`}
      />
      <div className="absolute right-1.5 bottom-1.5 flex gap-1.5">
        <div ref={insertRef}>
          <BoxButton label="Insert Placeholder" onClick={open}>
            <InsertText size={16} />
          </BoxButton>
        </div>
        <BoxButton
          label="Choose File or Folder"
          onClick={() => {
            void onChooseFile().then((link) => {
              if (link) onChange(link);
              ref.current?.focus();
            });
          }}
        >
          <Folder size={16} />
        </BoxButton>
      </div>
      {menu && insertRef.current && (
        <Menu
          id={`${id}-placeholders`}
          label="Placeholders"
          anchor={insertRef.current}
          options={PLACEHOLDERS}
          onPick={insert}
          onClose={(back) => {
            setMenu(false);
            if (back) ref.current?.focus();
          }}
        />
      )}
    </div>
  );
}
