// SPDX-License-Identifier: GPL-3.0-or-later
// What Convert PDF's page says before its button: what the format chosen
// keeps and loses, and which PDFs are scans, with a button that opens
// Extract Text on them to make searchable PDFs first. Said here, before a
// run, so it is read before the result is trusted; the run's own note says
// the same of what it made, on its card.
//
// Whether a PDF is a scan is read from the text of some of its pages,
// through window.pdf, as any PDF screen reads it: the page is given ids and
// words, never the file's path or its bytes.

import { useContext, useEffect, useState } from 'react';

import type { PageFacts } from 'offlane-core/shared/text/pdfText';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import {
  formatNote,
  keepsScans,
  pagesToCheck,
  scanNote,
  scannedOf,
} from '../../../shared/pdf/convertNotes';
import { OpenSeededContext, type ToolPreviewProps, styles } from '../../ui';

/** The most PDFs read for scans: past it, the rest are left unread. */
const MOST_FILES_CHECKED = 20;

/** What reading a PDF found: its name and size, and what its pages are. */
type Checked = {
  token: string;
  name: string;
  bytes: number;
  scanned: 'all' | 'some' | 'none';
};

/** Each PDF's reading, by its saved file's token, read once a page. */
const checked = new Map<string, Promise<Checked | null>>();

/**
 * Reads some pages of the PDF `token` names, and lets go of it. Null for
 * one that can't be read now: locked, damaged or gone. A locked one is
 * left to the run, which says so once its password is given.
 */
async function check(token: string): Promise<Checked | null> {
  const opened = await window.pdf.open(token);
  if (opened.state === 'locked') {
    window.pdf.close(opened.id);
    return null;
  }
  if (opened.state !== 'ready') return null;
  const { info } = opened;
  try {
    const facts: PageFacts[] = [];
    for (const page of pagesToCheck(info.pages.length)) {
      const text = await window.pdf.text(info.id, page);
      facts.push({
        words: text.words.length,
        blank: text.blank,
        scanned: text.scanned,
      });
    }
    return {
      token,
      name: info.name,
      bytes: info.bytes,
      scanned: scannedOf(facts),
    };
  } finally {
    window.pdf.close(info.id);
  }
}

/** A PDF's reading, asked once for each token; a failed one is asked
 *  again the next time, as the file may be back. */
function checkOnce(token: string): Promise<Checked | null> {
  let pending = checked.get(token);
  if (!pending) {
    pending = check(token).catch(() => {
      checked.delete(token);
      return null;
    });
    checked.set(token, pending);
  }
  return pending;
}

/** The tokens of the dropped or picked files, each once: a later step's
 *  files are an earlier run's results, which have no token, and aren't
 *  read. */
const tokensOf = (files: readonly MediaRef[]) => [
  ...new Set(
    files.flatMap((file) => (file.source === 'file' ? [file.token] : [])),
  ),
];

export function BeforeConverting({ files, values }: ToolPreviewProps) {
  const format = typeof values.format === 'string' ? values.format : '';
  const openSeeded = useContext(OpenSeededContext);
  const tokens = tokensOf(files).slice(0, MOST_FILES_CHECKED);
  // Read again only when the files are others: a new list of the same
  // files comes with every change of an option.
  const tokensKey = tokens.join('\n');
  const [found, setFound] = useState<{
    key: string;
    pdfs: Checked[];
  } | null>(null);
  useEffect(() => {
    let live = true;
    // One after another, so a pile of PDFs doesn't hold up the PDF worker
    // the other screens read pages with; none once the files have changed.
    const read = async () => {
      const pdfs: Checked[] = [];
      for (const token of tokens) {
        if (!live) return;
        const pdf = await checkOnce(token);
        if (pdf) pdfs.push(pdf);
      }
      if (live) setFound({ key: tokensKey, pdfs });
    };
    read().catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokensKey]);

  const reading = tokens.length > 0 && found?.key !== tokensKey;
  const pdfs = found?.key === tokensKey ? found.pdfs : [];
  const said = pdfs.flatMap((pdf) => {
    const note = scanNote(pdf.name, pdf.scanned, format);
    return note ? [{ pdf, note }] : [];
  });
  const scans = said.map(({ pdf }) => pdf);
  const note = formatNote(format);

  // Extract Text, set to make searchable PDFs, with the scans added: what
  // it makes leads on to Convert PDF in What's Next?.
  const makeSearchable = () => {
    const items: SavedFile[] = scans.map((pdf) => ({
      kind: 'saved-file',
      token: pdf.token,
      name: pdf.name,
      size: pdf.bytes,
      type: 'application/pdf',
    }));
    openSeeded('/extract-text', {
      items,
      opened: true,
      values: { format: 'Searchable PDF' },
    });
  };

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
          onClick={makeSearchable}
          className={`${styles.smallButton} mt-1`}
        >
          {scans.length === 1 ? 'Make Searchable PDF' : 'Make Searchable PDFs'}
        </button>
      )}
    </div>
  );
}
