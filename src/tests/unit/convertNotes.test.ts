// What Convert PDF's page says before a run: the format's note, which pages
// of a long PDF are read for scans, and what is said of one.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  FORMAT_NAMES,
  options,
} from 'offlane-core/tools/documents/convert-pdf/options';
import {
  CONVERT_TO_WORD,
  MOST_PAGES_CHECKED,
  LITTLE_TEXT,
  convertNoteLines,
  convertToWord,
  failedOnCardNote,
  failedOnCards,
  slidesRefused,
  formatNote,
  heldByScans,
  notesPicturePages,
  keepsScans,
  pagesToCheck,
  readOnce,
  resultScanHelp,
  scanLeftOutNote,
  scanNote,
  scansLeftOut,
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
    assert.match(likely, /may not convert at all/);
    assert.doesNotMatch(likely, /little of its text/);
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

describe('Convert PDF with scans among its files', () => {
  const lease = { name: 'Lease.pdf', scanned: 'all' as const };
  const deed = { name: 'Deed.pdf', scanned: 'all' as const };
  const report = { name: 'Report.pdf', scanned: 'likely' as const };
  const letter = { name: 'Letter.pdf', scanned: 'none' as const };

  test('Convert is held only while every PDF is a scan read whole', () => {
    assert.match(
      heldByScans([lease], 1, 'Word') ?? '',
      /^Lease\.pdf is a scan/,
    );
    assert.match(heldByScans([lease, deed], 2, 'Excel') ?? '', /scans/);
    // One that may convert, or one with text, leaves the button be.
    assert.equal(heldByScans([lease, report], 2, 'Word'), null);
    assert.equal(heldByScans([lease, letter], 2, 'Word'), null);
    // One that wasn't read (locked, or past the most read) might convert.
    assert.equal(heldByScans([lease], 2, 'Word'), null);
    // An archival copy keeps scans; nothing added holds nothing.
    assert.equal(heldByScans([lease], 1, 'PDF/A'), null);
    assert.equal(heldByScans([], 0, 'Word'), null);
  });

  test('Convert runs on, and counts, only the PDFs it can convert', () => {
    // A short scan beside a PDF with text: the scan is left out.
    assert.deepEqual(scansLeftOut([lease, letter], 2, 'Word'), [lease]);
    assert.deepEqual(scansLeftOut([lease, deed, letter], 3, 'Excel'), [
      lease,
      deed,
    ]);
    // One only likely a scan may convert, and is counted.
    assert.deepEqual(scansLeftOut([report, letter], 2, 'Word'), []);
    // Every PDF a scan: Convert is held, and counts them all.
    assert.deepEqual(scansLeftOut([lease, deed], 2, 'Word'), []);
    // A PDF not read yet, or past the most read, is still counted.
    assert.deepEqual(scansLeftOut([lease], 2, 'Word'), [lease]);
    // An archival copy keeps scans as they are.
    assert.deepEqual(scansLeftOut([lease, letter], 2, 'PDF/A'), []);
  });

  test('under its results, a run says which scan it left out', () => {
    assert.equal(
      scanLeftOutNote('scan.pdf'),
      'scan.pdf was left out: it’s a scan with no text.',
    );
  });

  test('a scan left out of the run says so', () => {
    assert.match(
      scanNote('Lease.pdf', 'all', 'Word', true) ?? '',
      /can’t be converted and is left out\./,
    );
    // Held, with every PDF a scan, nothing is run to leave it out of.
    assert.doesNotMatch(scanNote('Lease.pdf', 'all', 'Word') ?? '', /left out/);
  });

  test('a failed run on a scan offers a searchable PDF', () => {
    const failed = { status: 'failed', input: 'Lease.pdf', outputs: [] };
    assert.deepEqual(resultScanHelp(failed, [lease, letter]), {
      reading: lease,
      warn: null,
    });
    // One on a PDF with text has nothing to add.
    const other = { ...failed, input: 'Letter.pdf' };
    assert.equal(resultScanHelp(other, [lease, letter]), null);
  });

  test('a file made of a scan is warned of, not said to be fine', () => {
    const done = {
      status: 'done',
      input: 'Report.pdf',
      outputs: ['Report.docx'],
    };
    assert.deepEqual(resultScanHelp(done, [report]), {
      reading: report,
      warn: 'own',
    });
    assert.match(LITTLE_TEXT, /Little or none of its text/);
    // Some pages of pictures: the core's note says which; only the offer.
    const some = { name: 'Report.pdf', scanned: 'some' as const };
    assert.deepEqual(resultScanHelp(done, [some]), {
      reading: some,
      warn: null,
    });
    // An archival copy keeps scans as they are.
    const pdfa = { ...done, outputs: ['Report-pdfa.pdf'] };
    assert.equal(resultScanHelp(pdfa, [report]), null);
    // Still under way, or a name two PDFs share: nothing to add.
    assert.equal(
      resultScanHelp({ ...done, status: 'running', outputs: [] }, [report]),
      null,
    );
    assert.equal(
      resultScanHelp(done, [report, { ...report, scanned: 'none' }]),
      null,
    );
  });

  test('a scan the core’s note already speaks of is warned of once', () => {
    // A long scan read in part: the core reads every page, finds text on
    // some and says how many are pictures, so the page adds no line of its
    // own, nor says little or none came through, but still counts it as
    // warned of.
    const note =
      '18 pages are pictures with no text, so they came out as pictures. Extract Text’s Searchable PDF can give them text first. Pages may break in other places than in the PDF.';
    const done = {
      status: 'done',
      input: 'Report.pdf',
      outputs: ['Report.docx'],
      note,
    };
    assert.deepEqual(resultScanHelp(done, [report]), {
      reading: report,
      warn: 'core',
    });
    // One page, and the words of a format of text alone, too.
    assert.ok(
      notesPicturePages(
        '1 page is a picture with no text, so it was left out. Extract Text’s Searchable PDF can give it text first.',
      ),
    );
    // A note of something else leaves the page's own line.
    const other = {
      ...done,
      note: 'Pages may break in other places than in the PDF.',
    };
    assert.deepEqual(resultScanHelp(other, [report]), {
      reading: report,
      warn: 'own',
    });
    assert.equal(notesPicturePages(undefined), false);
    assert.equal(notesPicturePages(''), false);
  });
});

describe('the core’s note on a converted file, in lines', () => {
  const breaks = 'Pages may break in other places than in the PDF.';
  const scans =
    'Some pages were scans with a text layer, so the document was built from their text; their layout isn’t kept.';
  const whole =
    'The Office document converter gave back no text, so this document was made of the PDF’s own text instead: each page’s text, then a picture of each scanned page.';

  test('a document made of a text layer says so on a line of its own', () => {
    assert.deepEqual(convertNoteLines(`${scans} ${breaks}`), [scans, breaks]);
    assert.deepEqual(convertNoteLines(`${whole} ${breaks}`), [whole, breaks]);
    // What follows stays together, after it.
    const left =
      'The picture of 1 page couldn’t be kept, so only its text is there.';
    assert.deepEqual(convertNoteLines(`${scans} ${breaks} ${left}`), [
      scans,
      `${breaks} ${left}`,
    ]);
    assert.deepEqual(convertNoteLines(scans), [scans]);
  });

  test('any other note is one line, as the core gave it', () => {
    assert.deepEqual(convertNoteLines(breaks), [breaks]);
    assert.deepEqual(convertNoteLines('Saved as PDF/A-2b.'), [
      'Saved as PDF/A-2b.',
    ]);
  });
});

describe('a PDF refused as slides', () => {
  // The core's words, when the converter leaves a PDF's text out of its
  // slides, as with a scan that has a text layer.
  const refusal =
    'The Office document converter left out the text of scan.pdf, so no presentation was made. Convert it to Word or Markdown instead: both keep its text.';

  test('is told apart from any other failure', () => {
    assert.equal(slidesRefused({ status: 'failed', error: refusal }), true);
    assert.equal(
      slidesRefused({
        status: 'failed',
        error:
          'No table was found in scan.pdf, so no spreadsheet was made. Only tables with lines drawn around their cells come out as tables.',
      }),
      false,
    );
    assert.equal(slidesRefused({ status: 'failed' }), false);
    // Only a run that failed: an error kept from before doesn't count.
    assert.equal(slidesRefused({ status: 'done', error: refusal }), false);
    assert.equal(slidesRefused({ status: 'running', error: refusal }), false);
  });

  test('is converted to Word instead, a format of Convert PDF’s', () => {
    assert.equal(CONVERT_TO_WORD.label, 'Convert to Word');
    assert.ok(options.format.options.includes(CONVERT_TO_WORD.format));
    assert.ok(FORMAT_NAMES.includes(CONVERT_TO_WORD.format as 'Word'));
  });
});

describe('Convert to Word, on a PDF refused as slides', () => {
  type Run = { status: string; input: string; error?: string };
  const refused: Run = {
    status: 'failed',
    input: 'scan.pdf',
    error:
      'The Office document converter left out the text of scan.pdf, so no presentation was made. Convert it to Word or Markdown instead: both keep its text.',
  };
  const converted: Run = { status: 'done', input: 'text.pdf' };
  const broken: Run = { status: 'failed', input: 'bad.pdf', error: 'Damaged.' };

  test('is offered whenever the refusal shows and the files can run again', () => {
    // Beside a PDF of the same run that converted: the page is then kept
    // as that run's record, and still offers it.
    const asked: { format: string }[] = [];
    const help = convertToWord(refused, (patch) => asked.push(patch));
    assert.equal(help?.action.label, 'Convert to Word');
    help?.action.run();
    assert.deepEqual(asked, [{ format: 'Word' }]);
    // Not on any other run, nor once its files are gone.
    assert.equal(
      convertToWord(converted, () => {}),
      null,
    );
    assert.equal(
      convertToWord(broken, () => {}),
      null,
    );
    assert.equal(convertToWord(refused, null), null);
  });

  test('runs again only the PDFs refused, not those converted', () => {
    let which: ((job: Run) => boolean) | undefined;
    convertToWord(refused, (_, picked) => {
      which = picked;
    })?.action.run();
    assert.ok(which);
    const runs = [refused, converted, broken];
    assert.deepEqual(
      runs.filter((run) => which?.(run)).map((run) => run.input),
      ['scan.pdf'],
    );
  });
});

describe('Before You Convert, after a run on a scan failed', () => {
  // A long scan read in part: Convert runs on it, and the core refuses it.
  const scan = { name: 'Scan.pdf', scanned: 'likely' as const };
  const letter = { name: 'Letter.pdf', scanned: 'none' as const };
  const failed = {
    status: 'failed',
    input: 'Scan.pdf',
    outputs: [],
    error:
      'Scan.pdf has no text to convert: its pages are pictures. Extract Text’s Searchable PDF can give it text first.',
  };

  test('says before any run all it would', () => {
    assert.deepEqual(failedOnCards([], [scan, letter]), []);
  });

  test('says in a line what the failed run’s card already says', () => {
    // The card says why, with Make Searchable PDF: not said again here.
    assert.deepEqual(failedOnCards([failed], [scan, letter]), [scan]);
    assert.equal(
      failedOnCardNote('Scan.pdf'),
      'Scan.pdf wasn’t converted: its card below says why.',
    );
    // One line, with nothing to press.
    assert.doesNotMatch(failedOnCardNote('Scan.pdf'), /\n|Searchable/);
  });

  test('says all it would of the PDFs no failed card speaks of', () => {
    // Done, still under way, or a PDF with text: no card with the offer.
    const done = { ...failed, status: 'done', outputs: ['Scan.docx'] };
    assert.deepEqual(failedOnCards([done], [scan]), []);
    const running = { ...failed, status: 'running' };
    assert.deepEqual(failedOnCards([running], [scan]), []);
    const other = { ...failed, input: 'Letter.pdf' };
    assert.deepEqual(failedOnCards([other], [scan, letter]), []);
    // A name two PDFs added share: which failed can't be told.
    assert.deepEqual(failedOnCards([failed], [scan, { ...scan }]), []);
    // Files changed: the PDF that failed is no longer among them.
    assert.deepEqual(failedOnCards([failed], [letter]), []);
  });

  test('a run refused as slides offers Convert to Word, so is said in full', () => {
    const slides = {
      ...failed,
      error:
        'The Office document converter left out the text of Scan.pdf, so no presentation was made. Convert it to Word or Markdown instead: both keep its text.',
    };
    assert.deepEqual(failedOnCards([slides], [scan]), []);
  });

  test('a PDF is named once, however many of its runs failed', () => {
    assert.deepEqual(failedOnCards([failed, { ...failed }], [scan]), [scan]);
  });
});
