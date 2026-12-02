// Measures the PDF tools against the speed and memory they are meant to
// keep to, and says which are met. It makes its own documents (10 pages of
// scans in about 10 MB, 500 and 5,000 pages of text, and a scan of about
// 390 MB), then:
//
//   - drives the real reader, a worker process built as the app builds it,
//     through the same queue main uses: the first thumbnail of the 10 MB
//     file, every visible thumbnail of each document, scrolling through all
//     of them while watching the reader's memory, and the reader being
//     replaced in the middle of a scroll;
//   - runs real save jobs, in worker processes of their own, on the large
//     scan: one that fits, and ones that would run out of memory, which
//     must be refused before they start;
//   - and, with a Chromium, opens the bench's Board over 500 and 5,000
//     pages and Merge PDFs over 800, built as the app ships, and times what
//     a person would feel: thumbnails appearing, scrolling, and how long
//     the page is ever busy.
//
//   npx tsx scripts/pdf-bench/speed.mjs              everything
//   npx tsx scripts/pdf-bench/speed.mjs --skip-big   without the 390 MB scan
//   npx tsx scripts/pdf-bench/speed.mjs --no-screen  without a browser
//   npx tsx scripts/pdf-bench/speed.mjs --only reader|jobs|screens
//
// Times are the best of several tries, as other work on the machine only
// ever makes one slower. Exits with 1 when anything misses, and 2 when
// screens were asked for and no browser was found.
//
// For development only: nothing in the app imports it, and it is never
// shipped. Documents are made in a temporary folder and deleted after.

import { fork, spawn } from 'node:child_process';
import { randomFillSync } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { open, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

import { PdfJobs } from '../../src/main/pdf/pool.ts';
import { MEMORY_LIMIT, PdfReader } from '../../src/main/pdf/reader.ts';
import * as made from '../../src/tests/unit/pdf/documents.ts';
import { findBrowser } from './shots.ts';

const benchDir = import.meta.dirname;
const repoDir = path.resolve(benchDir, '..', '..');

/** What the PDF tools are to keep to. Thumbnails within a second are for
 *  pages of text; a scan's pages take longer to draw, and are only
 *  reported. */
const budgets = {
  firstThumbMs: 300,
  visibleThumbsMs: 1_000,
  readerBytes: 900 * 1024 * 1024,
  frameMs: 1_000 / 60,
  beyondView: 60,
  busyMs: 50,
};

/** The most thumbnails the Board shows at once in the main window at its
 *  usual size, at the size it starts at: fourteen narrow pages across and
 *  four rows down. */
const SCREENFUL = 56;
/** The width thumbnails are drawn at on a Retina screen. */
const THUMB_WIDTH = 320;

const { values } = parseArgs({
  options: {
    'skip-big': { type: 'boolean', default: false },
    'no-screen': { type: 'boolean', default: false },
    tries: { type: 'string', default: '3' },
    only: { type: 'string' },
  },
});
const tries = Math.max(1, Number(values.tries) || 3);

/** Each line of the report: what, what was found, what was wanted, and
 *  whether it was met. Null for a line that only informs. */
const report = [];
function measured(what, found, wanted = '', met = null) {
  report.push({ what, found, wanted, met });
  const mark = met === null ? ' ' : met ? '✓' : '✗';
  console.log(
    `${mark} ${what}: ${found}${wanted ? ` (wanted ${wanted})` : ''}`,
  );
}

const ms = (n) => `${Math.round(n)} ms`;
/** How long the page was busy at most; the browser only tells of spells of
 *  50 ms or more. */
const busyFor = (n) => (n > 0 ? ms(n) : 'never 50 ms or more');
const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`;

async function best(times, run) {
  let least = Infinity;
  for (let i = 0; i < times; i++) least = Math.min(least, await run(i));
  return least;
}

// Documents.

/** A page of a scan, as JPEG: paper with grain, and dark bands where lines
 *  of writing would be. The grain is new each time, so no two are alike. */
async function scanPicture(width, height, quality, grain) {
  const noise = randomFillSync(Buffer.alloc(width * height * 3));
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const line = y % 40 < 12;
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      const base = line && x > width * 0.1 && x < width * 0.9 ? 70 : 235;
      for (let c = 0; c < 3; c++) {
        const shade = base + (noise[at + c] / 255 - 0.5) * grain - c * 6;
        pixels[at + c] = Math.max(0, Math.min(255, shade));
      }
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality })
    .toBuffer();
}

/**
 * Writes a scanned PDF of `pages` letter pages straight to `file`, a page
 * at a time, so a file of hundreds of megabytes never has to be held in
 * memory, by this script or by the engine. Pages take their pictures from
 * `pictures` in turn, each page its own picture object, as a scanner's are.
 */
async function writeScan(file, pages, pictures, [width, height]) {
  const handle = await open(file, 'w');
  let at = 0;
  const offsets = [];
  const put = async (chunk) => {
    const bytes =
      typeof chunk === 'string' ? Buffer.from(chunk, 'latin1') : chunk;
    await handle.write(bytes);
    at += bytes.length;
  };
  const object = async (n, body, stream) => {
    offsets[n] = at;
    await put(`${n} 0 obj\n${body}\n`);
    if (stream) {
      await put('stream\n');
      await put(stream);
      await put('\nendstream\n');
    }
    await put('endobj\n');
  };
  try {
    await put('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
    const kids = [];
    for (let k = 0; k < pages; k++) kids.push(`${3 + k * 3} 0 R`);
    await object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    await object(
      2,
      `<< /Type /Pages /Count ${pages} /Kids [${kids.join(' ')}] >>`,
    );
    for (let k = 0; k < pages; k++) {
      const [page, content, picture] = [3, 4, 5].map((n) => n + k * 3);
      const jpeg = pictures[k % pictures.length];
      const draw = Buffer.from(`q 612 0 0 792 0 0 cm /Im0 Do Q`, 'latin1');
      await object(
        page,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /XObject << /Im0 ${picture} 0 R >> >> >>`,
      );
      await object(content, `<< /Length ${draw.length} >>`, draw);
      await object(
        picture,
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
        jpeg,
      );
    }
    const count = 3 + pages * 3;
    const start = at;
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let n = 1; n < count; n++)
      table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
    await put(table);
    await put(
      `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    );
  } finally {
    await handle.close();
  }
}

async function makeDocuments(dir) {
  const docs = {};
  const keep = async (name, bytes) => {
    const file = path.join(dir, `${name}.pdf`);
    await writeFile(file, bytes);
    docs[name] = file;
  };

  // Ten pages, each a scan of about 1 MB.
  const side = [2550, 3300];
  const tenPictures = [];
  for (let i = 0; i < 10; i++)
    tenPictures.push(await scanPicture(...side, 80, 24));
  docs.ten = path.join(dir, 'ten.pdf');
  await writeScan(docs.ten, 10, tenPictures, side);

  await keep('text500', await made.text(500));
  await keep('text5000', await made.text(5_000));

  if (!values['skip-big']) {
    // About 2 MB a page; twelve different pictures, each page its own copy.
    const pictures = [];
    for (let i = 0; i < 12; i++)
      pictures.push(await scanPicture(...side, 85, 40));
    const each = pictures.reduce((sum, one) => sum + one.length, 0) / 12;
    const pages = Math.ceil((390 * 1024 * 1024) / each);
    docs.big = path.join(dir, 'big.pdf');
    await writeScan(docs.big, pages, pictures, side);
    // And one just under what a save may make, for the jobs.
    const under = Math.floor((280 * 1024 * 1024) / each);
    docs.under = path.join(dir, 'under.pdf');
    await writeScan(docs.under, under, pictures, side);
  }
  for (const [name, file] of Object.entries(docs))
    console.log(`  ${name}: ${mb(statSync(file).size)}`);
  return docs;
}

// Workers, built and started as the app does.

/**
 * Bundles the PDF worker into one file, as the app's build does, so it
 * starts as quickly as it does there; under tsx it would be compiled as it
 * loads. Kept in node_modules' cache, where it finds the engine and sharp
 * as the packaged app finds them beside its bundle.
 */
async function buildWorker() {
  const out = path.join(repoDir, 'node_modules', '.cache', 'offlane-speed');
  const file = path.join(out, 'pdf-worker.cjs');
  await build({
    entryPoints: [path.join(repoDir, 'src/main/pdf/worker/index.ts')],
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['mupdf', 'sharp'],
    logLevel: 'error',
  });
  return file;
}

/** Started workers, to end any left when the script does. */
const children = new Set();

/**
 * Starts a worker in `role`, as Electron's utility process would be, and
 * keeps the highest memory any of its answers reports in `seen.memory`.
 * With `growAt`, the first worker started says, in that answer, that it
 * has just passed the reader's memory limit, as one that grew would.
 */
function starter(file, role, seen = { memory: 0, started: 0 }, growAt = 0) {
  return () => {
    const child = fork(file, [role], {
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    children.add(child);
    child.on('exit', () => children.delete(child));
    const first = seen.started === 0;
    let answers = 0;
    const said = (message) => {
      const memory = message?.memory;
      if (typeof memory !== 'number') return message;
      if (memory > seen.memory) seen.memory = memory;
      return first && ++answers === growAt
        ? { ...message, memory: MEMORY_LIMIT + 1 }
        : message;
    };
    seen.started++;
    return {
      postMessage: (message) => child.send(message),
      kill: () => child.kill(),
      on: (event, listener) =>
        child.on(
          event,
          event === 'message' ? (message) => listener(said(message)) : listener,
        ),
      pid: child.pid,
    };
  };
}

/** How much memory a process is using now, in bytes, by asking `ps`, which
 *  both macOS and Linux have. */
function memoryOf(pid) {
  return new Promise((resolve) => {
    const ps = spawn('ps', ['-o', 'rss=', '-p', String(pid)]);
    let text = '';
    ps.stdout.on('data', (part) => (text += part));
    ps.on('close', () => resolve((Number(text.trim()) || 0) * 1024));
    ps.on('error', () => resolve(0));
  });
}

// The reader.

let nextDoc = 1;
const docId = () => `speed${String(nextDoc++).padStart(12, '0')}`;

async function openIn(reader, file) {
  const doc = docId();
  const opened = await reader.ask({ do: 'open', doc, path: file });
  if (opened.state !== 'ready')
    throw new Error(`${path.basename(file)} didn’t open: ${opened.state}`);
  return { doc, pages: opened.info.pages.length };
}

const picture = (
  reader,
  doc,
  page,
  width = THUMB_WIDTH,
  priority = 0,
  signal,
) => reader.ask({ do: 'picture', doc, page, width }, { priority, signal });

/** Asks for pages `from` to `to` as a screen does, all at once, those on
 *  screen first; how long until the last arrives. */
async function screenful(reader, doc, from, count, priority = 0, signal) {
  const started = performance.now();
  const asked = [];
  for (let page = from; page < from + count; page++)
    asked.push(picture(reader, doc, page, THUMB_WIDTH, priority, signal));
  await Promise.all(asked);
  return performance.now() - started;
}

async function measureReader(worker, docs) {
  console.log('\nThe reader');
  const seen = { memory: 0, started: 0 };
  const reader = new PdfReader({ fork: starter(worker, 'reader', seen) });
  try {
    // Started with a small document, as the app's reader would already be
    // running by the time a second PDF is opened; starting it is timed on
    // its own below.
    const warm = await openIn(reader, docs.text500);
    await picture(reader, warm.doc, 0);

    const first = await best(tries, async () => {
      const started = performance.now();
      const { doc } = await openIn(reader, docs.ten);
      await picture(reader, doc, 0);
      const took = performance.now() - started;
      await reader.ask({ do: 'close', doc });
      return took;
    });
    measured(
      'First thumbnail of the 10 MB file',
      ms(first),
      ms(budgets.firstThumbMs),
      first <= budgets.firstThumbMs,
    );

    const cold = await best(tries, async () => {
      const fresh = new PdfReader({ fork: starter(worker, 'reader') });
      try {
        const started = performance.now();
        const { doc } = await openIn(fresh, docs.ten);
        await picture(fresh, doc, 0);
        return performance.now() - started;
      } finally {
        fresh.stop();
      }
    });
    measured('The same, starting the reader first', ms(cold));

    for (const [file, label, text] of [
      [docs.ten, '10 pages of scans', false],
      [docs.text500, '500 pages', true],
      [docs.text5000, '5,000 pages', true],
      [
        docs.big,
        `the ${mb(docs.big ? statSync(docs.big).size : 0)} scan`,
        false,
      ],
    ]) {
      if (!file) continue;
      let opening = Infinity;
      const visible = await best(tries, async () => {
        const started = performance.now();
        const { doc, pages } = await openIn(reader, file);
        opening = Math.min(opening, performance.now() - started);
        await screenful(reader, doc, 0, Math.min(SCREENFUL, pages));
        const took = performance.now() - started;
        await reader.ask({ do: 'close', doc });
        return took;
      });
      measured(`Opening ${label}`, ms(opening));
      if (text)
        measured(
          `Every visible thumbnail of ${label}, from opening`,
          ms(visible),
          ms(budgets.visibleThumbsMs),
          visible <= budgets.visibleThumbsMs,
        );
      else
        measured(
          `Every visible thumbnail of ${label}, from opening`,
          ms(visible),
        );
    }

    // Scrolling from the first page to the last of each document, a
    // screenful at a time, and some pages looked at closely on the way.
    for (const [file, label, text] of [
      [docs.text5000, '5,000 pages', true],
      [docs.big, 'the scan', false],
    ]) {
      if (!file) continue;
      const before = seen.started;
      const { doc, pages } = await openIn(reader, file);
      let slowest = 0;
      for (let from = 0; from < pages; from += SCREENFUL) {
        const count = Math.min(SCREENFUL, pages - from);
        slowest = Math.max(slowest, await screenful(reader, doc, from, count));
        if ((from / SCREENFUL) % 10 === 0)
          await picture(reader, doc, from, 2400);
      }
      await reader.ask({ do: 'close', doc });
      if (text)
        measured(
          `Slowest screenful scrolling through ${label}`,
          ms(slowest),
          ms(budgets.visibleThumbsMs),
          slowest <= budgets.visibleThumbsMs,
        );
      else
        measured(`Slowest screenful scrolling through ${label}`, ms(slowest));
      measured(
        `Reader replaced while scrolling through ${label}`,
        `${seen.started - before} times`,
      );
    }
    measured(
      'Most memory the reader said it used',
      mb(seen.memory),
      `under ${mb(budgets.readerBytes)}`,
      seen.memory < budgets.readerBytes,
    );
  } finally {
    reader.stop();
  }
}

/**
 * Replacing the reader, as it is when it grows past its memory limit, in
 * the middle of a scroll: the scroll must not notice. 500 pages are
 * scrolled a row at a time, every 100 ms, each new row asked for as it
 * comes into view (main keeps the rows already drawn); partway, the reader
 * says it has grown. Each row's wait is compared with the same scroll on a
 * reader that never grows.
 */
async function measureReplacing(worker, docs) {
  console.log('\nReplacing the reader mid-scroll');
  const ROW = 7;
  const scroll = async (growAt) => {
    const seen = { memory: 0, started: 0 };
    const reader = new PdfReader({
      fork: starter(worker, 'reader', seen, growAt),
    });
    try {
      const { doc, pages } = await openIn(reader, docs.text500);
      await screenful(reader, doc, 0, SCREENFUL);
      let slowest = 0;
      let failed = 0;
      const rows = [];
      for (let from = SCREENFUL; from + ROW <= pages; from += ROW) {
        const started = performance.now();
        rows.push(
          screenful(reader, doc, from, ROW)
            .then(() => {
              slowest = Math.max(slowest, performance.now() - started);
            })
            .catch(() => failed++),
        );
        await new Promise((done) => setTimeout(done, 100));
      }
      await Promise.all(rows);
      return { slowest, failed, replaced: seen.started - 1 };
    } finally {
      reader.stop();
    }
  };
  // The picture asked for just after a replacement, against one asked
  // for of a reader that stays.
  const after = async (memoryLimit) => {
    const reader = new PdfReader({
      fork: starter(worker, 'reader'),
      memoryLimit,
      successorEveryMs: 0,
    });
    try {
      const { doc } = await openIn(reader, docs.text500);
      return await best(tries * 2, async (i) => {
        await picture(reader, doc, 100 + i * 2);
        // Time for a successor, if one was started, to load and take over.
        await new Promise((done) => setTimeout(done, 1_500));
        const started = performance.now();
        await picture(reader, doc, 101 + i * 2);
        return performance.now() - started;
      });
    } finally {
      reader.stop();
    }
  };
  const steady = await after(undefined);
  // Past one byte: grown after every answer.
  const fresh = await after(1);
  measured('A picture from a reader that stays', ms(steady));
  measured(
    'A picture just after the reader was replaced',
    ms(fresh),
    `no more than ${ms(steady + 50)}`,
    fresh <= steady + 50,
  );
  let kept = Infinity;
  let replaced = { slowest: Infinity, failed: 0, replaced: 0 };
  for (let i = 0; i < tries; i++) {
    kept = Math.min(kept, (await scroll(0)).slowest);
    // Grown a third of the way down.
    const one = await scroll(20);
    if (one.slowest < replaced.slowest || one.failed > 0) replaced = one;
  }
  measured('The slowest new row while scrolling, reader kept', ms(kept));
  measured(
    `The same, reader replaced ${replaced.replaced} time${replaced.replaced === 1 ? '' : 's'} on the way`,
    ms(replaced.slowest),
    `no more than ${ms(kept + 50)}`,
    replaced.replaced === 1 && replaced.slowest <= kept + 50,
  );
  measured(
    'Pictures that failed while it was replaced',
    String(replaced.failed),
    '0',
    replaced.failed === 0,
  );
}

// Jobs.

/**
 * Runs `job` in a worker of its own, as the app does, in a fresh folder;
 * what came of it, how long it took, and the most memory its process used,
 * looked at every 50 ms.
 */
async function runJob(worker, dir, job, secrets) {
  const folder = mkdtempSync(path.join(dir, 'job-'));
  const before = new Set(children);
  const jobs = new PdfJobs({ fork: starter(worker, 'job') });
  let most = 0;
  const watch = setInterval(() => {
    for (const child of children)
      if (!before.has(child))
        memoryOf(child.pid).then((used) => (most = Math.max(most, used)));
  }, 50);
  const started = performance.now();
  try {
    const result = await jobs.run(job, {
      dir: folder,
      signal: new AbortController().signal,
      secrets,
    });
    const bytes = result.files.reduce(
      (sum, file) => sum + statSync(file).size,
      0,
    );
    const words =
      result.files.length > 0
        ? `${result.files.length} file(s), ${mb(bytes)}`
        : (result.note ?? 'nothing made');
    return { done: true, words, ms: performance.now() - started, most };
  } catch (error) {
    return {
      done: false,
      words: error.message,
      ms: performance.now() - started,
      most,
    };
  } finally {
    clearInterval(watch);
    rmSync(folder, { recursive: true, force: true });
  }
}

const keepAll = { outline: true, perFile: true, fields: true };
const pagesOf = (file, count) =>
  Array.from({ length: count }, (_, page) => ['p', file, page, 0]);

async function measureJobs(worker, docs, dir) {
  if (!docs.big) return;
  console.log('\nJobs on the large scan');
  const reader = new PdfReader({ fork: starter(worker, 'reader') });
  let count;
  try {
    count = (await openIn(reader, docs.big)).pages;
  } finally {
    reader.stop();
  }
  const half = Math.ceil(count / 2);
  const lock = (input) => ({
    kind: 'lock',
    input,
    limits: { print: true, copy: true, edit: true },
  });
  const set = { set: 'Speed Test Password' };
  const cases = [
    {
      what: 'Organize the large scan',
      fits: false,
      job: {
        kind: 'pages',
        inputs: [docs.big],
        plan: {
          v: 1,
          parts: [
            {
              name: 'All',
              pages: [['p', 0, 0, 90], ...pagesOf(0, count).slice(1)],
            },
          ],
        },
        keep: keepAll,
      },
    },
    {
      what: 'Split it in two',
      fits: true,
      job: {
        kind: 'pages',
        inputs: [docs.big],
        plan: {
          v: 1,
          parts: [
            { name: 'One', pages: pagesOf(0, half) },
            { name: 'Two', pages: pagesOf(0, count).slice(half) },
          ],
        },
        keep: keepAll,
      },
    },
    {
      what: 'Merge it with itself',
      fits: false,
      job: {
        kind: 'pages',
        inputs: [docs.big, docs.big],
        plan: {
          v: 1,
          parts: [
            {
              name: 'Both',
              pages: [...pagesOf(0, count), ...pagesOf(1, count)],
            },
          ],
        },
        keep: keepAll,
      },
    },
    {
      what: 'Add Password to it',
      fits: false,
      job: lock(docs.big),
      secrets: set,
    },
    {
      what: `Add Password to the ${mb(statSync(docs.under).size)} scan`,
      fits: true,
      job: lock(docs.under),
      secrets: set,
    },
    {
      what: 'Compress the large scan, Balanced',
      fits: true,
      job: {
        kind: 'compress',
        input: docs.big,
        preset: { dpi: 150, quality: 75 },
      },
    },
    {
      what: 'Weigh it for Compress',
      fits: true,
      job: {
        kind: 'compress-estimate',
        input: docs.big,
        presets: [
          { dpi: 96, quality: 60 },
          { dpi: 150, quality: 75 },
          { dpi: 225, quality: 85 },
        ],
      },
    },
    {
      what: 'Show a page of it before and after',
      fits: true,
      job: {
        kind: 'compress-compare',
        input: docs.big,
        preset: { dpi: 150, quality: 75 },
        page: 0,
        width: 640,
      },
    },
  ];
  for (const { what, fits, job, secrets } of cases) {
    const outcome = await runJob(worker, dir, job, secrets);
    const said = `${outcome.done ? 'done' : 'refused'} in ${ms(outcome.ms)}, ${mb(outcome.most)} at most: ${outcome.words}`;
    // Refused before it runs out: at once, long before the engine's 2 GB.
    measured(
      what,
      said,
      fits ? 'done' : 'refused before it runs out',
      fits ? outcome.done : !outcome.done && outcome.most < 1024 * 1024 * 1024,
    );
  }
}

// Screens.

/** Starts the bench on a free port; its address, and how to stop it. */
async function startBench() {
  const bench = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      path.join(benchDir, 'server.ts'),
      '--port',
      '0',
      '--production',
    ],
    { cwd: repoDir, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  children.add(bench);
  const origin = await new Promise((resolve, reject) => {
    let text = '';
    bench.stdout.on('data', (part) => {
      text += part;
      const found = /PDF bench at (http:\/\/127\.0\.0\.1:\d+)\//.exec(text);
      if (found) resolve(found[1]);
    });
    bench.on('exit', () => reject(new Error('The bench didn’t start.')));
  });
  return { origin, stop: () => bench.kill() };
}

/** Runs in the page before anything else: notes every task that keeps the
 *  page busy for 50 ms or more, as the browser reports them. */
const watchBusy = `
  globalThis.__name = (f) => f;
  globalThis.__busy = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      globalThis.__busy.push({ at: entry.startTime, ms: entry.duration });
  }).observe({ type: 'longtask', buffered: true });
`;

/** In the page: how many thumbnails are mounted, how many of them are in
 *  view, and whether every one in view has its picture. */
function thumbsNow() {
  const list = document.querySelector('[role=listbox]');
  const view = list.getBoundingClientRect();
  let visible = 0;
  let drawn = 0;
  const options = list.querySelectorAll('[role=option]');
  for (const option of options) {
    const box = option.getBoundingClientRect();
    if (box.bottom <= view.top || box.top >= view.bottom) continue;
    if (box.right <= view.left || box.left >= view.right) continue;
    visible++;
    const img = option.querySelector('img');
    if (img && img.complete && img.naturalWidth > 0) drawn++;
  }
  return { mounted: options.length, visible, drawn };
}

/** In the page: scrolls the Board down `step` pixels a frame for `frames`
 *  frames, as a quick trackpad scroll does; the time of each frame. */
function scrollFrames([step, frames]) {
  const list = document.querySelector('[role=listbox]');
  return new Promise((done) => {
    const times = [];
    let last = performance.now();
    let left = frames;
    // Set, never read, as a scroll from the trackpad never makes the page
    // lay itself out to find where it is.
    let top = list.scrollTop;
    const next = (now) => {
      times.push(now - last);
      last = now;
      top += step;
      list.scrollTop = top;
      if (--left > 0) requestAnimationFrame(next);
      else done(times.slice(1));
    };
    requestAnimationFrame(next);
  });
}

const percentile = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
};

/** The longest the page was busy in one go since `since`, in ms. */
const busiestSince = (page, since) =>
  page.evaluate(
    (from) =>
      Math.max(
        0,
        ...globalThis.__busy
          .filter((one) => one.at >= from)
          .map((one) => one.ms),
      ),
    since,
  );

/** Does `act` in the page and gives the longest it was then busy. */
async function busyWhile(page, act) {
  const since = await page.evaluate(() => performance.now());
  await act();
  // Two frames and a little more, so the work it set off is done.
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(done, 300)),
        ),
      ),
  );
  return busiestSince(page, since);
}

async function measureScreen(browserPath, origin, story, label, acts) {
  const running = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  });
  try {
    let visibleMs = Infinity;
    let beyond = 0;
    let frames = [];
    let scrollBusy = 0;
    let loadBusy = Infinity;
    let threadMs = Infinity;
    const busy = {};
    for (let attempt = 0; attempt < tries; attempt++) {
      // A Retina screen, as on a Mac, so thumbnails ask for the pictures
      // they would there.
      const context = await running.newContext({
        viewport: { width: 1220, height: 800 },
        deviceScaleFactor: 2,
      });
      await context.addInitScript({ content: watchBusy });
      const page = await context.newPage();
      await page.goto(`${origin}/story/${story}`, { waitUntil: 'commit' });
      await page.waitForFunction(
        () => {
          const list = document.querySelector('[role=listbox]');
          if (!list) return false;
          const options = [...list.querySelectorAll('[role=option]')];
          const view = list.getBoundingClientRect();
          const inView = options.filter((option) => {
            const box = option.getBoundingClientRect();
            return box.bottom > view.top && box.top < view.bottom;
          });
          return (
            inView.length > 0 &&
            inView.every((option) => {
              const img = option.querySelector('img');
              return img && img.complete && img.naturalWidth > 0;
            })
          );
        },
        null,
        { polling: 'raf', timeout: 30_000 },
      );
      // From when the page was asked for, as a tab opening it would be.
      const shown = await page.evaluate(() => performance.now());
      visibleMs = Math.min(visibleMs, shown);
      loadBusy = Math.min(loadBusy, await busiestSince(page, 0));

      const before = await page.evaluate(thumbsNow);
      const scrolled = await page.evaluate(() => performance.now());
      // What the page's own thread spent while scrolling, script, style
      // and layout together, from Chromium's own counts.
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      const spent = async () =>
        (await cdp.send('Performance.getMetrics')).metrics.find(
          (metric) => metric.name === 'TaskDuration',
        ).value * 1_000;
      const spentBefore = await spent();
      const times = await page.evaluate(scrollFrames, [40, 240]);
      const work = (await spent()) - spentBefore;
      const perFrame = work / times.length;
      threadMs = attempt === 0 ? perFrame : Math.min(threadMs, perFrame);
      const after = await page.evaluate(thumbsNow);
      beyond = Math.max(
        beyond,
        before.mounted - before.visible,
        after.mounted - after.visible,
      );
      if (attempt === 0 || percentile(times, 0.95) < percentile(frames, 0.95))
        frames = times;
      scrollBusy =
        attempt === 0
          ? await busiestSince(page, scrolled)
          : Math.min(scrollBusy, await busiestSince(page, scrolled));

      await page.locator('[role=listbox]').focus();
      for (const [what, act] of acts) {
        const took = await busyWhile(page, () => act(page));
        busy[what] = attempt === 0 ? took : Math.min(busy[what], took);
      }
      await context.close();
    }
    measured(
      `${label}: every visible thumbnail, from asking for the screen`,
      ms(visibleMs),
      ms(budgets.visibleThumbsMs),
      visibleMs <= budgets.visibleThumbsMs,
    );
    measured(`${label}: busiest moment while it opened`, busyFor(loadBusy));
    measured(
      `${label}: thumbnails mounted beyond the view`,
      String(beyond),
      `at most ${budgets.beyondView}`,
      beyond <= budgets.beyondView,
    );
    measured(
      `${label}: the page’s own work for each frame while scrolling`,
      `${threadMs.toFixed(1)} ms`,
      `under ${budgets.frameMs.toFixed(1)} ms, a frame at 60 a second`,
      threadMs < budgets.frameMs,
    );
    // Drawing is done off the page's thread, by the machine's graphics; a
    // browser without them draws in software, slower than a Mac does. A
    // frame's time is as the browser counts it, so allow it a millisecond.
    const shown = percentile(frames, 0.95);
    measured(
      `${label}: frames shown while scrolling, 95% within`,
      `${shown.toFixed(1)} ms, slowest ${percentile(frames, 1).toFixed(1)} ms`,
      `${budgets.frameMs.toFixed(1)} ms`,
      shown <= budgets.frameMs + 1,
    );
    measured(
      `${label}: busiest moment while scrolling`,
      busyFor(scrollBusy),
      `under ${ms(budgets.busyMs)}`,
      scrollBusy < budgets.busyMs,
    );
    for (const [what, took] of Object.entries(busy))
      measured(
        `${label}: busiest moment on ${what}`,
        busyFor(took),
        `under ${ms(budgets.busyMs)}`,
        took < budgets.busyMs,
      );
  } finally {
    await running.close();
  }
}

/** Keys as the Board hears them on a Mac. */
const press = (keys) => (page) => page.keyboard.press(keys);

async function measureScreens() {
  const browser = await findBrowser();
  if (!browser) {
    console.log(
      '\nNo browser found, so no screens were measured. Set CHROME_PATH to a Chromium.',
    );
    return false;
  }
  console.log(`\nScreens, in ${browser.found}: ${browser.path}`);
  const bench = await startBench();
  try {
    const boardActs = [
      ['Select All', press('Meta+A')],
      ['selecting none', press('Escape')],
      [
        'choosing ten pages',
        async (page) => {
          await page.keyboard.press('Home');
          for (let i = 0; i < 9; i++)
            await page.keyboard.press('Shift+ArrowRight');
        },
      ],
      ['moving them one place on', press('Alt+ArrowRight')],
      ['moving them to the end', press('Alt+Meta+ArrowDown')],
      ['Undo', press('Meta+Z')],
      ['duplicating them', press('Meta+D')],
      ['turning them', press('r')],
      ['removing them', press('Backspace')],
      ['Undo again', press('Meta+Z')],
    ];
    await measureScreen(
      browser.path,
      bench.origin,
      'board-long',
      'Board, 500 pages',
      boardActs,
    );
    await measureScreen(
      browser.path,
      bench.origin,
      'board-huge',
      'Board, 5,000 pages',
      boardActs,
    );
    await measureScreen(
      browser.path,
      bench.origin,
      'merge-pdfs-long',
      'Merge, 800 pages',
      [
        ...boardActs,
        [
          'pressing Merge',
          (page) =>
            page.getByRole('button', { name: /^Merge \d+ PDFs$/ }).click(),
        ],
      ],
    );
  } finally {
    bench.stop();
  }
  return true;
}

// Everything, in turn.

async function main() {
  let sawScreens = true;
  const dir = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), 'offlane-speed-')),
  );
  try {
    console.log('Making documents…');
    const docs = await makeDocuments(dir);
    const worker = await buildWorker();
    const only = values.only;
    if (!only || only === 'reader') {
      await measureReader(worker, docs);
      await measureReplacing(worker, docs);
    }
    if (!only || only === 'jobs') await measureJobs(worker, docs, dir);
    if ((!only || only === 'screens') && !values['no-screen'])
      sawScreens = await measureScreens();
  } finally {
    for (const child of children) child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
  const missed = report.filter((line) => line.met === false);
  console.log(
    missed.length === 0
      ? '\nEverything measured was met.'
      : `\n${missed.length} missed:\n${missed.map((line) => `  ${line.what}: ${line.found} (wanted ${line.wanted})`).join('\n')}`,
  );
  process.exitCode = missed.length > 0 ? 1 : sawScreens ? 0 : 2;
}

main().catch((error) => {
  console.error(error);
  for (const child of children) child.kill();
  process.exit(1);
});
