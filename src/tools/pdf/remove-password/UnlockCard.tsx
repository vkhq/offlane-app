// Remove Password's card: centred over the work, as Add Password's is, with
// one field. It says what the files have (a password to open, or only
// limits), takes the password once for all of them, and, where a file
// limits what can be done, asks whether it is the person's to change.
//
// What is typed is held by the page, only in memory: never with the tab,
// History or a run.

import { type Ref, useId, useState } from 'react';

import {
  type UnlockDoc,
  type UnlockView,
  docStatus,
} from 'offlane-core/shared/pdf/unlock';
import { Info, PasswordCard, PasswordField, smallButton } from '../../pdfParts';

export function UnlockCard({
  view,
  docs,
  password,
  onPassword,
  mine,
  onMine,
  said,
  wrong,
  fieldRef,
  onSubmit,
}: {
  view: UnlockView;
  docs: readonly UnlockDoc[];
  password: string;
  onPassword: (text: string) => void;
  mine: boolean;
  onMine: (mine: boolean) => void;
  /** What the last press came to, if it needs saying: files the password
   *  didn't open. */
  said: string;
  /** What was said is about the password typed being wrong. */
  wrong: boolean;
  fieldRef: Ref<HTMLInputElement>;
  /** ↵ in the field: the same as the main button. */
  onSubmit: () => void;
}) {
  const saidId = useId();
  const [shown, setShown] = useState(false);
  const names = docs.map((doc) => doc.name).join(', ');
  return (
    <PasswordCard
      title={view.title}
      label={`${view.title}: ${names}`}
      onSubmit={onSubmit}
    >
      {view.words && (
        <p className="text-[13px] leading-snug text-ink">{view.words}</p>
      )}
      {docs.length > 1 && (
        <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg bg-group px-3 py-2">
          {docs.map((doc) => (
            <li
              key={doc.key}
              className="flex items-center justify-between gap-3 text-[12px]"
            >
              <span className="truncate text-ink" title={doc.name}>
                {doc.name}
              </span>
              <span className="shrink-0 text-ink-soft">{docStatus(doc)}</span>
            </li>
          ))}
        </ul>
      )}
      {view.field && (
        <div className="flex flex-col gap-1.5">
          <PasswordField
            label={view.field}
            value={password}
            onChange={onPassword}
            shown={shown}
            invalid={wrong}
            describedBy={saidId}
            fieldRef={fieldRef}
            autoFocus
            after={
              <button
                type="button"
                aria-pressed={shown}
                onClick={() => setShown((now) => !now)}
                className={smallButton}
              >
                {shown ? 'Hide' : 'Show'}
              </button>
            }
          />
          <p
            id={saidId}
            role="alert"
            className="min-h-4 text-[12px] text-red-600"
          >
            {said}
          </p>
        </div>
      )}
      {!view.field && said && (
        <p role="alert" className="text-[12px] text-red-600">
          {said}
        </p>
      )}
      {view.asksMine && (
        <div className="flex flex-col gap-1">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
            <input
              type="checkbox"
              className="accent-brand"
              checked={mine}
              onChange={(event) => onMine(event.target.checked)}
            />
            {docs.length === 1
              ? 'This PDF is mine to change'
              : 'These PDFs are mine to change'}
          </label>
          <p className="pl-5.5 text-[12px] leading-snug text-ink-soft">
            {docs.length === 1 ? 'Its' : 'Their'} limits go too, without the
            owner password.
          </p>
        </div>
      )}
      <p className="flex gap-2 rounded-lg bg-group px-3 py-2 text-[12px] text-ink">
        <Info size={14} className="mt-px shrink-0 text-ink-soft" />
        Only the password you type is tried. Offlane never guesses one.
      </p>
    </PasswordCard>
  );
}
