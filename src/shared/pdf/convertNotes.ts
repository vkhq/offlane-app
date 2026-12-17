// SPDX-License-Identifier: GPL-3.0-or-later
// What Convert PDF's page says before a run, so it is read before the
// result is trusted: what the format chosen keeps and loses, and whether a
// PDF is a scan, whose pages are pictures with no text. Pure logic, so the
// unit tests load it; the page reads the pages' text through window.pdf.
import {
  type PageFacts,
  pagesToRecognize,
} from 'offlane-core/shared/text/pdfText';

/** The most pages of a PDF read to tell whether it is a scan: enough to
 *  find text in a document, few enough to be quick on a long one. */
export const MOST_PAGES_CHECKED = 12;

/**
 * The pages to read of a PDF of `count` pages, from 0: all of them, or
 * `most` spread evenly from the first to the last.
 */
export function pagesToCheck(
  count: number,
  most = MOST_PAGES_CHECKED,
): number[] {
  const pages = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const taken = Math.max(1, Math.floor(most));
  if (pages <= taken) return Array.from({ length: pages }, (_, at) => at);
  if (taken === 1) return [0];
  const chosen = new Set<number>();
  for (let at = 0; at < taken; at += 1) {
    chosen.add(Math.round((at * (pages - 1)) / (taken - 1)));
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * What the pages read of a PDF say of it: `all` when every page was read
 * and none has text, but some are pictures (a scan, which the core refuses
 * to convert); `likely` when the same is so of the pages read, but not
 * every page was, so one left unread may have text and the run may go
 * ahead; `some` when some are pictures with no text beside pages with
 * text; and `none` otherwise. Pages with no words that look blank are
 * neither.
 */
export type Scanned = 'all' | 'likely' | 'some' | 'none';

/** What `pages`, read of a PDF of `count` pages, say (see Scanned). */
export function scannedOf(pages: readonly PageFacts[], count: number): Scanned {
  const pictures = pagesToRecognize(pages).length;
  if (pictures === 0) return 'none';
  if (pages.some((page) => page.words > 0)) return 'some';
  return pages.length >= count ? 'all' : 'likely';
}

/**
 * The reading of `key` kept in `kept`, or a new one from `read`. Only a
 * reading that found something is kept: one that failed or found nothing
 * (the file gone, locked, or the PDF reader too busy) is let go of once it
 * settles, so it is asked again the next time.
 */
export function readOnce<T>(
  kept: Map<string, Promise<T | null>>,
  key: string,
  read: () => Promise<T | null>,
): Promise<T | null> {
  const known = kept.get(key);
  if (known) return known;
  const pending = read()
    .catch(() => null)
    .then((found) => {
      if (found === null && kept.get(key) === pending) kept.delete(key);
      return found;
    });
  kept.set(key, pending);
  return pending;
}

/** The formats made of the PDF's text alone, or CSV: a page with no text
 *  is left out of them, where the others keep it as a picture. */
const TEXT_ALONE: readonly string[] = ['Markdown', 'HTML', 'EPUB', 'CSV'];

/** What is said before a run of each format: what may not come out as
 *  it is in the PDF. */
const FORMAT_NOTES: Readonly<Record<string, string>> = {
  PowerPoint: 'Each page becomes a slide.',
  'OpenDocument Presentation': 'Each page becomes a slide.',
  Word: 'Pages may break in other places than in the PDF.',
  RTF: 'Pages may break in other places than in the PDF.',
  'OpenDocument Text': 'Pages may break in other places than in the PDF.',
  Excel: 'Only tables with lines drawn around their cells come out as tables.',
  CSV: 'Only tables with lines drawn around their cells come out as tables.',
  'OpenDocument Spreadsheet':
    'Only tables with lines drawn around their cells come out as tables.',
  Markdown:
    'Only the PDF’s text is kept: pictures, and where things sit on its pages, are left out.',
  HTML: 'Only the PDF’s text is kept: pictures, and where things sit on its pages, are left out.',
  EPUB: 'Only the PDF’s text is kept: pictures, and where things sit on its pages, are left out.',
  'PDF/A':
    'Every page is kept as it is, scans too, in PDF/A-2b, the level most archives ask for.',
};

/** What is said of `format` before a run, or null when nothing need be. */
export const formatNote = (format: string): string | null =>
  Object.hasOwn(FORMAT_NOTES, format) ? FORMAT_NOTES[format] : null;

/** Whether `format` keeps a scan's pages as they are: only an archival
 *  copy does, so only it has nothing to say of one. */
export const keepsScans = (format: string) => format === 'PDF/A';

/**
 * What is said of a PDF named `name` whose pages read were `scanned`,
 * converted to `format`, and whether it is `leftOut` of the run; null
 * when nothing need be.
 */
export function scanNote(
  name: string,
  scanned: Scanned,
  format: string,
  leftOut = false,
): string | null {
  if (scanned === 'none' || keepsScans(format)) return null;
  // One left out of the run (see scansLeftOut) says so, so the button's
  // count and what is run agree with what is said.
  if (scanned === 'all') {
    return `${name} looks like a scan: its pages are pictures with no text, so it can’t be converted${leftOut ? ' and is left out' : ''}. Make a searchable PDF of it first, then convert that.`;
  }
  // Only some of its pages were read: one of the others may have text, so
  // it is said as a likelihood, and the run is left to go ahead. With every
  // page read a picture, it may well be all pictures, which the core
  // refuses: so it is said that it may not convert, not that a little of
  // its text may come through.
  if (scanned === 'likely') {
    return `${name} looks like a scan: the pages checked are pictures with no text, so it may not convert at all. A searchable PDF of it first would give its pages text.`;
  }
  const went = TEXT_ALONE.includes(format)
    ? 'are left out'
    : 'come out as pictures';
  return `Some pages of ${name} are pictures with no text, so they ${went}. A searchable PDF of it would give them text.`;
}

/** What the page read of one PDF: its name, and what its pages are. */
export type ScanReading = { name: string; scanned: Scanned };

/**
 * Why Convert is held, or null: when every PDF added was read and each is
 * a scan read whole (`all`), which the core refuses to convert, so the
 * only way on is a searchable PDF first. One that is only likely a scan,
 * or a PDF that wasn't read (locked, or past the most read), leaves the
 * button be. `count` is how many PDFs were added; an archival copy keeps
 * scans, so it is never held.
 */
export function heldByScans(
  readings: readonly ScanReading[],
  count: number,
  format: string,
): string | null {
  if (keepsScans(format) || count === 0 || readings.length < count) {
    return null;
  }
  if (!readings.every((pdf) => pdf.scanned === 'all')) return null;
  return count === 1
    ? `${readings[0].name} is a scan, so it can’t be converted. Make a searchable PDF of it first.`
    : 'These PDFs are scans, so they can’t be converted. Make searchable PDFs of them first.';
}

/**
 * The PDFs of the `count` added that Convert leaves out of its run and of
 * its button's count ("Convert 2 PDFs" for three, one a scan): those read
 * whole as scans, which the core refuses, so a run on one only fails.
 * None while every one is such a scan, as Convert is then held (see
 * heldByScans), nor for an archival copy, which keeps scans.
 */
export function scansLeftOut<R extends ScanReading>(
  readings: readonly R[],
  count: number,
  format: string,
): R[] {
  if (keepsScans(format)) return [];
  const scans = readings.filter((pdf) => pdf.scanned === 'all');
  return scans.length < count ? scans : [];
}

/** Said under a run's results of a PDF named `name` that Convert left out
 *  of it (see scansLeftOut), so a file added and not run is accounted
 *  for. */
export const scanLeftOutNote = (name: string) =>
  `${name} was left out: it’s a scan with no text.`;

/** Said on a converted file when the page found its PDF to be a scan and
 *  the core's note doesn't say so: the core may have made a file with
 *  little or no text in it. */
export const LITTLE_TEXT =
  'Little or none of its text may have come through: the pages checked are pictures with no text.';

/** How the core's note on a converted file says that pages of its PDF are
 *  pictures with no text: "1 page is a picture with no text, …" or "18
 *  pages are pictures with no text, …". It says it after reading every
 *  page, and only of a PDF it converted, which had text on others. */
const PICTURE_PAGES =
  /\b(?:1 page is a picture|\d+ pages are pictures) with no text\b/;

/** Whether the core's `note` on a run says that pages of its PDF are
 *  pictures with no text. */
export const notesPicturePages = (note: string | undefined): boolean =>
  note !== undefined && PICTURE_PAGES.test(note);

/** How the core says it refused to make slides of a PDF whose text the
 *  Office document converter left out, as it does with a scan that has a
 *  text layer: "…, so no presentation was made. Convert it to Word or
 *  Markdown instead: both keep its text." */
const NO_SLIDES = /\bso no presentation was made\b/;

/** What a failed run that was refused as slides offers: Word keeps the
 *  text, as a scan's text layer is made into a document. */
export const CONVERT_TO_WORD = { label: 'Convert to Word', format: 'Word' };

/** Whether `run` failed as the core refused to make slides of its PDF
 *  (see NO_SLIDES): Convert to Word then runs it again with Word. */
export const slidesRefused = (run: { status: string; error?: string }) =>
  run.status === 'failed' &&
  typeof run.error === 'string' &&
  NO_SLIDES.test(run.error);

/**
 * What a run refused as slides (see slidesRefused) offers on its card:
 * Convert to Word, which runs `again` with Word on the PDFs refused so,
 * and only on those: a PDF of the same run that converted is left as it
 * is. Null for any other run, or with no way to run again.
 */
export function convertToWord<R extends { status: string; error?: string }>(
  run: R,
  again:
    | ((patch: { format: string }, which: (job: R) => boolean) => void)
    | null,
): { action: { label: string; run: () => void } } | null {
  if (!again || !slidesRefused(run)) return null;
  return {
    action: {
      label: CONVERT_TO_WORD.label,
      run: () => again({ format: CONVERT_TO_WORD.format }, slidesRefused),
    },
  };
}

/**
 * The PDFs of `readings` whose run failed, with its card under Before You
 * Convert already saying why and offering Make Searchable PDF (see
 * resultScanHelp): Before You Convert says no more of them than a line, as
 * saying it all again, button and all, would only repeat the card. A run
 * refused as slides offers Convert to Word on its card instead, so its PDF
 * is said in full. None before any run.
 */
export function failedOnCards<R extends ScanReading>(
  runs: readonly {
    status: string;
    input: string;
    outputs: readonly string[];
    error?: string;
  }[],
  readings: readonly R[],
): R[] {
  const found = new Set<R>();
  for (const run of runs) {
    if (run.status !== 'failed' || slidesRefused(run)) continue;
    const help = resultScanHelp(run, readings);
    if (help) found.add(help.reading);
  }
  return readings.filter((pdf) => found.has(pdf));
}

/** What Before You Convert says of a PDF whose failed run's card says why
 *  (see failedOnCards), in place of its note. */
export const failedOnCardNote = (name: string) =>
  `${name} wasn’t converted: its card below says why.`;

/** How the core's note on a converted file says that the document was
 *  made of the PDF's text layer, as its scans with one, or the whole
 *  PDF, came back from the converter without their text: one sentence,
 *  first in the note. */
const FROM_TEXT_LAYER =
  /(?:Some pages were scans with a text layer|The Office document converter gave back no text)\b[^.]*\./;

/**
 * The core's `note` on a converted file in lines: its sentence on a
 * document made of the PDF's text layer (see FROM_TEXT_LAYER) on a line
 * of its own, apart from the rest ("Pages may break in other places than
 * in the PDF."), which is about something else; the note as it is when
 * it has no such sentence.
 */
export function convertNoteLines(note: string): string[] {
  const found = FROM_TEXT_LAYER.exec(note);
  if (!found) return [note];
  const rest = (
    note.slice(0, found.index) + note.slice(found.index + found[0].length)
  )
    .replace(/\s+/g, ' ')
    .trim();
  return rest ? [found[0], rest] : [found[0]];
}

/**
 * How a run's card warns of a scan: with LITTLE_TEXT (`own`); by the
 * core's own note alone (`core`), which says how many pages are pictures
 * and so that the others had text, the run still counted as warned of; or
 * not at all (null).
 */
export type ScanWarning = 'own' | 'core' | null;

/**
 * What a run's card says and offers beyond the core's own words, from what
 * the page read of its PDF (`input`, by name; a name that more than one
 * PDF added has is left alone, as which was run can't be told):
 *
 * - a run that failed on a PDF with pages of pictures offers a searchable
 *   PDF, as its error names one;
 * - one done but for an archival copy (a .pdf) on a PDF that is all, or
 *   likely all, pictures warns that little text may have come through,
 *   unless the core's note already says which pages are pictures, and
 *   offers one; on a PDF with some such pages, only offers one, as the
 *   core's note says which.
 *
 * Null when there is nothing to add.
 */
export function resultScanHelp<R extends ScanReading>(
  run: {
    status: string;
    input: string;
    outputs: readonly string[];
    note?: string;
  },
  readings: readonly R[],
): { reading: R; warn: ScanWarning } | null {
  const named = readings.filter((pdf) => pdf.name === run.input);
  if (named.length !== 1) return null;
  const [reading] = named;
  if (reading.scanned === 'none') return null;
  if (run.status === 'failed') return { reading, warn: null };
  if (run.status !== 'done' || run.outputs.length === 0) return null;
  if (run.outputs.every((name) => /\.pdf$/i.test(name))) return null;
  if (reading.scanned === 'some') return { reading, warn: null };
  return { reading, warn: notesPicturePages(run.note) ? 'core' : 'own' };
}
