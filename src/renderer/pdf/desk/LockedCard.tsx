// A locked PDF, in the place its first page will take: a lock, a password
// field and Unlock. A wrong password says so and leaves what was typed
// chosen, so typing again replaces it. The password is held only in this
// field until it is sent to main, and is let go of once the PDF opens.

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import { WRONG_PASSWORD, type DeskDoc } from 'offlane-core/shared/pdf/desk';
import { Lock } from '../../components/icons';
import { smallButton } from '../../toolkit/styles';
import type { UnlockResult } from './useDocuments';

export function LockedCard({
  doc,
  compact = false,
  first,
  onUnlock,
  onRemove,
}: {
  doc: Extract<DeskDoc, { state: 'locked' }>;
  /** In a row with other files, rather than in its first page's place. */
  compact?: boolean;
  /** The first file waiting for a password takes the keys at once. */
  first: boolean;
  onUnlock: (password: string) => Promise<UnlockResult>;
  /** Takes the file out of the list, when there are others. */
  onRemove?: () => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [said, setSaid] = useState('');
  const live = useRef(true);
  const sending = useRef(false);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  useEffect(() => {
    if (first) field.current?.focus();
  }, [first]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // A second ↵ before the first is answered isn't a second try.
    if (doc.trying || sending.current || password === '') return;
    sending.current = true;
    const result = await onUnlock(password).finally(() => {
      sending.current = false;
    });
    if (!live.current) return;
    if (result.state === 'wrong') {
      setSaid(WRONG_PASSWORD);
      field.current?.focus();
      field.current?.select();
    } else if (result.state === 'refused') {
      setSaid(result.words);
      field.current?.focus();
    } else {
      setPassword('');
      setSaid('');
    }
  };

  const fieldBox = (
    <input
      ref={field}
      id={id}
      type="password"
      autoComplete="off"
      spellCheck={false}
      value={password}
      aria-invalid={said === WRONG_PASSWORD}
      aria-describedby={said ? `${id}-said` : undefined}
      onChange={(event) => {
        setPassword(event.target.value);
        if (said) setSaid('');
      }}
      className="h-7.5 w-full rounded-lg bg-group px-2.5 text-[13px] outline-none select-text focus:ring-3 focus:ring-accent"
    />
  );
  const saidLine = (
    <p
      id={`${id}-said`}
      role="alert"
      className="min-h-4 text-[12px] text-red-600"
    >
      {said}
    </p>
  );
  const buttons = (
    <div className="flex gap-1">
      {onRemove && (
        <button type="button" onClick={onRemove} className={smallButton}>
          Remove
        </button>
      )}
      <button
        type="submit"
        disabled={doc.trying || password === ''}
        className="h-7 cursor-pointer rounded-lg bg-ink px-3 text-[12px] font-semibold text-canvas hover:opacity-90 disabled:cursor-default disabled:bg-field disabled:text-ink-faint disabled:hover:opacity-100"
      >
        {doc.trying ? 'Unlocking…' : 'Unlock'}
      </button>
    </div>
  );
  const lock = (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-group text-ink-soft">
      <Lock size={18} />
    </span>
  );
  const named = (
    <div className={`flex min-w-0 flex-col gap-0.5 ${compact ? '' : 'w-full'}`}>
      <p className="truncate text-[13px] font-semibold" title={doc.name}>
        {doc.name}
      </p>
      <label htmlFor={id} className="text-[12px] text-ink-soft">
        Needs a password to open.
      </label>
    </div>
  );

  return compact ? (
    <form
      onSubmit={(event) =>
        submit(event).catch((error: unknown) =>
          console.warn('The password could not be tried:', error),
        )
      }
      aria-label={`${doc.name} is locked`}
      className="flex w-80 shrink-0 gap-3 rounded-xl bg-canvas p-3 shadow-float"
    >
      {lock}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {named}
        {fieldBox}
        <div className="flex items-start justify-between gap-2">
          {saidLine}
          {buttons}
        </div>
      </div>
    </form>
  ) : (
    <form
      onSubmit={(event) =>
        submit(event).catch((error: unknown) =>
          console.warn('The password could not be tried:', error),
        )
      }
      aria-label={`${doc.name} is locked`}
      className="flex aspect-[210/297] w-60 shrink-0 flex-col items-center justify-center gap-3 rounded-[3px] bg-canvas px-5 text-center shadow-float"
    >
      {lock}
      {named}
      {fieldBox}
      {saidLine}
      {buttons}
    </form>
  );
}
