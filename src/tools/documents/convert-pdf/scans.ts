// SPDX-License-Identifier: GPL-3.0-or-later
// What Convert PDF's page reads of the PDFs added, to tell which are scans,
// whose pages are pictures with no text: before a run (BeforeConverting),
// to hold its button (useHeld), and on its results' cards (useResultHelp).
// Read through window.pdf, as any PDF screen reads a PDF: the page is given
// ids and words, never the file's path or its bytes.

import { useContext, useEffect, useState } from 'react';

import type { PageFacts } from 'offlane-core/shared/text/pdfText';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import {
  type ScanReading,
  pagesToCheck,
  readOnce,
  scannedOf,
} from '../../../shared/pdf/convertNotes';
import { OpenSeededContext } from '../../ui';

/** The most PDFs read for scans: past it, the rest are left unread. */
const MOST_FILES_CHECKED = 20;

/** What reading a PDF found: its token and size too, to open it again. */
export type Checked = ScanReading & { token: string; bytes: number };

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
      scanned: scannedOf(facts, info.pages.length),
    };
  } finally {
    window.pdf.close(info.id);
  }
}

/** A PDF's reading, asked once for each token; one that couldn't be read
 *  is asked again the next time, as the file may be back. */
const checkOnce = (token: string) =>
  readOnce(checked, token, () => check(token));

/** The tokens of the dropped or picked files, each once: a later step's
 *  files are an earlier run's results, which have no token, and aren't
 *  read. */
const tokensOf = (files: readonly MediaRef[]) => [
  ...new Set(
    files.flatMap((file) => (file.source === 'file' ? [file.token] : [])),
  ),
];

/**
 * What was read of the PDFs added: `reading` until all are, then `pdfs`,
 * those that could be read, and `count`, how many were added.
 */
export function useScanReadings(files: readonly MediaRef[]): {
  reading: boolean;
  pdfs: Checked[];
  count: number;
} {
  const all = tokensOf(files);
  const tokens = all.slice(0, MOST_FILES_CHECKED);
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
  const done = found?.key === tokensKey;
  return {
    reading: tokens.length > 0 && !done,
    pdfs: done ? found.pdfs : [],
    // All of them, read or not: past the most read, some are left unread.
    count: all.length,
  };
}

/**
 * Opens Extract Text, set to make searchable PDFs, with `pdfs` added: what
 * it makes leads on to Convert PDF in What's Next?.
 */
export function useMakeSearchable(): (pdfs: readonly Checked[]) => void {
  const openSeeded = useContext(OpenSeededContext);
  return (pdfs) => {
    const items: SavedFile[] = pdfs.map((pdf) => ({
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
}

/** Make Searchable PDF's words, for one PDF or several. */
export const makeSearchableLabel = (count: number) =>
  count === 1 ? 'Make Searchable PDF' : 'Make Searchable PDFs';
