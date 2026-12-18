// The parts a tool builds its Desk panel from: sections with a heading, the
// name to save as, and the one main button, which says how many pages or
// files it will make and, when it can't be pressed, why.

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { MAX_NAME_BYTES } from 'offlane-core/shared/pdf/names';
import {
  type ReadyDoc,
  SIGNED,
  readyDocs,
  TOO_BIG_TO_SAVE,
  mainReason,
  signedToWarn,
  tooBigToSave,
  unchangedLine,
} from 'offlane-core/shared/pdf/desk';
import { SavesToLine, useSavesTo } from '../../toolkit/SavesTo';
import { smallButton } from '../../toolkit/styles';
import { useDesk } from './context';

/** A part of the panel, under a small heading. */
export function PanelSection({
  title,
  children,
}: {
  /** In Title Case: "Pages", "Split By". */
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 px-4 py-3">
      <h2 id={id} className="text-[11px] font-semibold text-ink-soft">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The name the saved file will have, without ".pdf", which is shown after
 *  it. Main makes the name safe as it saves; this only keeps it short. */
export function SaveAs({
  value,
  onChange,
  placeholder,
  title = 'Save As',
}: {
  value: string;
  onChange: (value: string) => void;
  /** The name it will have when the field is left empty. */
  placeholder: string;
  title?: string;
}) {
  const id = useId();
  return (
    <PanelSection title={title}>
      <div className="flex h-7.5 items-center rounded-lg bg-group pr-2.5 focus-within:ring-3 focus-within:ring-accent">
        <input
          id={id}
          aria-label={title}
          value={value}
          placeholder={placeholder}
          maxLength={MAX_NAME_BYTES}
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent pl-2.5 text-[13px] outline-none select-text placeholder:text-ink-faint"
        />
        <span aria-hidden className="text-[13px] text-ink-soft">
          .pdf
        </span>
      </div>
    </PanelSection>
  );
}

/**
 * The panel's one brand button: "Save 12 Pages", "Delete 3 Pages". It
 * can't be pressed while the Desk isn't ready (a file opening, locked,
 * changed on disk) or the tool says why not, and says which. Pressed, it
 * looks once more at the files on disk, and warns once before saving a
 * copy of a signed PDF. A press while the last is still being handled is
 * not a second press.
 */
export function MainButton({
  label,
  reason = '',
  saveBytes,
  onPress,
}: {
  /** With its count, in Title Case: "Split into 4 PDFs". */
  label: string;
  /** Why the tool can't save now, or '' when it can. */
  reason?: string;
  /** About how big the save would be, if the tool knows. */
  saveBytes?: number;
  onPress: () => void | Promise<void>;
}) {
  const { toolId, documents, kind, mode, onSplit, takesLocked } = useDesk();
  const whyId = useId();
  const signedId = useId();
  const savesToId = useId();
  const { docs } = documents;
  // Where its results will be saved, said by the button before it runs:
  // the core answers for the files open now.
  const savesTo = useSavesTo(toolId, {
    files: readyDocs(docs).flatMap((doc) => documents.itemOf(doc.key) ?? []),
    links: [],
  });
  const off = mainReason({ docs, toolReason: reason, saveBytes, takesLocked });
  const [pressing, setPressing] = useState(false);
  const [signed, setSigned] = useState<ReadyDoc[] | null>(null);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (signed) confirm.current?.focus();
  }, [signed]);

  const run = async () => {
    try {
      await onPress();
    } catch (error) {
      console.warn('The save could not be started:', error);
    }
  };

  const press = async () => {
    if (busy.current || off) return;
    busy.current = true;
    setPressing(true);
    try {
      // A file changed or gone since it was last looked at says so above
      // the work instead of being saved from.
      if (!(await documents.check())) return;
      const toWarn = signedToWarn(documents.docs, documents.warned);
      if (toWarn.length > 0) {
        if (live.current) setSigned(toWarn);
        return;
      }
      await run();
    } finally {
      busy.current = false;
      if (live.current) setPressing(false);
    }
  };

  const saveAnyway = async () => {
    const was = signed ?? [];
    setSigned(null);
    for (const doc of was) documents.warn(doc.key);
    if (busy.current) return;
    busy.current = true;
    setPressing(true);
    try {
      await run();
    } finally {
      busy.current = false;
      if (live.current) setPressing(false);
    }
  };

  const tooBig = saveBytes !== undefined && tooBigToSave(saveBytes);
  const drawer = mode === 'drawer';
  // Said to be off rather than made so, so the keyboard still reaches it
  // and a screen reader reads why it can't be pressed; and pressing it
  // doesn't throw the focus out of the page while the save starts.
  const button = (
    <button
      type="button"
      aria-disabled={Boolean(off) || pressing}
      aria-describedby={
        [off ? whyId : '', savesTo ? savesToId : '']
          .filter(Boolean)
          .join(' ') || undefined
      }
      onClick={() => void press()}
      className={`h-9 shrink-0 rounded-lg bg-brand-strong px-4 text-[13px] font-semibold text-white aria-disabled:bg-field aria-disabled:text-ink-soft ${
        drawer ? 'min-w-40' : 'w-full'
      }`}
    >
      {label}
    </button>
  );
  const lines = (
    <div className={`flex min-w-0 flex-col gap-0.5 ${drawer ? '' : 'pt-2'}`}>
      {off ? (
        <p id={whyId} className="text-[12px] text-ink-soft">
          {off}
        </p>
      ) : null}
      <p className="text-[12px] text-ink-soft">{unchangedLine(docs, kind)}</p>
      {savesTo && (
        <SavesToLine
          id={savesToId}
          line={savesTo}
          className="self-start text-left"
        />
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {tooBig && (
        <div
          role="status"
          className="flex flex-col items-start gap-1.5 rounded-lg bg-brand-soft px-3 py-2"
        >
          <p className="text-[12px] text-ink">{TOO_BIG_TO_SAVE}</p>
          <button type="button" onClick={onSplit} className={smallButton}>
            Split PDF
          </button>
        </div>
      )}
      {signed && (
        <div
          role="alertdialog"
          aria-label="Signed PDF"
          aria-describedby={signedId}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setSigned(null);
          }}
          className="flex flex-col gap-2 rounded-lg bg-group px-3 py-2.5"
        >
          <p id={signedId} className="text-[12px] text-ink">
            {signed.length === 1 && docs.length > 1
              ? `${signed[0].name}: ${SIGNED}`
              : SIGNED}
          </p>
          <div className="flex justify-end gap-1">
            <button
              type="button"
              onClick={() => setSigned(null)}
              className={smallButton}
            >
              Cancel
            </button>
            <button
              ref={confirm}
              type="button"
              onClick={() => void saveAnyway()}
              className="h-6.5 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas"
            >
              Save Anyway
            </button>
          </div>
        </div>
      )}
      {drawer ? (
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">{lines}</div>
          {button}
        </div>
      ) : (
        <div className="flex flex-col">
          {button}
          {lines}
        </div>
      )}
    </div>
  );
}
