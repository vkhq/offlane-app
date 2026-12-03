// PDFs and pages made to do harm. Thousands of copies of the test documents,
// cut short and with bytes flipped, go through a real reader process; files
// written by hand to loop, to claim sizes no Mac could hold, to unpack to
// gigabytes, to run scripts or open other apps; file names that try to read
// as something else; and every call a page can make, and every picture it
// can ask for, with ids that aren't its own. Nothing may hang past ten
// seconds, nothing may take main down, and whatever fails says why in plain
// words.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';

import { PdfDocs } from '../../../main/pdf/docs';
import { type PdfPage, registerPdfIpc } from '../../../main/pdf/ipc';
import { PdfLooks } from '../../../main/pdf/looks';
import {
  CANCELLED,
  PAGE_NOT_DRAWN,
  PdfError,
  type ReaderAsk,
} from '../../../main/pdf/messages';
import { PdfOut } from '../../../main/pdf/out';
import { PdfPictures } from '../../../main/pdf/pictures';
import type { PdfJobRunner, WorkerHandle } from '../../../main/pdf/pool';
import {
  ASK_TIMEOUT_MS,
  LONGEST_ASK_MS,
  PdfReader,
  READ_CRASHED,
  READ_TOO_LONG,
} from '../../../main/pdf/reader';
import { PdfSecrets } from '../../../main/pdf/secrets';
import { failureWords } from '../../../main/pdf/worker/context';
import { runJob } from '../../../main/pdf/worker/dispatch';
import { openPdf } from '../../../main/pdf/worker/engine';
import {
  answerOpen,
  forget,
  heldDocument,
} from '../../../main/pdf/worker/open';
import { serveReader } from '../../../main/pdf/worker/serve';
import { localOwner, type OwnerKey } from '../../../shared/core/owner';
import type { PdfJob } from '../../../shared/pdf/jobs';
import { cleanName, shownName } from '../../../shared/pdf/names';
import { appPageBase, pageUrl } from '../../../shared/pdf/pageUrl';
import {
  PDF_IPC,
  type PdfId,
  type PdfInfo,
  type PdfOpened,
} from '../../../shared/pdf/types';
import * as made from './documents';
import { fakeClock, fakeForks, tick } from './fakeWorker';

// The temporary folder is reached through a link on macOS; the reader is
// always given the real path.
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pdf-hostile-')));
after(() => rmSync(dir, { recursive: true, force: true }));

/** The longest anything may take, as the person would wait for it. */
const LONGEST_MS = 10_000;

/** The reasons a PDF that can't be opened may be given. */
const REASONS = ['not-pdf', 'damaged', 'too-big', 'gone', 'busy'];

/**
 * Whether `words` are said plainly: a sentence or two for a person, which
 * names no file or folder and quotes nothing of the engine's own.
 */
function plain(words: unknown): boolean {
  return (
    typeof words === 'string' &&
    words.length > 0 &&
    words.length <= 300 &&
    /^[A-Z]/.test(words) &&
    /[.?]$/.test(words) &&
    !words.includes(dir) &&
    !words.includes(tmpdir()) &&
    !/\/[A-Za-z]|\\|\bfz_|\bpdf_|\bobject\b|\bxref\b|\btrailer\b/.test(words)
  );
}

/** What a call came to: a value, or the words it failed with. */
async function settled<T>(
  call: () => Promise<T>,
): Promise<{ value: T } | { error: unknown }> {
  try {
    return { value: await call() };
  } catch (error) {
    return { error };
  }
}

/** Runs `call`, failing the test if it takes `LONGEST_MS` or more. */
async function timed<T>(what: string, call: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await call();
  } finally {
    const took = performance.now() - started;
    assert.ok(took < LONGEST_MS, `${what} took ${Math.round(took)} ms`);
  }
}

// Writing PDFs by hand, for what the engine would never write itself.

/** A file of `objects`, numbered from 1, the first being the catalog. */
function written(objects: (string | Buffer)[], trailer = ''): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n')];
  const offsets: number[] = [];
  let at = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(at);
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'),
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(part);
    at += part.length;
  });
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    table += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  table +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\n` +
    `startxref\n${at}\n%%EOF\n`;
  parts.push(Buffer.from(table, 'latin1'));
  return Buffer.concat(parts);
}

/** A stream object holding `data` as it is, with `dictionary`'s keys. */
const streamOf = (dictionary: string, data: Buffer) =>
  Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ]);

/**
 * `count` zero bytes, deflated by hand, as zlib would never bother to: a
 * zero, then runs of 258 more copied from just before. That is 13 bits for
 * every 258 bytes, about a thousandth of what it unpacks to.
 */
function deflatedZeros(count: number): Buffer {
  const out: number[] = [];
  let held = 0;
  let bits = 0;
  const put = (value: number, length: number) => {
    held |= value << bits;
    bits += length;
    while (bits >= 8) {
      out.push(held & 0xff);
      held >>>= 8;
      bits -= 8;
    }
  };
  // Huffman codes go in from their highest bit, the rest from the lowest.
  const code = (value: number, length: number) => {
    let turned = 0;
    for (let i = 0; i < length; i++)
      turned = (turned << 1) | ((value >> i) & 1);
    put(turned, length);
  };
  put(1, 1); // The last block,
  put(1, 2); // with the fixed codes.
  code(0x30, 8); // A zero.
  let left = count - 1;
  for (; left >= 258; left -= 258) {
    code(0b11000101, 8); // 258 bytes,
    put(0, 5); // from one back.
  }
  for (; left > 0; left--) code(0x30, 8);
  code(0, 7); // The end of the block.
  if (bits > 0) put(0, 8 - bits);
  // A zlib header; the check at the end is never reached before the
  // engine stops, and is left as zeros.
  return Buffer.concat([
    Buffer.from([0x78, 0x01]),
    Buffer.from(out),
    Buffer.alloc(4),
  ]);
}

/** Bytes that unpack, through two filters, to `count` zero bytes. */
const bomb = (count: number) => deflateSync(deflatedZeros(count));

/** A catalog, one page tree over `kids`, and the objects that follow. */
const onePageTree = (kids: string, count = 1) => [
  '<< /Type /Catalog /Pages 2 0 R >>',
  `<< /Type /Pages /Kids [${kids}] /Count ${count} >>`,
];

const hostile = {
  /** A page tree whose branch lists the root again. */
  loopingTree: () =>
    written([
      ...onePageTree('3 0 R', 2),
      '<< /Type /Pages /Parent 2 0 R /Kids [2 0 R 4 0 R] /Count 2 >>',
      '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 200 200] >>',
    ]),
  /** A page tree that lists itself, claiming a billion pages. */
  selfListed: () =>
    written([
      ...onePageTree('2 0 R 2 0 R 3 0 R', 1_000_000_000),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    ]),
  /** A page a billion points a side, with text as big. */
  hugePage: () =>
    written([
      ...onePageTree('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1000000000 1000000000] ' +
        '/Contents 4 0 R /Resources << /Font << /F1 << /Type /Font ' +
        '/Subtype /Type1 /BaseFont /Helvetica >> >> >> >>',
      streamOf(
        '',
        Buffer.from(
          'BT /F1 1000000 Tf 100 100 Td (Big) Tj ET ' +
            '0 0 1000000000 1000000000 re f',
        ),
      ),
    ]),
  /** A page a billion points long and one wide. */
  thinPage: () =>
    written([
      ...onePageTree('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1 1000000000] >>',
    ]),
  /** A picture that claims to be 100,000 pixels a side. */
  hugePicture: () =>
    written([
      ...onePageTree('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
        '/Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>',
      streamOf('', Buffer.from('q 595 0 0 842 0 0 cm /Im0 Do Q')),
      streamOf(
        '/Type /XObject /Subtype /Image /Width 100000 /Height 100000 ' +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',
        deflateSync(Buffer.alloc(1_000, 128)),
      ),
    ]),
  /** A picture whose pixels unpack to 1.2 GB. */
  pictureBomb: () =>
    written([
      ...onePageTree('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
        '/Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>',
      streamOf('', Buffer.from('q 595 0 0 842 0 0 cm /Im0 Do Q')),
      streamOf(
        '/Type /XObject /Subtype /Image /Width 20000 /Height 20000 ' +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 ' +
          '/Filter [/FlateDecode /FlateDecode]',
        bomb(1_200_000_000),
      ),
    ]),
  /** A second page whose drawing unpacks to 1.2 GB; the first is plain. */
  drawingBomb: () =>
    written([
      ...onePageTree('3 0 R 4 0 R', 2),
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R >>',
      streamOf('/Filter [/FlateDecode /FlateDecode]', bomb(1_200_000_000)),
    ]),
  /** A form whose fields' boxes are damaged: one a string, one wider than
   *  any page may be. One sound field beside them. */
  damagedFields: () =>
    written([
      '<< /Type /Catalog /Pages 2 0 R ' +
        '/AcroForm << /Fields [4 0 R 5 0 R 6 0 R] >> >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
        '/Annots [4 0 R 5 0 R 6 0 R] >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Words) /Rect (x) ' +
        '/P 3 0 R /F 4 >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Wide) ' +
        '/Rect [0 0 99999999999 99999999999] /P 3 0 R /F 4 >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Sound) ' +
        '/Rect [72 640 300 664] /P 3 0 R /F 4 >>',
    ]),
  /**
   * Scripts everywhere a PDF can carry one, links that would open an app,
   * a file or another PDF, and bookmarks that would do the same, with a
   * title and bookmarks named to read as something else.
   */
  scripted: () =>
    written(
      [
        '<< /Type /Catalog /Pages 2 0 R /Outlines 9 0 R ' +
          '/OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> ' +
          '/AA << /WC << /S /JavaScript /JS (app.alert\\(2\\)) >> >> ' +
          '/Names << /JavaScript << /Names [(a) << /S /JavaScript ' +
          '/JS (app.alert\\(3\\)) >>] >> >> >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
          '/Contents 4 0 R /Annots [5 0 R 6 0 R 7 0 R 8 0 R] ' +
          '/AA << /O << /S /JavaScript /JS (app.alert\\(4\\)) >> >> >>',
        streamOf('', Buffer.from('')),
        '<< /Type /Annot /Subtype /Link /Rect [0 0 100 100] ' +
          '/A << /S /Launch /F (/System/Applications/Calculator.app) >> >>',
        '<< /Type /Annot /Subtype /Link /Rect [0 100 100 200] ' +
          '/A << /S /URI /URI (file:///etc/passwd) >> >>',
        '<< /Type /Annot /Subtype /Link /Rect [0 200 100 300] ' +
          '/A << /S /GoToR /F (other.pdf) /D [0 /Fit] >> >>',
        '<< /Type /Annot /Subtype /Link /Rect [0 300 100 400] ' +
          '/A << /S /JavaScript /JS (app.alert\\(5\\)) >> >>',
        '<< /Type /Outlines /First 10 0 R /Last 11 0 R /Count 2 >>',
        // "Open", a line break, and "app" turned around.
        '<< /Title <FEFF004F00700065006E000A202E007000700061> /Parent 9 0 R ' +
          '/Next 11 0 R ' +
          '/A << /S /Launch /F (/System/Applications/Calculator.app) >> >>',
        '<< /Title (Run) /Parent 9 0 R /Prev 10 0 R ' +
          '/A << /S /JavaScript /JS (app.alert\\(6\\)) >> >>',
        '<< /Title <FEFF0054006F0070202E0070006D0069000A0065> >>',
      ],
      '/Info 12 0 R',
    ),
};

/** Characters a screen is never told, as they change how text reads. */
const UNTOLD = /[\p{Cc}\u202A-\u202E\u2066-\u2069\uFEFF]/u;

/** Every string in `value`, however deep. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(stringsIn);
  }
  return [];
}

// Readers: the worker's own code, in a process of its own or in this one.

/** The worker's own entry, as the app starts it, run under plain Node. */
const entry = path.resolve(__dirname, '../../../main/pdf/worker/index.ts');
const children: { kill: () => unknown }[] = [];
after(() => {
  for (const child of children) child.kill();
});

/** Starts a real reader process, as Electron's would be. */
function realWorker(): WorkerHandle {
  const child = fork(entry, ['reader'], {
    execArgv: ['--import', 'tsx'],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  children.push(child);
  return {
    postMessage: (message) => child.send(message as never),
    kill: () => child.kill('SIGKILL'),
    on: child.on.bind(child) as WorkerHandle['on'],
  };
}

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

let files = 0;
/** Writes `bytes` as `name` in a folder of its own; the file's path. */
function put(name: string, bytes: Uint8Array): string {
  const folder = path.join(dir, `f${files++}`);
  mkdirSync(folder);
  const file = path.join(folder, name);
  writeFileSync(file, bytes);
  return file;
}

/** PDFs open in main, over `reader`, with tokens handed out as the session
 *  store would. */
function desk(reader: PdfReader, secrets?: PdfSecrets) {
  const tokens = new Map<string, string>();
  const docs = new PdfDocs({
    reader: () => reader,
    resolve: (token) => tokens.get(token) ?? null,
    secrets,
  });
  let next = 0;
  /** Writes `bytes` as `name` and gives its token. */
  const give = (name: string, bytes: Uint8Array) => {
    const token = `token-${next++}`;
    tokens.set(token, put(name, bytes));
    return token;
  };
  return { docs, give };
}

const readyInfo = (opened: PdfOpened): PdfInfo => {
  assert.equal(opened.state, 'ready', JSON.stringify(opened));
  return (opened as Extract<PdfOpened, { state: 'ready' }>).info;
};

// A repeatable run of random numbers, so every run cuts and flips alike.
function randomFrom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The test documents, as they are and as the engine packs them tightest:
 *  compressed, with objects inside streams. */
async function originals(): Promise<{ name: string; bytes: Uint8Array }[]> {
  const plainOnes: [string, Uint8Array][] = [
    ['text', await made.text(3)],
    ['mixed', await made.mixedSizes()],
    ['turned', await made.turned()],
    ['labelled', await made.labelled()],
    ['outline', await made.withOutline()],
    ['links', await made.withLinks()],
    ['form', await made.withForm()],
    ['signed', await made.signedLooking()],
    ['scan', await made.scan(1)],
    ['pictures', await made.pictures()],
    ['blank', await made.blankPages()],
    ['locked', await made.locked('pw')],
    ['limited', await made.limited('owner')],
    ['cropped', await made.cropped()],
    ['attachments', await made.attachments()],
    ['secret', await made.secretEverywhere()],
    ['metadata', await made.withMetadata()],
    ['huge', await made.huge(40)],
  ];
  const all = plainOnes.map(([name, bytes]) => ({ name, bytes }));
  for (const [name, bytes] of plainOnes) {
    if (name === 'locked' || name === 'limited') continue;
    const document = await openPdf(bytes);
    const pdf = document.asPDF()!;
    const packed = pdf
      .saveToBuffer({ compress: true, objstms: true })
      .asUint8Array()
      .slice();
    document.destroy();
    all.push({ name: `${name}-packed`, bytes: packed });
  }
  return all;
}

/** `bytes` cut short at a random place. */
function cut(bytes: Uint8Array, random: () => number): Uint8Array {
  return bytes.slice(0, 1 + Math.floor(random() * (bytes.length - 1)));
}

/** `bytes` with a few bytes changed: a bit turned over, a byte replaced, or
 *  a digit changed to another, as numbers and offsets are written. */
function flipped(bytes: Uint8Array, random: () => number): Uint8Array {
  const copy = bytes.slice();
  const times = 1 + Math.floor(random() * 12);
  for (let i = 0; i < times; i++) {
    const at = Math.floor(random() * copy.length);
    const how = random();
    if (how < 0.4) copy[at] ^= 1 << Math.floor(random() * 8);
    else if (how < 0.7) copy[at] = Math.floor(random() * 256);
    else copy[at] = 0x30 + Math.floor(random() * 10);
  }
  return copy;
}

/** How many copies are made, and how many readers share them. */
const COPIES = 2_000;
const LANES = 4;

describe('copies cut short and flipped', () => {
  test(`${COPIES} of them: never a hang, never a crash, always a plain reason`, async () => {
    const sources = await originals();
    const random = randomFrom(20_261_202);
    const copies = Array.from({ length: COPIES }, (_, i) => {
      const source = sources[i % sources.length];
      const kind = i % 3;
      const bytes =
        kind === 0
          ? cut(source.bytes, random)
          : kind === 1
            ? flipped(source.bytes, random)
            : cut(flipped(source.bytes, random), random);
      return { name: `${source.name}-${i}.pdf`, bytes };
    });

    const seen = { ready: 0, locked: 0, failed: 0, refused: 0 };
    const reasons = new Set<string>();
    const forks: number[] = [];

    /** Opens each copy given to one reader, and asks what a screen would. */
    async function lane(mine: typeof copies) {
      let started = 0;
      const reader = new PdfReader({
        fork: () => {
          started += 1;
          return realWorker();
        },
        // Crashes are counted below; the reader stopping for a minute
        // after several would only hide the next.
        crashLimit: COPIES,
      });
      const { docs, give } = desk(reader);
      const owner = 1;
      /** Asks the reader as a screen would; what it said, checked. */
      const ask = async (what: string, call: () => Promise<unknown>) => {
        const outcome = await settled(() => timed(what, call));
        if ('error' in outcome) {
          const { error } = outcome;
          assert.ok(error instanceof PdfError, `${what}: ${String(error)}`);
          assert.ok(plain(error.message), `${what}: ${error.message}`);
          reasons.add(error.message);
          seen.refused += 1;
        }
        return outcome;
      };
      for (const copy of mine) {
        const token = give(copy.name, copy.bytes);
        const opened = await ask(`opening ${copy.name}`, () =>
          docs.open(localOwner(owner), token),
        );
        if (!('value' in opened)) continue;
        const told = opened.value as PdfOpened;
        assert.ok(
          told.state === 'ready' ||
            told.state === 'locked' ||
            told.state === 'failed',
        );
        seen[told.state] += 1;
        if (told.state === 'failed') {
          assert.ok(REASONS.includes(told.reason), told.reason);
          reasons.add(told.reason);
          continue;
        }
        if (told.state === 'locked') {
          await ask(`unlocking ${copy.name}`, () =>
            docs.unlock(localOwner(owner), told.id, 'not the password'),
          );
          docs.close(localOwner(owner), told.id);
          continue;
        }
        const { id, pages } = told.info;
        const last = pages.length - 1;
        const asks: Exclude<ReaderAsk, { path: string }>[] = [
          { do: 'picture', doc: id, page: 0, width: 160 },
          { do: 'picture', doc: id, page: last, width: 640 },
          { do: 'text', doc: id, page: 0 },
          { do: 'links', doc: id, page: 0 },
          { do: 'outline', doc: id },
          { do: 'fields', doc: id },
        ];
        for (const one of asks) {
          await ask(`${one.do} of ${copy.name}`, () =>
            docs.read(localOwner(owner), one),
          );
        }
        docs.close(localOwner(owner), id);
      }
      reader.stop();
      forks.push(started);
    }

    await Promise.all(
      Array.from({ length: LANES }, (_, at) =>
        lane(copies.filter((_copy, i) => i % LANES === at)),
      ),
    );
    // Every copy was answered, one way or another.
    assert.equal(seen.ready + seen.locked + seen.failed, COPIES, String(seen));
    // Some of each: the copies really are damaged, and many still open.
    assert.ok(seen.ready > COPIES / 10, JSON.stringify(seen));
    assert.ok(seen.failed > COPIES / 10, JSON.stringify(seen));
    // No copy took a reader down: each lane used the one it started with.
    assert.deepEqual(
      forks,
      forks.map(() => 1),
      [...reasons].join(' | '),
    );
  });
});

describe('files made to do harm', () => {
  /** A reader process of its own, and main's PDFs over it. */
  function realDesk(options: { askTimeoutMs?: number } = {}) {
    let started = 0;
    const reader = new PdfReader({
      fork: () => {
        started += 1;
        return realWorker();
      },
      ...options,
    });
    after(() => reader.stop());
    return { reader, ...desk(reader), started: () => started };
  }

  test('no ask keeps the reader longer than ten seconds', () => {
    assert.ok(ASK_TIMEOUT_MS <= LONGEST_MS);
  });

  test('page trees that loop are damaged, plainly, in the reader and in jobs', async () => {
    const { docs, give } = realDesk();
    for (const [name, bytes] of [
      ['Looping.pdf', hostile.loopingTree()],
      ['Self.pdf', hostile.selfListed()],
    ] as const) {
      const opened = await timed(name, () =>
        docs.open(localOwner(1), give(name, bytes)),
      );
      assert.deepEqual(opened, { state: 'failed', name, reason: 'damaged' });
      await jobsEndPlainly(put(name, bytes));
    }
  });

  test('a page a billion points a side is drawn, read and worked on', async () => {
    const { docs, give, started } = realDesk();
    for (const [name, bytes, drawn] of [
      ['Huge.pdf', hostile.hugePage(), true],
      // Less than a pixel across at any width a picture may be.
      ['Thin.pdf', hostile.thinPage(), false],
    ] as const) {
      const info = readyInfo(
        await timed(name, () => docs.open(localOwner(1), give(name, bytes))),
      );
      const [page] = info.pages;
      assert.ok(page.width >= 1 && page.height >= 1);
      for (const width of [160, 2400] as const) {
        const ask = { do: 'picture', doc: info.id, page: 0, width } as const;
        if (!drawn) {
          await assert.rejects(
            timed(`${name} at ${width}`, () => docs.read(localOwner(1), ask)),
            new PdfError(PAGE_NOT_DRAWN),
          );
          continue;
        }
        const picture = await timed(`${name} at ${width}`, () =>
          docs.read(localOwner(1), ask),
        );
        assert.equal(picture.width, width);
        // Never bigger than the reader allows, however long the page.
        assert.ok(picture.bytes.length < 20 * 1024 * 1024);
      }
      await timed(`${name}'s text`, () =>
        docs.read(localOwner(1), { do: 'text', doc: info.id, page: 0 }),
      );
      // Longer than a crop box may be: no margins to trim.
      assert.equal(
        await timed(`${name}'s ink`, () =>
          docs.read(localOwner(1), { do: 'ink', doc: info.id, page: 0 }),
        ),
        null,
      );
      await jobsEndPlainly(put(name, bytes));
    }
    // Every answer was one main takes: the worker was never stopped.
    assert.equal(started(), 1);
  });

  test('a picture claiming 100,000 pixels a side, or unpacking to gigabytes, is drawn smaller', async () => {
    const { docs, give, started } = realDesk();
    for (const [name, bytes] of [
      ['Claims.pdf', hostile.hugePicture()],
      ['Unpacks.pdf', hostile.pictureBomb()],
    ] as const) {
      const info = readyInfo(
        await timed(name, () => docs.open(localOwner(1), give(name, bytes))),
      );
      const picture = await timed(`${name}'s picture`, () =>
        docs.read(localOwner(1), {
          do: 'picture',
          doc: info.id,
          page: 0,
          width: 1280,
        }),
      );
      assert.equal(picture.width, 1280);
    }
    assert.equal(started(), 1);
    await jobsEndPlainly(put('Claims.pdf', hostile.hugePicture()));
  });

  test('a drawing that unpacks to gigabytes is stopped, and not tried again', async () => {
    // A shorter wait than the app's, so the test doesn't take its ten
    // seconds; how long is the reader's own business, tested above. Long
    // enough that opening the file still fits on a busy Mac.
    const { reader, docs, give, started } = realDesk({ askTimeoutMs: 4_000 });
    const info = readyInfo(
      await docs.open(
        localOwner(1),
        give('Drawing.pdf', hostile.drawingBomb()),
      ),
    );
    const other = readyInfo(
      await docs.open(localOwner(1), give('Plain.pdf', await made.text(2))),
    );
    const text = { do: 'text', doc: info.id, page: 1 } as const;
    await timed('the page that unpacks', () =>
      assert.rejects(
        docs.read(localOwner(1), text),
        new PdfError(READ_TOO_LONG),
      ),
    );
    assert.equal(started(), 1);
    // Asked again, as a screen would, it fails at once without the reader
    // being stopped a second time; its picture is a page that can't be
    // shown, which the screen doesn't ask for again.
    const again = performance.now();
    await assert.rejects(
      docs.read(localOwner(1), text),
      new PdfError(READ_TOO_LONG),
    );
    await assert.rejects(
      docs.read(localOwner(1), {
        do: 'picture',
        doc: info.id,
        page: 1,
        width: 160,
      }),
      new PdfError(PAGE_NOT_DRAWN),
    );
    assert.ok(performance.now() - again < 1_000);
    // The rest of it, and other PDFs, are read as ever, by a new worker.
    await docs.read(localOwner(1), {
      do: 'picture',
      doc: info.id,
      page: 0,
      width: 160,
    });
    const words = await docs.read(localOwner(1), {
      do: 'text',
      doc: other.id,
      page: 1,
    });
    assert.equal(words.words.map((word) => word.text).join(' '), 'Page 2');
    assert.equal(started(), 2);
    assert.ok(!reader.down);
    // Opened again, it is tried again.
    docs.close(localOwner(1), info.id);
    const reopened = readyInfo(
      await docs.open(
        localOwner(1),
        give('Drawing.pdf', hostile.drawingBomb()),
      ),
    );
    await assert.rejects(
      docs.read(localOwner(1), { ...text, doc: reopened.id }),
      new PdfError(READ_TOO_LONG),
    );
  });

  test('fields with damaged boxes are left out, not taken for a worker gone wrong', async () => {
    const { docs, give, started } = realDesk();
    const info = readyInfo(
      await docs.open(localOwner(1), give('Form.pdf', hostile.damagedFields())),
    );
    const fields = await docs.read(localOwner(1), {
      do: 'fields',
      doc: info.id,
    });
    assert.deepEqual(
      fields.map((field) => [field.name, field.box]),
      [['Sound', [72, 178, 228, 24]]],
    );
    assert.equal(started(), 1);
  });

  test('scripts never run: the engine has them off, whichever way a PDF is opened', async () => {
    const bytes = hostile.scripted();
    const fromBytes = await openPdf(bytes);
    assert.equal(fromBytes.asPDF()!.isJSSupported(), false);
    fromBytes.destroy();
    const doc: PdfId = 'doc_scripted_00000000';
    const opened = await answerOpen(
      { do: 'open', doc, path: put('Scripted.pdf', bytes) },
      { signal: new AbortController().signal },
    );
    assert.equal(opened.state, 'ready');
    assert.equal((await heldDocument(doc)).asPDF()!.isJSSupported(), false);
    forget(doc);
  });

  test('links and bookmarks that would run a script, open an app, a file or another PDF are left out', async () => {
    const opening: string[] = [];
    const revealed: string[] = [];
    const { call, give } = registered({
      openAddress: async (address) => void opening.push(address),
      reveal: (file) => void revealed.push(file),
    });
    const page = new FakePage(1);
    const info = readyInfo(
      (await call(
        PDF_IPC.open,
        page,
        give('Scripted.pdf', hostile.scripted()),
      )) as PdfOpened,
    );
    assert.deepEqual(await call(PDF_IPC.links, page, info.id, 0), []);
    for (let index = 0; index < 5; index++) {
      await assert.rejects(
        Promise.resolve().then(() =>
          call(PDF_IPC.openLink, page, info.id, 0, index),
        ),
        PdfError,
      );
    }
    const outline = (await call(PDF_IPC.outline, page, info.id)) as {
      title: string;
      page: number | null;
    }[];
    assert.deepEqual(
      outline.map((item) => item.page),
      [null, null],
    );
    // What the PDF says of itself, and its bookmarks, never carry a line
    // break or a mark that turns text around.
    const metadata = await call(PDF_IPC.metadata, page, info.id);
    for (const words of [...stringsIn(outline), ...stringsIn(metadata)]) {
      assert.ok(!UNTOLD.test(words), JSON.stringify(words));
    }
    assert.ok(stringsIn(metadata).some((words) => words.startsWith('Top')));
    assert.deepEqual(opening, []);
    assert.deepEqual(revealed, []);
    await jobsEndPlainly(put('Scripted.pdf', hostile.scripted()));
  });

  test('a name with line breaks and direction marks is shown as it is, on one line', async () => {
    const { docs, give } = desk(new PdfReader({ fork: inProcessWorker }));
    // A right-to-left override makes "fdp.exe" read as "exe.pdf".
    const name = 'Invoice\n\u202Efdp.exe\u2066\u200B.pdf';
    const info = readyInfo(
      await docs.open(localOwner(1), give(name, await made.text(1))),
    );
    assert.equal(info.name, 'Invoice fdp.exe.pdf');
    assert.ok(!UNTOLD.test(info.name));
    // A name that is nothing but such marks is still a name.
    assert.equal(shownName('\u202E\u200B\n'), 'PDF');
    // And a file saved from it is named plainly too.
    assert.equal(cleanName(name), 'Invoice fdp.exe');
  });
});

/** Jobs a person may run on the file at `input`, each in a folder of its
 *  own: each makes its files there or fails in plain words. */
async function jobsEndPlainly(input: string) {
  const jobs: PdfJob[] = [
    {
      kind: 'pages',
      inputs: [input],
      plan: { v: 1, parts: [{ name: 'part', pages: [['p', 0, 0, 90]] }] },
      keep: { outline: true, perFile: false, fields: true },
    },
    {
      kind: 'pages',
      inputs: [input, input],
      plan: {
        v: 1,
        parts: [
          {
            name: 'joined',
            pages: [
              ['p', 0, 0, 0],
              ['p', 1, 0, 0],
            ],
          },
        ],
      },
      keep: { outline: true, perFile: true, fields: true },
    },
    { kind: 'compress', input, preset: { dpi: 96, quality: 60 } },
    {
      kind: 'pictures',
      input,
      pages: [0],
      format: 'jpeg',
      dpi: 72,
      quality: 80,
    },
    { kind: 'crop', input, pages: [0], box: [0, 0, 100, 100] },
    {
      kind: 'stamp',
      input,
      stamp: {
        kind: 'numbers',
        spot: 'bottom',
        style: 'plain',
        start: 1,
        skipFirst: false,
        size: 11,
      },
    },
    { kind: 'redact', input, marks: [{ page: 0, box: [0, 0, 50, 50] }] },
  ];
  for (const [at, job] of jobs.entries()) {
    const folder = path.join(path.dirname(input), `job-${at}`);
    mkdirSync(folder);
    const outcome = await settled(() =>
      timed(`${job.kind} on ${path.basename(input)}`, () =>
        runJob(job, {
          dir: folder,
          secrets: {},
          signal: new AbortController().signal,
          progress: () => {},
        }),
      ),
    );
    if ('value' in outcome) {
      for (const file of outcome.value.files) {
        assert.equal(path.dirname(file), folder);
      }
    } else {
      const words = failureWords(outcome.error);
      assert.ok(plain(words), `${job.kind}: ${words}`);
      // Nothing half-made is left behind.
      assert.deepEqual(
        readdirSync(folder).filter((file) => file.endsWith('.pdf')),
        [],
        job.kind,
      );
    }
  }
}

describe('what brought the reader down', () => {
  const doc = 'doc_aaaaaaaaaaaaaaaa';
  const other = 'doc_bbbbbbbbbbbbbbbb';
  const opened: PdfOpened = {
    state: 'ready',
    info: {
      id: doc,
      name: 'Lease.pdf',
      bytes: 1_000,
      version: 1,
      pages: [
        { width: 595, height: 842, turn: 0, label: '1' },
        { width: 595, height: 842, turn: 0, label: '2' },
      ],
      outline: false,
      forms: false,
      signed: false,
      xfa: false,
      attachments: 0,
      repaired: false,
      limits: { print: false, copy: false, edit: false },
      encrypted: 'no',
    },
  };
  const drawn = {
    type: 'image/jpeg',
    width: 160,
    bytes: new Uint8Array([1, 2]),
  };
  const picture = (page: number, id = doc): ReaderAsk => ({
    do: 'picture',
    doc: id,
    page,
    width: 160,
  });

  async function setup() {
    const { workers, fork } = fakeForks();
    const clock = fakeClock();
    const reader = new PdfReader({ fork, ...clock });
    const opening = reader.ask({ do: 'open', doc, path: '/a.pdf' });
    workers[0].say({
      type: 'answer',
      id: workers[0].last.id,
      value: opened,
      memory: 1,
    });
    await opening;
    /** The worker answers what it was last asked, reopening first. */
    const answer = (value: unknown) => {
      const worker = workers.at(-1)!;
      worker.say({ type: 'answer', id: worker.last.id, value, memory: 1 });
    };
    return { reader, workers, clock, answer };
  }

  test('a job reading in the background may wait longer, up to a minute', async () => {
    const { reader, workers, clock, answer } = await setup();
    const text = { do: 'text', doc, page: 0 } as const;
    // Past a screen's limit, a job's ask is still waited for.
    const slow = reader.ask(text, { priority: 2, timeoutMs: 45_000 });
    clock.advance(ASK_TIMEOUT_MS + 1_000);
    assert.ok(!workers[0].killed);
    answer({ page: 0, words: [], blank: true, scanned: false });
    assert.equal((await slow).blank, true);
    // Never past a minute, whatever is asked for.
    const stuck = reader.ask(text, { priority: 2, timeoutMs: 600_000 });
    clock.advance(LONGEST_ASK_MS);
    await assert.rejects(stuck, new PdfError(READ_TOO_LONG));
  });

  test('a page that ran out of time fails at once after', async () => {
    const { reader, workers, clock, answer } = await setup();
    const stuck = reader.ask(picture(1));
    clock.advance(ASK_TIMEOUT_MS);
    await assert.rejects(stuck, new PdfError(READ_TOO_LONG));
    assert.ok(workers[0].killed);
    // Its picture again, and its words, fail without a worker being asked.
    await assert.rejects(reader.ask(picture(1)), new PdfError(PAGE_NOT_DRAWN));
    await assert.rejects(
      reader.ask({ do: 'text', doc, page: 1 }),
      new PdfError(READ_TOO_LONG),
    );
    assert.equal(workers.length, 1);
    // Another page of it is asked as ever.
    const next = reader.ask(picture(0));
    answer(opened);
    await tick();
    answer(drawn);
    assert.deepEqual(await next, drawn);
    assert.ok(!reader.down);
  });

  test('pages that run out of time one after another never stop the reader', async () => {
    const many: PdfOpened = {
      ...opened,
      info: {
        ...opened.info,
        pages: Array.from({ length: 8 }, (_, i) => ({
          width: 595,
          height: 842,
          turn: 0 as const,
          label: String(i + 1),
        })),
      },
    };
    const { reader, workers, clock, answer } = await setup();
    for (let page = 0; page < 6; page++) {
      const stuck = reader.ask(picture(page));
      // A new worker opens the document again first.
      if (page > 0) {
        answer(many);
        await tick();
      }
      clock.advance(ASK_TIMEOUT_MS);
      await assert.rejects(stuck, new PdfError(READ_TOO_LONG));
    }
    assert.ok(!reader.down);
    const next = reader.ask(picture(7));
    answer(many);
    await tick();
    answer(drawn);
    assert.deepEqual(await next, drawn);
    assert.equal(workers.length, 7);
  });

  test('a crash is blamed only the second time, and closing forgets it', async () => {
    const { reader, workers, answer } = await setup();
    const first = reader.ask(picture(1));
    workers[0].crash();
    await assert.rejects(first, new PdfError(READ_CRASHED));
    // Once might be the engine's own leaks: it is asked again.
    const second = reader.ask(picture(1));
    answer(opened);
    await tick();
    workers[1].crash();
    await assert.rejects(second, new PdfError(READ_CRASHED));
    await assert.rejects(reader.ask(picture(1)), new PdfError(PAGE_NOT_DRAWN));
    assert.equal(workers.length, 2);
    // Another document's page 1 is its own.
    const elsewhere = reader.ask(picture(1, other));
    assert.equal(workers.length, 3);
    workers[2].say({
      type: 'failed',
      id: workers[2].last.id,
      message: 'This PDF isn\u2019t open any more. Open it again.',
      memory: 1,
    });
    await assert.rejects(elsewhere, /isn\u2019t open any more/);
    // Closed and opened again, it starts afresh.
    await reader.ask({ do: 'close', doc });
    const reopening = reader.ask({ do: 'open', doc, path: '/a.pdf' });
    answer(opened);
    await reopening;
    const tried = reader.ask(picture(1));
    answer(drawn);
    assert.deepEqual(await tried, drawn);
  });

  test('a cancelled ask that hangs still counts, and garbled answers never do', async () => {
    const { reader, workers, clock, answer } = await setup();
    const stop = new AbortController();
    const stuck = reader.ask(picture(0), { signal: stop.signal });
    stop.abort();
    await assert.rejects(stuck, new PdfError(CANCELLED));
    clock.advance(ASK_TIMEOUT_MS);
    assert.ok(workers[0].killed);
    await assert.rejects(reader.ask(picture(0)), new PdfError(PAGE_NOT_DRAWN));
    for (let i = 0; i < 3; i++) {
      const asked = reader.ask(picture(1));
      const worker = workers.at(-1)!;
      if (!worker.got.some((one) => one.type === 'ask')) answer(opened);
      await tick();
      worker.say('nonsense');
      await assert.rejects(asked, /Something went wrong/);
      clock.advance(30_000);
    }
  });
});

// Every call a page can make, with ids that aren't its own.

/** A page's WebContents, as far as the handlers use it. */
class FakePage extends EventEmitter implements PdfPage {
  constructor(readonly id: number) {
    super();
  }
}

/** The handlers, registered over a reader in this process. */
function registered(extra: Partial<Parameters<typeof registerPdfIpc>[0]> = {}) {
  const reader = new PdfReader({ fork: inProcessWorker });
  const secrets = new PdfSecrets({ wait: () => Promise.resolve() });
  const { docs, give } = desk(reader, secrets);
  const ran: unknown[] = [];
  const jobs = (): PdfJobRunner =>
    ({
      run: (job: unknown) => {
        ran.push(job);
        return Promise.reject(new Error('No job should run.'));
      },
    }) as unknown as PdfJobRunner;
  const handlers = new Map<
    string,
    (page: PdfPage, ...args: unknown[]) => unknown
  >();
  const looks = new PdfLooks({
    docs: () => docs,
    passwordOf: () => null,
    jobs,
    tempDir: dir,
  });
  const out = new PdfOut({
    docs: () => docs,
    passwordOf: () => null,
    jobs,
    dir,
    drag: () => Promise.resolve(false),
    copy: () => Promise.resolve(),
  });
  registerPdfIpc({
    handleFrom: (channel, fn) => {
      handlers.set(channel, fn as never);
    },
    docs,
    secrets,
    looks,
    out,
    ...extra,
  });
  const call = (channel: string, page: PdfPage, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    assert.ok(handler, channel);
    return handler(page, ...args);
  };
  return { call, docs, give, reader, looks, ran, handlers };
}

describe('every call and picture with ids that aren\u2019t the page\u2019s', () => {
  test('each call names only the asking page\u2019s own open PDFs', async () => {
    const revealed: string[] = [];
    const opening: string[] = [];
    const { call, docs, give, ran, handlers } = registered({
      reveal: (file) => void revealed.push(file),
      openAddress: async (address) => void opening.push(address),
    });
    const mine = new FakePage(1);
    const theirs = new FakePage(2);
    const theirInfo = readyInfo(
      (await call(
        PDF_IPC.open,
        theirs,
        give('Theirs.pdf', await made.withLinks()),
      )) as PdfOpened,
    );
    // One the page had, and closed.
    const closed = readyInfo(
      (await call(
        PDF_IPC.open,
        mine,
        give('Closed.pdf', await made.text(2)),
      )) as PdfOpened,
    );
    call(PDF_IPC.close, mine, closed.id);
    // One it has open now, to show the calls work at all.
    const ownInfo = readyInfo(
      (await call(
        PDF_IPC.open,
        mine,
        give('Mine.pdf', await made.withLinks()),
      )) as PdfOpened,
    );

    const wrongIds: unknown[] = [
      theirInfo.id,
      closed.id,
      'doc_never_handed_out_000',
      'short',
      '../../etc/passwd',
      `doc_${'a'.repeat(100)}`,
      '',
      null,
      undefined,
      42,
      { id: theirInfo.id },
      [theirInfo.id],
    ];
    /** Each call that names a PDF, with the rest of what it takes. */
    const named: [string, (id: unknown) => unknown[]][] = [
      [PDF_IPC.unlock, (id) => [id, 'password']],
      // With no PDF at all, a password typed for a new one is a ticket.
      [PDF_IPC.setSecret, (id) => [id ?? 'none', 'password']],
      [PDF_IPC.setSecret, (id) => [id, '']],
      [PDF_IPC.setSecrets, (id) => [[id]]],
      [PDF_IPC.setSecrets, (id) => [[ownInfo.id, id]]],
      [PDF_IPC.outline, (id) => [id]],
      [PDF_IPC.text, (id) => [id, 0]],
      [PDF_IPC.search, (id) => [id, 'Page', 0]],
      [PDF_IPC.fields, (id) => [id]],
      [PDF_IPC.links, (id) => [id, 0]],
      [PDF_IPC.openLink, (id) => [id, 0, 0]],
      [PDF_IPC.onDisk, (id) => [id]],
      [PDF_IPC.reload, (id) => [id]],
      [PDF_IPC.reveal, (id) => [id]],
      [PDF_IPC.estimate, (id) => [id]],
      [PDF_IPC.compare, (id) => [id, 0, 'balanced', 320]],
      [PDF_IPC.weights, (id) => [id]],
      [PDF_IPC.metadata, (id) => [id]],
      [PDF_IPC.ink, (id) => [id, 0]],
      [
        PDF_IPC.pagesOut,
        (id) => [[{ doc: id, page: 0, turn: 0, size: [595, 842] }], 'copy'],
      ],
    ];
    // Every call but those that name no PDF is tried.
    const covered = new Set([
      ...named.map(([channel]) => channel),
      PDF_IPC.open,
      PDF_IPC.close,
      PDF_IPC.locale,
    ]);
    assert.deepEqual(
      [...handlers.keys()].filter((channel) => !covered.has(channel)),
      [],
    );

    for (const [channel, args] of named) {
      for (const id of wrongIds) {
        const outcome = await settled(async () =>
          call(channel, mine, ...args(id)),
        );
        const what = `${channel} with ${JSON.stringify(id)}`;
        assert.ok('error' in outcome, `${what} was answered`);
        assert.ok(outcome.error instanceof PdfError, what);
        assert.ok(plain(outcome.error.message), outcome.error.message);
      }
    }
    // Closing what isn't its own does nothing; opening what isn't a token
    // is refused.
    for (const id of wrongIds)
      assert.equal(call(PDF_IPC.close, mine, id), null);
    for (const token of ['', 'no such token', 42, null, 'x'.repeat(65)]) {
      const outcome = await settled(async () =>
        call(PDF_IPC.open, mine, token),
      );
      assert.ok('error' in outcome && outcome.error instanceof PdfError);
    }

    // Nothing was revealed, opened or run, and the other page's PDF is
    // still open and its own.
    assert.deepEqual(revealed, []);
    assert.deepEqual(opening, []);
    assert.deepEqual(ran, []);
    assert.ok(docs.find(localOwner(2), theirInfo.id));
    assert.equal(docs.find(localOwner(1), theirInfo.id), null);
    const links = await call(PDF_IPC.links, theirs, theirInfo.id, 0);
    assert.ok(Array.isArray(links) && links.length > 0);
  });

  test('pictures are only of the asking page\u2019s own PDFs, at their version', async () => {
    const reader = new PdfReader({ fork: inProcessWorker });
    const { docs, give } = desk(reader);
    const pictures = new PdfPictures({
      docs: () => docs,
      reader: () => reader,
    });
    const looks = new PdfLooks({
      docs: () => docs,
      passwordOf: () => null,
      jobs: () => ({}) as PdfJobRunner,
      tempDir: dir,
    });
    const mine = readyInfo(
      await docs.open(localOwner(1), give('Mine.pdf', await made.text(2))),
    );
    const theirs = readyInfo(
      await docs.open(localOwner(2), give('Theirs.pdf', await made.text(2))),
    );
    const closed = readyInfo(
      await docs.open(localOwner(1), give('Closed.pdf', await made.text(2))),
    );
    docs.close(localOwner(1), closed.id);
    const url = (id: string, page = 0, version = 1) =>
      pageUrl(
        { id, page, width: 160, version, priority: 'visible' },
        appPageBase,
      );
    const status = async (
      address: string,
      owner: OwnerKey | null = localOwner(1),
    ) => (await pictures.serve({ url: address }, owner)).status;

    assert.equal(await status(url(mine.id)), 200);
    for (const address of [
      url(theirs.id),
      url(closed.id),
      url('doc_never_handed_out_000'),
      url(mine.id, 2),
      url(mine.id, 0, 2),
      url(mine.id, 0, 0),
      url(mine.id).replace('w=160', 'w=161'),
      url(mine.id).replace('.jpg', '.png'),
      url(mine.id).replace('pdf://doc/', 'pdf://doc/../'),
      `${url(mine.id)}&p=visible`,
      'pdf://doc/',
      'pdf://elsewhere/x',
      'file:///etc/passwd',
    ]) {
      assert.equal(await status(address), 404, address);
    }
    assert.equal(await status(url(mine.id), null), 404);
    assert.equal(await status(url(theirs.id), localOwner(2)), 200);
    assert.equal(
      (
        await pictures.serve(
          { url: url(mine.id), method: 'POST' },
          localOwner(1),
        )
      ).status,
      405,
    );
    // Opened again as a new version, the old version's pictures are gone.
    const reloaded = readyInfo(await docs.reload(localOwner(1), mine.id));
    assert.equal(reloaded.version, 2);
    assert.equal(await status(url(mine.id, 0, 1)), 404);
    assert.equal(await status(url(mine.id, 0, 2)), 200);
    // A comparison's pictures are by a ticket no other page has.
    for (const address of [
      'pdf://look/',
      'pdf://look/not-a-ticket/before.png',
      `pdf://look/${'a'.repeat(32)}/after.png`,
    ]) {
      assert.equal(
        looks.serve({ url: address }, localOwner(1)).status,
        404,
        address,
      );
      assert.equal(looks.serve({ url: address }, null).status, 404, address);
    }
    reader.stop();
  });
});
