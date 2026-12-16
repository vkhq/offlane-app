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
 * converted to `format`; null when nothing need be.
 */
export function scanNote(
  name: string,
  scanned: Scanned,
  format: string,
): string | null {
  if (scanned === 'none' || keepsScans(format)) return null;
  if (scanned === 'all') {
    return `${name} looks like a scan: its pages are pictures with no text, so it can’t be converted. Make a searchable PDF of it first, then convert that.`;
  }
  // Only some of its pages were read: one of the others may have text, so
  // it is said as a likelihood, and the run is left to go ahead.
  if (scanned === 'likely') {
    return `${name} looks like a scan: the pages checked are pictures with no text, so converting it may keep little of its text. A searchable PDF of it first would give its pages text.`;
  }
  const went = TEXT_ALONE.includes(format)
    ? 'are left out'
    : 'come out as pictures';
  return `Some pages of ${name} are pictures with no text, so they ${went}. A searchable PDF of it would give them text.`;
}
