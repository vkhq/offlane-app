// Reading the words in a PDF with the real engine: a page's text with its
// boxes, searches, bookmarks and form fields, from the worker's own code,
// and through main's calls as a page makes them.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';

import { PdfDocs } from '../../../main/pdf/docs';
import { type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import {
  CANCELLED,
  type ReaderAnswers,
  type ReaderAsk,
} from '../../../main/pdf/messages';
import type { WorkerHandle } from '../../../main/pdf/pool';
import { PdfReader } from '../../../main/pdf/reader';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { PdfReading } from '../../../main/pdf/reading';
import { WorkFailure } from '../../../main/pdf/worker/context';
import { type Engine, loadEngine } from '../../../main/pdf/worker/engine';
import { answerFields } from '../../../main/pdf/worker/fields';
import { answerOpen, forget } from '../../../main/pdf/worker/open';
import { answerOutline } from '../../../main/pdf/worker/outline';
import { answerSearch } from '../../../main/pdf/worker/search';
import { NO_PAGE, answerText } from '../../../main/pdf/worker/text';
import { serveReader } from '../../../main/pdf/worker/serve';
import { localOwner, ownerKey } from '../../../shared/core/owner';
import {
  type FormField,
  type Hit,
  type PageText,
  type SearchPart,
  joinWords,
} from '../../../shared/pdf/text';
import { PDF_IPC, type PdfId, type PdfOpened } from '../../../shared/pdf/types';
import * as made from './documents';

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-reading-')));
after(() => rmSync(dir, { recursive: true, force: true }));

let next = 0;
const used: PdfId[] = [];
afterEach(() => {
  for (const doc of used.splice(0)) forget(doc);
});

const signal = new AbortController().signal;

/** Opens `bytes` in the reader, as main would, and gives its id. */
async function opened(bytes: Uint8Array): Promise<PdfId> {
  const doc = `read_${String(next++).padStart(16, '0')}`;
  const file = path.join(dir, `${doc}.pdf`);
  writeFileSync(file, bytes);
  used.push(doc);
  const told = await answerOpen({ do: 'open', doc, path: file }, { signal });
  assert.equal(told.state, 'ready', JSON.stringify(told));
  return doc;
}

const textOf = (doc: PdfId, page: number): Promise<PageText> =>
  answerText({ do: 'text', doc, page }, { signal });

const searchOf = (
  doc: PdfId,
  query: string,
  from = 0,
  skip = 0,
): Promise<SearchPart> =>
  answerSearch({ do: 'search', doc, query, from, skip }, { signal });

/** A whole search: every part, as a busy machine may need several. */
const allOf = async (doc: PdfId, query: string, from = 0) => {
  const hits: SearchPart['hits'] = [];
  let next: number | null = 0;
  while (next !== null && hits.length < 1_000) {
    const part: SearchPart = await searchOf(doc, query, from, next);
    hits.push(...part.hits);
    next = part.next;
  }
  return { hits, next };
};

const texts = (page: PageText) => page.words.map((word) => word.text);

// Documents made here, for what the shared test documents don't have.

type PDFDocument = InstanceType<Engine['PDFDocument']>;

/** A document of one A4 page drawn by `content`, with fonts F1 (Helvetica
 *  with the "fi" and "fl" ligatures at codes 1 and 2) and F2 (a font whose
 *  codes A to D read as the Hebrew word "shalom"). */
async function drawn(
  content: string,
  more?: (pdf: PDFDocument, page: ReturnType<PDFDocument['addPage']>) => void,
): Promise<Uint8Array> {
  const engine = await loadEngine();
  const pdf = new engine.PDFDocument();
  const ligatures = pdf.addObject({
    Type: 'Font',
    Subtype: 'Type1',
    BaseFont: 'Helvetica',
    Encoding: {
      Type: 'Encoding',
      BaseEncoding: 'WinAnsiEncoding',
      Differences: [1, 'fi', 'fl'],
    },
  });
  const map = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    '4 beginbfchar <41> <05E9> <42> <05DC> <43> <05D5> <44> <05DD> endbfchar',
    'endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
  const hebrew = pdf.addObject({
    Type: 'Font',
    Subtype: 'Type1',
    BaseFont: 'Helvetica',
    Encoding: 'WinAnsiEncoding',
    ToUnicode: pdf.addStream(map, {}),
  });
  const resources = pdf.addObject({ Font: { F1: ligatures, F2: hebrew } });
  const page = pdf.addPage([0, 0, 595, 842], 0, resources, content);
  pdf.insertPage(-1, page);
  more?.(pdf, page);
  return pdf.saveToBuffer({}).asUint8Array().slice();
}

/** A line of Helvetica text at `x`, `y` from the bottom left. */
const at = (x: number, y: number, text: string, font = 'F1') =>
  `BT /${font} 24 Tf ${x} ${y} Td (${text}) Tj ET`;

describe('a page’s words', () => {
  test('plain pages: each word with its box, near the top', async () => {
    const doc = await opened(await made.text(3));
    const page = await textOf(doc, 1);
    assert.deepEqual(texts(page), ['Page', '2']);
    assert.equal(page.page, 1);
    assert.equal(page.blank, false);
    assert.equal(page.scanned, false);
    const [x, y, width, height] = page.words[0].box;
    // Written at 72 points in, 96 down to its baseline, 24 points high.
    assert.ok(Math.abs(x - 72) < 1, String(x));
    assert.ok(y > 60 && y < 80, String(y));
    assert.ok(width > 40 && width < 70 && height > 20 && height < 40);
    assert.equal(joinWords(page.words), 'Page 2');
  });

  test('turned pages: boxes are where the words are seen', async () => {
    const doc = await opened(await made.turned());
    const boxes = [];
    for (let i = 0; i < made.turns.length; i++) {
      const page = await textOf(doc, i);
      assert.deepEqual(texts(page), ['Turned', String(made.turns[i])]);
      boxes.push(page.words[0].box);
    }
    const [upright, right, upsideDown, left] = boxes;
    const tall = ([, , width, height]: readonly number[]) => height > width;
    assert.ok(!tall(upright) && tall(right) && !tall(upsideDown) && tall(left));
    // Seen turned right, the top of the sheet is at the right of a page
    // 842 wide; turned left, at its left. Upside down, at its bottom.
    assert.ok(right[0] > 700 && right[1] < 100, JSON.stringify(right));
    assert.ok(left[0] < 120 && left[1] > 400, JSON.stringify(left));
    assert.ok(
      upsideDown[0] > 400 && upsideDown[1] > 700,
      JSON.stringify(upsideDown),
    );
  });

  test('cropped pages: boxes from the crop’s corner, words outside it left out', async () => {
    const doc = await opened(await made.cropped());
    const margin = await textOf(doc, 0);
    assert.deepEqual(texts(margin), ['Page', '1']);
    // The crop takes 36 points off each side.
    assert.ok(Math.abs(margin.words[0].box[0] - 36) < 1);
    assert.ok(margin.words[0].box[1] < 50);
    for (const page of [1, 2]) {
      const away = await textOf(doc, page);
      assert.deepEqual(away.words, []);
    }
  });

  test('ligatures are read as their letters', async () => {
    const doc = await opened(await drawn(at(72, 700, '\\001nd the \\002ow')));
    assert.deepEqual(texts(await textOf(doc, 0)), ['find', 'the', 'flow']);
  });

  test('right-to-left words are read in the order they are written', async () => {
    // Drawn left to right as the letters are seen, which is backwards.
    const shown = at(72, 700, 'DCBA', 'F2');
    // Drawn letter by letter, right to left.
    const placed = `BT /F2 24 Tf 400 600 Td (A) Tj -15 0 Td (B) Tj -15 0 Td (C) Tj -15 0 Td (D) Tj ET`;
    const doc = await opened(await drawn(`${shown}\n${placed}`));
    const page = await textOf(doc, 0);
    assert.deepEqual(texts(page), ['שלום', 'שלום']);
    assert.equal((await searchOf(doc, 'שלום')).hits.length, 2);
  });

  test('a word broken at the end of a line is joined', async () => {
    const doc = await opened(
      await drawn(`BT /F1 24 Tf 72 700 Td (an exam-) Tj 0 -30 Td (ple) Tj ET`),
    );
    const page = await textOf(doc, 0);
    assert.deepEqual(
      page.words.map((word) => [word.text, word.hyphen]),
      [
        ['an', false],
        ['exam-', true],
        ['ple', false],
      ],
    );
    assert.equal(joinWords(page.words), 'an example');
    const { hits } = await searchOf(doc, 'Example');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].boxes.length, 2);
  });

  test('blank pages: no words and next to no ink', async () => {
    const doc = await opened(await made.blankPages());
    for (let i = 0; i < 5; i++) {
      const page = await textOf(doc, i);
      assert.equal(page.blank, made.blankAt.includes(i), `page ${i}`);
    }
  });

  test('a scanned page looks scanned, and has no words', async () => {
    const scan = await textOf(await opened(await made.scan(1)), 0);
    assert.equal(scan.scanned, true);
    assert.equal(scan.blank, false);
    assert.deepEqual(scan.words, []);
    const pictures = await opened(await made.pictures());
    assert.equal((await textOf(pictures, 0)).blank, false);
  });

  test('a page the PDF doesn’t have, or one not open, fails in words', async () => {
    const doc = await opened(await made.text(2));
    await assert.rejects(
      textOf(doc, 2),
      (error) => error instanceof WorkFailure && error.message === NO_PAGE,
    );
    await assert.rejects(textOf('read_not_open_at_all', 0), WorkFailure);
  });
});

describe('searching a PDF', () => {
  test('case and accents make no difference', async () => {
    // Café, in the font's own encoding.
    const doc = await opened(await drawn(at(72, 700, 'Caf\\351 au lait')));
    assert.deepEqual(texts(await textOf(doc, 0)), ['Café', 'au', 'lait']);
    for (const query of ['CAFE', 'café au', 'Cafe AU  lait']) {
      assert.equal((await searchOf(doc, query)).hits.length, 1, query);
    }
    const ligatures = await opened(await drawn(at(72, 700, '\\001nd')));
    assert.equal((await searchOf(ligatures, 'FIND')).hits.length, 1);
    assert.equal((await searchOf(ligatures, '\uFB01nd')).hits.length, 1);
  });

  test('pages near the one shown first; done when all are searched', async () => {
    const doc = await opened(await made.huge(500));
    const part = await allOf(doc, 'page 7', 100);
    assert.equal(part.next, null);
    // Page 7 and pages 70 to 79, nearest to page 101 first.
    assert.deepEqual(
      part.hits.map((hit) => hit.page),
      [78, 77, 76, 75, 74, 73, 72, 71, 70, 69, 6],
    );
    const empty = await searchOf(doc, '   ');
    assert.deepEqual(empty, { hits: [], next: null });
  });

  test('a search finds at most a thousand, the nearest kept', async () => {
    const words = Array.from({ length: 10 }, () => 'x').join(' ');
    const engine = await loadEngine();
    const pdf = new engine.PDFDocument();
    const font = pdf.addSimpleFont(new engine.Font('Helvetica'));
    const resources = pdf.addObject({ Font: { F1: font } });
    for (let i = 0; i < 200; i++) {
      pdf.insertPage(
        -1,
        pdf.addPage([0, 0, 595, 842], 0, resources, at(72, 700, words)),
      );
    }
    const doc = await opened(pdf.saveToBuffer({}).asUint8Array().slice());
    const part = await allOf(doc, 'x', 150);
    assert.equal(part.hits.length, 1_000);
    const pages = new Set(part.hits.map((hit) => hit.page));
    assert.deepEqual(
      [...pages].sort((a, b) => a - b),
      Array.from({ length: 100 }, (_, k) => 100 + k),
    );
    // The last page done is the next to go on from.
    assert.equal(part.next, 100);
  });

  test('a search goes on from where a part stopped', async () => {
    const doc = await opened(await made.huge(20));
    const whole = await searchOf(doc, 'page 1', 5);
    const rest = await searchOf(doc, 'page 1', 5, 10);
    assert.deepEqual(
      rest.hits,
      whole.hits.filter(
        (hit) => ![5, 6, 4, 7, 3, 8, 2, 9, 1, 10].includes(hit.page),
      ),
    );
  });

  test('a search no longer wanted stops between pages', async () => {
    const doc = await opened(await made.huge(500));
    const controller = new AbortController();
    // Heard the first time the search lets messages through, a few pages
    // in: far from the 500.
    setImmediate(() => controller.abort());
    await assert.rejects(
      answerSearch(
        { do: 'search', doc, query: 'page', from: 0, skip: 0 },
        { signal: controller.signal },
      ),
      (error) => error instanceof WorkFailure && error.message === CANCELLED,
    );
  });
});

describe('bookmarks', () => {
  test('each with the page it goes to, as deep as they are', async () => {
    const doc = await opened(await made.withOutline());
    const outline = await answerOutline({ do: 'outline', doc }, { signal });
    const shape = (items: typeof outline): unknown =>
      items.map((item) => ({
        title: item.title,
        page: item.page,
        ...(item.down.length > 0 && { down: shape(item.down) }),
      }));
    assert.deepEqual(shape(outline), made.outline);
  });

  test('one to a web page has no page, and no address is told', async () => {
    const bytes = await drawn(at(72, 700, 'One'), (pdf) => {
      const marks = pdf.outlineIterator();
      marks.insert({ title: 'Away', uri: 'https://example.com/', open: false });
      marks.insert({ title: 'Here \u202Eevil\n', uri: '#page=1', open: false });
    });
    const doc = await opened(bytes);
    const outline = await answerOutline({ do: 'outline', doc }, { signal });
    assert.deepEqual(outline, [
      { title: 'Away', page: null, open: false, down: [] },
      { title: 'Here evil', page: 0, open: false, down: [] },
    ]);
  });

  test('a PDF without them has none', async () => {
    const doc = await opened(await made.text(1));
    assert.deepEqual(
      await answerOutline({ do: 'outline', doc }, { signal }),
      [],
    );
  });
});

describe('form fields', () => {
  const fieldsOf = (doc: PdfId) =>
    answerFields({ do: 'fields', doc }, { signal });
  const byName = (fields: FormField[]) =>
    Object.fromEntries(fields.map((field) => [field.name, field]));

  test('each kind, with its value and box as seen', async () => {
    const doc = await opened(await made.withForm('Lease'));
    const names = made.formFields('Lease');
    const fields = byName(await fieldsOf(doc));
    assert.deepEqual(Object.keys(fields).sort(), Object.values(names).sort());
    assert.deepEqual(fields[names.text], {
      name: names.text,
      kind: 'text',
      page: 0,
      // From the top: 842 − 664.
      box: [72, 178, 228, 24],
      value: 'Typed before',
      choices: [],
      option: null,
      readOnly: false,
      needed: false,
      multiline: false,
      maxLength: null,
    });
    assert.equal(fields[names.tick].kind, 'tick');
    assert.equal(fields[names.tick].value, true);
    assert.equal(fields[names.choice].kind, 'choice');
    assert.equal(fields[names.choice].value, made.formChosen);
    assert.deepEqual(fields[names.choice].choices, made.formChoices);
    assert.equal(fields[names.signature].kind, 'signature');
    assert.equal(fields[names.signature].value, false);
  });

  test('a signed signature field says so', async () => {
    const doc = await opened(await made.signedLooking());
    const [field] = await fieldsOf(doc);
    assert.equal(field.kind, 'signature');
    assert.equal(field.value, true);
  });

  test('on a turned page, a field’s box is where it is seen', async () => {
    const engine = await loadEngine();
    const pdf = engine.Document.openDocument(
      await made.withForm(),
      'application/pdf',
    ).asPDF()!;
    pdf.findPage(0).put('Rotate', 90);
    const doc = await opened(pdf.saveToBuffer({}).asUint8Array().slice());
    const text = (await fieldsOf(doc)).find((field) => field.kind === 'text')!;
    assert.deepEqual(text.box, [640, 72, 24, 228]);
  });

  test('radio buttons, lists, needed and read-only; hidden ones and buttons left out', async () => {
    const bytes = await drawn(at(72, 750, 'Form'), (pdf, page) => {
      const on = pdf.addStream('0 g 4 4 12 12 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 20, 20],
      });
      const off = pdf.addStream('0 g 1 1 18 18 re S', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 20, 20],
      });
      const annots = page.put('Annots', pdf.newArray());
      const fields = pdf.newArray();
      const widget = (more: Record<string, unknown>) => {
        const made_ = pdf.addObject({
          Type: 'Annot',
          Subtype: 'Widget',
          P: page,
          F: 4,
          ...more,
        });
        annots.push(made_);
        return made_;
      };
      const size = pdf.addObject({
        FT: 'Btn',
        Ff: 1 << 15, // radio buttons
        T: pdf.newString('Size'),
        V: 'Large',
        Kids: [],
      });
      for (const [i, state] of ['Small', 'Large'].entries()) {
        const kid = widget({
          Parent: size,
          Rect: [72 + i * 40, 600, 92 + i * 40, 620],
          AS: state === 'Large' ? 'Large' : 'Off',
          AP: { N: { [state]: on, Off: off } },
        });
        size.get('Kids').push(kid);
      }
      fields.push(size);
      fields.push(
        widget({
          FT: 'Ch',
          Ff: (1 << 21) | 2 | 1, // many may be chosen; needed; read-only
          T: pdf.newString('Colours'),
          Opt: ['Red', 'Green', 'Blue'].map((one) => pdf.newString(one)),
          V: [pdf.newString('Red'), pdf.newString('Blue')],
          Rect: [72, 500, 200, 560],
        }),
      );
      fields.push(
        widget({
          FT: 'Tx',
          T: pdf.newString('Hidden'),
          F: 2,
          Rect: [72, 400, 200, 420],
        }),
      );
      fields.push(
        widget({
          FT: 'Btn',
          Ff: 1 << 16, // a push button
          T: pdf.newString('Press'),
          Rect: [72, 300, 200, 320],
        }),
      );
      fields.push(
        widget({
          FT: 'Tx',
          Ff: 1 << 12, // many lines
          MaxLen: 40,
          T: pdf.newString('Notes'),
          V: pdf.newString('One\nTwo'),
          Rect: [72, 200, 300, 260],
        }),
      );
      pdf
        .getTrailer()
        .get('Root')
        .put('AcroForm', pdf.addObject({ Fields: fields }));
    });
    const fields = await fieldsOf(await opened(bytes));
    assert.deepEqual(
      fields.map((field) => [
        field.name,
        field.kind,
        field.value,
        field.option,
      ]),
      [
        ['Size', 'radio', false, 'Small'],
        ['Size', 'radio', true, 'Large'],
        ['Colours', 'list', ['Red', 'Blue'], null],
        ['Notes', 'text', 'One\nTwo', null],
      ],
    );
    const colours = fields[2];
    assert.deepEqual(colours.choices, ['Red', 'Green', 'Blue']);
    assert.equal(colours.readOnly, true);
    assert.equal(colours.needed, true);
    assert.equal(fields[3].multiline, true);
    assert.equal(fields[3].maxLength, 40);
  });

  test('a PDF without a form has none', async () => {
    const doc = await opened(await made.huge(50));
    assert.deepEqual(await fieldsOf(doc), []);
  });
});

// Main's side.

/** A reader whose worker is the worker's own code, in this process, with
 *  every message copied as it would be between processes. */
function inProcessWorker(): WorkerHandle {
  const events = new EventEmitter();
  const take = serveReader(
    (message) =>
      setImmediate(() => events.emit('message', structuredClone(message))),
    () => 1,
  );
  return {
    postMessage: (message) => take(structuredClone(message)),
    kill: () => {
      setImmediate(() => events.emit('exit', 0));
      return true;
    },
    on: events.on.bind(events) as WorkerHandle['on'],
  };
}

class FakePage extends EventEmitter implements PdfPage {
  constructor(readonly id: number) {
    super();
  }
}

/** main's PDF calls, registered as the app does, over the real reader. */
function registered() {
  const tokens = new Map<string, string>();
  const reader = new PdfReader({ fork: inProcessWorker });
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
  });
  const handlers = new Map<
    string,
    (page: PdfPage, ...args: unknown[]) => unknown
  >();
  registerPdfIpc({
    handleFrom: (channel, fn) => {
      handlers.set(channel, fn as never);
    },
    docs,
    secrets: new PdfSecrets(),
  });
  const call = (channel: string, page: PdfPage, ...args: unknown[]) =>
    Promise.resolve(handlers.get(channel)!(page, ...args));
  const give = (bytes: Uint8Array) => {
    const file = path.join(dir, `main-${next++}.pdf`);
    writeFileSync(file, bytes);
    const token = `token-${next}`;
    tokens.set(token, file);
    return token;
  };
  return { call, give, reader };
}

const windowA = 1;
const windowB = 2;
/** The two windows, as what they own is named. */
const ownerA = localOwner(windowA);
const ownerB = localOwner(windowB);

describe('a page asking main', () => {
  test('text, search, bookmarks and fields, checked on the way', async () => {
    const { call, give } = registered();
    const page = new FakePage(windowA);
    const opened = (await call(
      PDF_IPC.open,
      page,
      give(await made.withOutline()),
    )) as PdfOpened;
    assert.equal(opened.state, 'ready');
    const id = opened.state === 'ready' ? opened.info.id : '';
    const text = (await call(PDF_IPC.text, page, id, 2)) as PageText;
    assert.deepEqual(texts(text), ['Page', '3']);
    const hits = (await call(PDF_IPC.search, page, id, 'PAGE', 3)) as Hit[];
    assert.deepEqual(
      hits.map((hit) => hit.page),
      [0, 1, 2, 3],
    );
    const outline = (await call(PDF_IPC.outline, page, id)) as unknown[];
    assert.equal(outline.length, 2);
    assert.deepEqual(await call(PDF_IPC.fields, page, id), []);
    // Nothing told has a path in it.
    assert.ok(!JSON.stringify([text, hits, outline]).includes(dir));
  });

  test('another window, a locked PDF and odd values are refused', async () => {
    const { call, give } = registered();
    const page = new FakePage(windowA);
    const opened = (await call(
      PDF_IPC.open,
      page,
      give(await made.text(2)),
    )) as PdfOpened;
    const id = opened.state === 'ready' ? opened.info.id : '';
    await assert.rejects(
      call(PDF_IPC.text, new FakePage(windowB), id, 0),
      /isn’t open/,
    );
    for (const [channel, ...args] of [
      [PDF_IPC.text, id, -1],
      [PDF_IPC.text, id, 1.5],
      [PDF_IPC.text, id, '0'],
      [PDF_IPC.text, '../x', 0],
      [PDF_IPC.search, id, 7],
      [PDF_IPC.search, id, 'x'.repeat(201)],
      [PDF_IPC.search, id, 'x', -3],
      [PDF_IPC.outline, { id }],
      [PDF_IPC.fields, null],
    ] as [string, ...unknown[]][]) {
      await assert.rejects(call(channel, page, ...args), /can’t be read/);
    }
    await assert.rejects(call(PDF_IPC.text, page, id, 2), /doesn’t have/);
    const locked = (await call(
      PDF_IPC.open,
      page,
      give(await made.locked('Made Up')),
    )) as PdfOpened;
    assert.equal(locked.state, 'locked');
    const lockedId = locked.state === 'locked' ? locked.id : '';
    await assert.rejects(
      call(PDF_IPC.text, page, lockedId, 0),
      /needs its password/,
    );
  });

  test('a newer search stops the one before; closing stops one too', async () => {
    const { call, give } = registered();
    const page = new FakePage(windowA);
    const opened = (await call(
      PDF_IPC.open,
      page,
      give(await made.huge(500)),
    )) as PdfOpened;
    const id = opened.state === 'ready' ? opened.info.id : '';
    const first = call(PDF_IPC.search, page, id, 'page 1');
    const second = call(PDF_IPC.search, page, id, 'page 49');
    await assert.rejects(first, new RegExp(CANCELLED));
    assert.deepEqual(
      ((await second) as Hit[]).map((hit) => hit.page),
      [48, 489, 490, 491, 492, 493, 494, 495, 496, 497, 498],
    );
    const third = call(PDF_IPC.search, page, id, 'page');
    await call(PDF_IPC.close, page, id);
    await assert.rejects(third);
  });
});

describe('searching in parts', () => {
  /** Documents whose reader searches one page a part, from `count`. */
  function onePageAParts(count: number) {
    const asked: ReaderAsk[] = [];
    let wait: Promise<void> = Promise.resolve();
    const docs = {
      read: async <A extends ReaderAsk>(
        _owner: number,
        ask: A,
        options: { signal?: AbortSignal } = {},
      ): Promise<ReaderAnswers[A['do']]> => {
        asked.push(ask);
        // An answer comes back from another process, a moment later.
        await new Promise((resolve) => setImmediate(resolve));
        await wait;
        if (options.signal?.aborted) throw new Error(CANCELLED);
        if (ask.do !== 'search') throw new Error('Only searches');
        const part: SearchPart = {
          hits: [{ page: ask.skip, boxes: [[0, 0, 1, 1]] }],
          next: ask.skip + 1 < count ? ask.skip + 1 : null,
        };
        return part as ReaderAnswers[A['do']];
      },
    };
    return {
      reading: new PdfReading(docs as never),
      asked,
      hold: (until: Promise<void>) => {
        wait = until;
      },
    };
  }

  const id = 'doc_0000000000000000';

  test('parts are asked for until all pages are searched', async () => {
    const { reading, asked } = onePageAParts(5);
    const hits = await reading.search(ownerA, id, 'x', 2);
    assert.deepEqual(
      asked.map((ask) => (ask.do === 'search' ? ask.skip : -1)),
      [0, 1, 2, 3, 4],
    );
    assert.deepEqual(
      hits.map((hit) => hit.page),
      [0, 1, 2, 3, 4],
    );
  });

  test('no more than a thousand hits are asked for', async () => {
    const { reading, asked } = onePageAParts(5_000);
    const hits = await reading.search(ownerA, id, 'x');
    assert.equal(hits.length, 1_000);
    assert.equal(asked.length, 1_000);
  });

  test('500 pages, stopped half way by a newer search', async () => {
    const { reading, asked, hold } = onePageAParts(500);
    const first = reading.search(ownerA, id, 'one');
    let release = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Let the first search through 250 parts, then hold the reader.
    while (asked.length < 250) await new Promise((r) => setImmediate(r));
    hold(waiting);
    const second = reading.search(ownerA, id, 'two');
    release();
    await assert.rejects(first, new RegExp(CANCELLED));
    const firstAsks = asked.filter(
      (ask) => ask.do === 'search' && ask.query === 'one',
    );
    assert.ok(firstAsks.length < 260, String(firstAsks.length));
    assert.equal((await second).length, 500);
  });

  test('a page going stops its searches, and only its own', async () => {
    const { reading, hold } = onePageAParts(10);
    let release = () => {};
    hold(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const mine = reading.search(ownerA, id, 'x');
    const theirs = reading.search(ownerB, id, 'x');
    reading.stopAll(ownerA);
    release();
    await assert.rejects(mine, new RegExp(CANCELLED));
    assert.equal((await theirs).length, 10);
  });

  test('a connection closing stops the searches on it, and only those', async () => {
    const { reading, hold } = onePageAParts(10);
    let release = () => {};
    hold(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const one = reading.search(ownerKey('c7', 1), id, 'x');
    const two = reading.search(ownerKey('c7', 2), id, 'x');
    const near = reading.search(ownerKey('c70', 1), id, 'x');
    const local = reading.search(ownerA, id, 'x');
    reading.forgetConnection('c7');
    release();
    await assert.rejects(one, new RegExp(CANCELLED));
    await assert.rejects(two, new RegExp(CANCELLED));
    assert.equal((await near).length, 10);
    assert.equal((await local).length, 10);
  });

  test('a search on another connection is its own, with the same page number', async () => {
    const { reading, hold } = onePageAParts(10);
    let release = () => {};
    hold(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const mine = reading.search(ownerA, id, 'x');
    const theirs = reading.search(ownerKey('c7', windowA), id, 'x');
    reading.stop(ownerKey('c7', windowA), id);
    release();
    await assert.rejects(theirs, new RegExp(CANCELLED));
    assert.equal((await mine).length, 10);
  });

  test('an empty search asks nothing', async () => {
    const { reading, asked } = onePageAParts(10);
    assert.deepEqual(await reading.search(ownerA, id, '   '), []);
    assert.equal(asked.length, 0);
  });
});
