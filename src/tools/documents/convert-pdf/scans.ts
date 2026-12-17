// SPDX-License-Identifier: GPL-3.0-or-later
// What Convert PDF's page reads of the PDFs added, to tell which are scans,
// whose pages are pictures with no text: before a run (BeforeConverting),
// to hold its button (useHeld), and on its results' cards (useResultHelp).
// The same is read of an earlier run's PDFs when Convert PDF is a step of a
// workflow. Read through window.pdf, as any PDF screen reads a PDF: the
// page is given ids and words, never the file's path or its bytes.

import { useContext, useEffect, useState } from 'react';

import type { PageFacts } from 'offlane-core/shared/text/pdfText';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import {
  type ScanReading,
  pagesToCheck,
  readOnce,
  scannedOf,
} from '../../../shared/pdf/convertNotes';
import { OpenSeededContext, refKey } from '../../ui';

/** The most PDFs read for scans: past it, the rest are left unread. */
const MOST_FILES_CHECKED = 20;

/** What reading a PDF found: how a tool's useLeftOut names it (see
 *  refKey), and its token and size too, to open it again. */
export type Checked = ScanReading & {
  key: string;
  token: string;
  bytes: number;
};

/** A PDF the page can read: one dropped or picked, or an earlier run's. A
 *  download isn't one main gives again. */
type Readable = Exclude<MediaRef, { source: 'download' }>;

/** Each PDF's reading, by its key (see refKey), read once a page. */
const checked = new Map<string, Promise<Checked | null>>();

/**
 * Reads some pages of the PDF `ref` names, and lets go of it. Null for
 * one that can't be read now: locked, damaged or gone. A locked one is
 * left to the run, which says so once its password is given. An earlier
 * run's PDF is given by main as a token first, as What's Next? gives one.
 */
async function check(ref: Readable): Promise<Checked | null> {
  const token =
    ref.source === 'file'
      ? ref.token
      : (await window.tools.outputFile(ref.jobId, ref.index)).token;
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
      key: refKey(ref),
      token,
      name: info.name,
      bytes: info.bytes,
      scanned: scannedOf(facts, info.pages.length),
    };
  } finally {
    window.pdf.close(info.id);
  }
}

/** A PDF's reading, asked once for each; one that couldn't be read is
 *  asked again the next time, as the file may be back. */
const checkOnce = (ref: Readable) =>
  readOnce(checked, refKey(ref), () => check(ref));

/** The PDFs the page can read of `files`, each once: those dropped or
 *  picked, and an earlier run's (a step's). */
const readableOf = (files: readonly MediaRef[]) => {
  const found = new Map<string, Readable>();
  for (const file of files) {
    if (file.source !== 'download') found.set(refKey(file), file);
  }
  return [...found.values()];
};

/**
 * What was read of the PDFs added: `reading` until all are, then `pdfs`,
 * those that could be read, and `count`, how many were added.
 */
export function useScanReadings(files: readonly MediaRef[]): {
  reading: boolean;
  pdfs: Checked[];
  count: number;
} {
  const all = readableOf(files);
  const refs = all.slice(0, MOST_FILES_CHECKED);
  // Read again only when the files are others: a new list of the same
  // files comes with every change of an option.
  const tokensKey = refs.map(refKey).join('\n');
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
      for (const ref of refs) {
        if (!live) return;
        const pdf = await checkOnce(ref);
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
    reading: refs.length > 0 && !done,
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
