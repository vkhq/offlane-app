// SPDX-License-Identifier: GPL-3.0-or-later
// What Convert PDF's page says before its button: what the format chosen
// keeps and loses, and which PDFs are scans, with a button that opens
// Extract Text on them to make searchable PDFs first. Said here, before a
// run, so it is read before the result is trusted; the run's own note says
// the same of what it made, on its card.

import {
  formatNote,
  heldByScans,
  keepsScans,
  scanNote,
  scansLeftOut,
} from '../../../shared/pdf/convertNotes';
import { type ToolPreviewProps, styles } from '../../ui';
import {
  makeSearchableLabel,
  useMakeSearchable,
  useScanReadings,
} from './scans';

export function BeforeConverting({ files, values }: ToolPreviewProps) {
  const format = typeof values.format === 'string' ? values.format : '';
  const { reading, pdfs, count } = useScanReadings(files);
  const makeSearchable = useMakeSearchable();
  // Those Convert leaves out of its run, as its button does.
  const leftOut = new Set(
    scansLeftOut(pdfs, count, format).map((pdf) => pdf.token),
  );
  const said = pdfs.flatMap((pdf) => {
    const note = scanNote(
      pdf.name,
      pdf.scanned,
      format,
      leftOut.has(pdf.token),
    );
    return note ? [{ pdf, note }] : [];
  });
  const scans = said.map(({ pdf }) => pdf);
  const note = formatNote(format);
  // With Convert held, as every PDF is a scan, this is the way on: it
  // looks like the main button. Otherwise it is a button beside it.
  const only = heldByScans(pdfs, count, format) !== null;

  return (
    <div className="flex flex-col items-start gap-1.5 rounded-2xl bg-canvas px-4 py-2.5 text-[13px] text-ink-soft shadow-card">
      {/* Only the words are read out as they change, not the button. */}
      <div role="status" className="flex flex-col gap-1.5">
        {note && <p>{note}</p>}
        {reading && !keepsScans(format) && <p>Checking for scans…</p>}
        {said.map(({ pdf, note: scanned }) => (
          <p key={pdf.token} className="text-ink">
            {scanned}
          </p>
        ))}
      </div>
      {scans.length > 0 && (
        <button
          type="button"
          onClick={() => makeSearchable(scans)}
          className={`${only ? styles.goButton : styles.button} mt-1`}
        >
          {makeSearchableLabel(scans.length)}
        </button>
      )}
    </div>
  );
}
