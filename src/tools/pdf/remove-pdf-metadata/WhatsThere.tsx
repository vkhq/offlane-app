// Remove PDF Metadata's card: centred over the work, as the password
// tools' cards are, with a line for each kind of metadata the files hold,
// what it is, and a tick to remove it. Earlier versions kept in a file
// always go, so their tick can't be taken off.

import { useId } from 'react';

import type { ChosenKind, MetadataRow } from 'offlane-core/shared/pdf/metadata';
import { Info, Tag, smallButton } from '../../pdfParts';

/** A file still being read, or one that couldn't be, by name. */
export interface Waiting {
  key: string;
  name: string;
  /** Why it couldn't be read; empty while it is being read. */
  failed: string;
  onRetry: () => void;
}

export function WhatsThere({
  rows,
  waiting,
  several,
  onTick,
}: {
  rows: readonly MetadataRow[];
  waiting: readonly Waiting[];
  several: boolean;
  onTick: (kind: ChosenKind, ticked: boolean) => void;
}) {
  const titleId = useId();
  const reading = waiting.some((one) => !one.failed);
  const empty = rows.length === 0 && !reading;
  return (
    <div className="flex h-full overflow-y-auto p-6">
      <section
        aria-labelledby={titleId}
        className="m-auto flex w-110 max-w-full flex-col gap-4 rounded-xl bg-canvas p-6 shadow-float"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-group text-ink-soft">
            <Tag size={17} />
          </span>
          <h2 id={titleId} className="text-[15px] font-semibold text-ink">
            {several ? 'What’s in These PDFs' : 'What’s in This PDF'}
          </h2>
        </div>
        {rows.length > 0 && (
          <ul className="flex flex-col">
            {rows.map((row) => (
              <li key={row.kind}>
                <label
                  className={`flex gap-2.5 rounded-lg px-2.5 py-2 ${
                    row.fixed ? '' : 'cursor-pointer hover:bg-ink/5'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0 accent-brand"
                    checked={row.ticked}
                    disabled={row.fixed}
                    onChange={(event) =>
                      row.kind !== 'versions' &&
                      onTick(row.kind, event.target.checked)
                    }
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[13px] font-medium text-ink">
                      {row.title}
                    </span>
                    <span
                      className="truncate text-[12px] text-ink-soft"
                      title={row.detail}
                    >
                      {row.detail}
                    </span>
                    {row.fixed && (
                      <span className="text-[12px] text-ink-soft">
                        Always removed: the copy is written afresh.
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {waiting.map((one) => (
          <p
            key={one.key}
            role={one.failed ? 'alert' : 'status'}
            className="flex items-center justify-between gap-3 text-[12px]"
          >
            <span
              className={`min-w-0 truncate ${one.failed ? 'text-red-600' : 'text-ink-soft'}`}
              title={one.name}
            >
              {one.failed
                ? `${one.name}: ${one.failed}`
                : `Looking through ${one.name}…`}
            </span>
            {one.failed && (
              <button
                type="button"
                onClick={one.onRetry}
                className={smallButton}
              >
                Try Again
              </button>
            )}
          </p>
        ))}
        {empty && (
          <p className="text-[13px] leading-snug text-ink">
            {several
              ? 'Offlane found no metadata in these PDFs.'
              : 'Offlane found no metadata in this PDF.'}
          </p>
        )}
        {rows.length > 0 && (
          <p className="flex gap-2 rounded-lg bg-group px-3 py-2 text-[12px] text-ink">
            <Info size={14} className="mt-px shrink-0 text-ink-soft" />
            The new copy is checked: nothing ticked can be found in it.
          </p>
        )}
      </section>
    </div>
  );
}
