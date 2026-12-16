// What Convert PDF's page says before a run: the format's note, which pages
// of a long PDF are read for scans, and what is said of one.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  FORMAT_NAMES,
  options,
} from 'offlane-core/tools/documents/convert-pdf/options';
import {
  MOST_PAGES_CHECKED,
  formatNote,
  keepsScans,
  pagesToCheck,
  readOnce,
  scanNote,
  scannedOf,
} from '../../shared/pdf/convertNotes';

describe('each PDF is read for scans once', () => {
  test('a reading that found something is kept', async () => {
    const kept = new Map<string, Promise<string | null>>();
    let reads = 0;
    const read = async () => {
      reads += 1;
      return 'scan';
    };
    assert.equal(await readOnce(kept, 'a', read), 'scan');
    assert.equal(await readOnce(kept, 'a', read), 'scan');
    assert.equal(reads, 1);
  });

  test('one that found nothing, or failed, is read again', async () => {
    const kept = new Map<string, Promise<string | null>>();
    let reads = 0;
    // The file was gone, or the PDF reader too busy: nothing, not an error.
    const nothing = async () => {
      reads += 1;
      return null;
    };
    assert.equal(await readOnce(kept, 'a', nothing), null);
    assert.equal(await readOnce(kept, 'a', nothing), null);
    assert.equal(reads, 2);
    assert.equal(kept.size, 0);
    const failing = async (): Promise<string | null> => {
      throw new Error('busy');
    };
    assert.equal(await readOnce(kept, 'b', failing), null);
    assert.equal(kept.size, 0);
    assert.equal(await readOnce(kept, 'b', async () => 'back'), 'back');
  });

  test('two asking at once share one reading', async () => {
    const kept = new Map<string, Promise<string | null>>();
    let reads = 0;
    const read = async () => {
      reads += 1;
      return 'text';
    };
    await Promise.all([readOnce(kept, 'a', read), readOnce(kept, 'a', read)]);
    assert.equal(reads, 1);
  });
});

const text = { words: 40, blank: false, scanned: false };
const picture = { words: 0, blank: false, scanned: true };
const blank = { words: 0, blank: true, scanned: false };

describe('what Convert PDF says before a run', () => {
  test('every format its options offer has a note', () => {
    assert.deepEqual(options.format.options, FORMAT_NAMES);
    for (const format of FORMAT_NAMES) {
      assert.ok(formatNote(format), format);
    }
    assert.equal(formatNote('Pages'), null);
    // A name every object has isn't a format.
    assert.equal(formatNote('constructor'), null);
  });

  test('documents warn of page breaks, sheets of tables without lines', () => {
    for (const format of ['Word', 'RTF', 'OpenDocument Text']) {
      assert.match(formatNote(format) ?? '', /Pages may break/, format);
    }
    for (const format of ['Excel', 'CSV', 'OpenDocument Spreadsheet']) {
      assert.match(formatNote(format) ?? '', /lines drawn around/, format);
    }
    for (const format of ['Markdown', 'HTML', 'EPUB']) {
      assert.match(formatNote(format) ?? '', /Only the PDF’s text/, format);
    }
  });

  test('a short PDF is read whole, a long one at pages spread through it', () => {
    assert.deepEqual(pagesToCheck(0), []);
    assert.deepEqual(pagesToCheck(3), [0, 1, 2]);
    assert.equal(pagesToCheck(MOST_PAGES_CHECKED).length, MOST_PAGES_CHECKED);
    const long = pagesToCheck(500);
    assert.equal(long.length, MOST_PAGES_CHECKED);
    assert.equal(long[0], 0);
    assert.equal(long.at(-1), 499);
    assert.deepEqual(
      long,
      [...long].sort((a, b) => a - b),
    );
    assert.deepEqual(pagesToCheck(13, 4), [0, 4, 8, 12]);
    assert.deepEqual(pagesToCheck(10, 1), [0]);
    // What isn't a count reads nothing.
    assert.deepEqual(pagesToCheck(Number.NaN), []);
    assert.deepEqual(pagesToCheck(-2), []);
  });

  test('a scan is pages of pictures with no text', () => {
    assert.equal(scannedOf([picture, picture], 2), 'all');
    assert.equal(scannedOf([picture, blank], 2), 'all');
    assert.equal(scannedOf([text, picture], 2), 'some');
    assert.equal(scannedOf([text, blank], 2), 'none');
    // A PDF of blank pages has nothing to say of scans: the run says it
    // found no text.
    assert.equal(scannedOf([blank], 1), 'none');
    assert.equal(scannedOf([], 0), 'none');
  });

  test('a long PDF read in part is only likely a scan', () => {
    // Twelve pages of five hundred read, none with text: one of the others
    // may have some.
    const read = pagesToCheck(500).map(() => picture);
    assert.equal(scannedOf(read, 500), 'likely');
    // Read whole, it is one.
    const whole = pagesToCheck(MOST_PAGES_CHECKED).map(() => picture);
    assert.equal(scannedOf(whole, MOST_PAGES_CHECKED), 'all');
    // Text on a page read says so, whatever was left unread.
    assert.equal(scannedOf([picture, text], 500), 'some');
  });

  test('a scan is said with what to do, unless it is kept as it is', () => {
    const all = scanNote('Lease.pdf', 'all', 'Word');
    assert.match(all ?? '', /^Lease\.pdf looks like a scan/);
    assert.match(all ?? '', /searchable PDF/);
    assert.equal(scanNote('Lease.pdf', 'none', 'Word'), null);
  });

  test('only a PDF read whole is said not to convert', () => {
    // Every page read, none with text: the core refuses it.
    assert.match(
      scanNote('Lease.pdf', 'all', 'Word') ?? '',
      /can’t be converted/,
    );
    // Some pages read: said as a likelihood, with a searchable PDF still
    // offered (a note is what the page offers Make Searchable PDF for),
    // and never that it can't be converted, as the run may go ahead.
    const likely = scanNote('Report.pdf', 'likely', 'Word') ?? '';
    assert.match(likely, /^Report\.pdf looks like a scan/);
    assert.match(likely, /may keep little of its text/);
    assert.match(likely, /searchable PDF/);
    assert.doesNotMatch(likely, /can’t/);
    assert.equal(scanNote('Report.pdf', 'likely', 'PDF/A'), null);
    // An archival copy keeps every page as it is.
    assert.ok(keepsScans('PDF/A'));
    assert.equal(scanNote('Lease.pdf', 'all', 'PDF/A'), null);
    assert.equal(scanNote('Lease.pdf', 'some', 'PDF/A'), null);
  });

  test('pages of pictures are left out of text, and kept elsewhere', () => {
    for (const format of ['Markdown', 'HTML', 'EPUB', 'CSV']) {
      assert.match(
        scanNote('a.pdf', 'some', format) ?? '',
        /are left out/,
        format,
      );
    }
    for (const format of ['Word', 'Excel', 'PowerPoint']) {
      assert.match(
        scanNote('a.pdf', 'some', format) ?? '',
        /come out as pictures/,
        format,
      );
    }
  });
});
