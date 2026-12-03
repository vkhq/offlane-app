// What the bench answers in place of main: the calls a page makes on
// window.pdf, and the pictures of pages. It runs the PDF worker the core
// ships (offlane-core's dist/pdf-worker.cjs) in a process of its own, as the
// core does, and asks it what main's reader asks, over the test documents
// written to a temporary folder. So a screen on the bench shows real pages
// drawn by the real engine, and meets the same answers and the same errors
// as in the app.
//
// Calls answer with the same envelope main's handlers do, and every value
// from the page is checked as main checks it, as is every answer from the
// worker.
//
// For the bench only: nothing in the app imports it.

import { type ChildProcess, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  FromJob,
  FromReader,
  PagePicture,
  PdfJobResult,
  ReaderAnswers,
  ReaderAsk,
} from 'offlane-core/dist/types/src/pdf/messages.js';
import {
  COMPRESS_PRESETS,
  type PresetName,
} from 'offlane-core/shared/pdf/compress';
import type { IpcResult } from 'offlane-core/shared/ipc';
import type { JobSecrets, PdfJob } from 'offlane-core/shared/pdf/jobs';
import {
  lookUrl,
  plainLookBase,
  readLookUrl,
} from 'offlane-core/shared/pdf/looks';
import {
  pageWidths,
  plainPageBase,
  readPageUrl,
} from 'offlane-core/shared/pdf/pageUrl';
import { checkLinks } from 'offlane-core/shared/pdf/links';
import { checkMetadataFound } from 'offlane-core/shared/pdf/metadata';
import {
  type Hit,
  MAX_HITS,
  MAX_QUERY,
  checkOutline,
  checkPageText,
  checkSearchPart,
  inPageOrder,
} from 'offlane-core/shared/pdf/text';
import type { PdfId, PdfOpened } from 'offlane-core/shared/pdf/types';
import {
  type WeightsPart,
  checkWeightsPart,
  gatherWeights,
} from 'offlane-core/shared/pdf/weights';
import * as made from '../../src/tests/unit/pdf/documents';

/** The password that opens the `locked` sample. Made up, for the bench. */
export const samplePassword = 'Bench Password';

/** The documents a page may open, by the token it names one with, and the
 *  file name each goes by. A token stands for a file the person chose, as
 *  it does in the app. */
const samples: Record<
  string,
  { name: string; make: () => Promise<Uint8Array> }
> = {
  'text-3': { name: 'Three Pages.pdf', make: () => made.text(3) },
  'text-12': { name: 'Lease.pdf', make: () => made.text(12) },
  'mixed-sizes': { name: 'Mixed Sizes.pdf', make: made.mixedSizes },
  turned: { name: 'Turned.pdf', make: made.turned },
  labelled: { name: 'Labelled.pdf', make: made.labelled },
  'with-outline': { name: 'Bookmarks.pdf', make: made.withOutline },
  'with-links': { name: 'Links.pdf', make: made.withLinks },
  'with-form': { name: 'Form.pdf', make: () => made.withForm() },
  'signed-looking': { name: 'Signed.pdf', make: made.signedLooking },
  'scan-3': { name: 'Scan.pdf', make: () => made.scan(3) },
  pictures: { name: 'Pictures.pdf', make: made.pictures },
  'blank-pages': { name: 'Blank Pages.pdf', make: made.blankPages },
  locked: { name: 'Locked.pdf', make: () => made.locked(samplePassword) },
  limited: { name: 'Limited.pdf', make: () => made.limited(samplePassword) },
  truncated: { name: 'Truncated.pdf', make: made.truncated },
  'not-pdf': { name: 'Notes.pdf', make: async () => made.notPdf() },
  'huge-500': { name: 'Huge.pdf', make: () => made.huge(500) },
  'huge-300': { name: 'Longer.pdf', make: () => made.huge(300) },
  'huge-5000': { name: 'Huger.pdf', make: () => made.huge(5_000) },
  cropped: { name: 'Cropped.pdf', make: made.cropped },
  attachments: { name: 'Attachments.pdf', make: made.attachments },
  'with-metadata': { name: 'Plan.pdf', make: made.withMetadata },
  secret: { name: 'Plans.pdf', make: made.secretEverywhere },
};

/** The tokens a page may open. */
export const sampleTokens = Object.keys(samples);

/** The PDF worker as the core's release ships it. */
const workerFile = path.resolve(
  import.meta.dirname,
  '../../node_modules/offlane-core/dist/pdf-worker.cjs',
);

/** How many documents stay open at once; opening another closes the one
 *  used least lately. */
const openLimit = 16;

const passwordLength = 1024;

const NOT_OPEN = 'That PDF isn’t open any more.';
const NO_PAGE = 'This PDF doesn’t have that page.';
const CONFUSED = 'Something went wrong with that PDF.';

/** Words the worker failed with: already said for a person, as main passes
 *  them on. */
class WorkerSaid extends Error {}

/** A message's id, of the plain characters the worker takes. */
const messageId = () => randomBytes(12).toString('hex');

/**
 * The PDF worker in a process of its own, as the core starts it: the reader,
 * which answers asks about open documents, or a job worker, which runs one
 * job. Messages go by structured clone, so pictures come back as bytes.
 */
class Worker {
  private readonly child: ChildProcess;
  private readonly waiting = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  readonly ready: Promise<void>;

  constructor(role: 'reader' | 'job') {
    this.child = fork(workerFile, role === 'reader' ? ['reader'] : [], {
      serialization: 'advanced',
      // It says on its output when its engine loaded: of no use here.
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    let started: (value: void) => void = () => {};
    let failed: (error: Error) => void = () => {};
    this.ready = new Promise<void>((resolve, reject) => {
      started = resolve;
      failed = reject;
    });
    // Nothing need wait on it for a failure to start to be handled.
    this.ready.catch(() => {});
    this.child.on('message', (raw: unknown) => {
      const message = raw as
        | { type: 'ready' }
        | { type: 'unavailable'; message: string }
        | FromReader
        | FromJob;
      switch (message.type) {
        case 'ready':
          started();
          return;
        case 'unavailable':
          failed(new WorkerSaid(message.message));
          return;
        case 'progress':
          return;
      }
      const waiting = this.waiting.get(message.id);
      if (!waiting) return;
      this.waiting.delete(message.id);
      if (message.type === 'failed') {
        waiting.reject(new WorkerSaid(message.message));
      } else {
        waiting.resolve(
          message.type === 'done' ? message.result : message.value,
        );
      }
    });
    this.child.on('exit', () => {
      const gone = new Error('The PDF worker stopped.');
      failed(gone);
      for (const { reject } of this.waiting.values()) reject(gone);
      this.waiting.clear();
    });
  }

  private send(id: string, message: object): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.child.send(message, (error) => {
        if (!error) return;
        this.waiting.delete(id);
        reject(error);
      });
    });
  }

  /** Asks the reader about an open document. */
  async ask<K extends ReaderAsk['do']>(
    ask: Extract<ReaderAsk, { do: K }>,
  ): Promise<ReaderAnswers[K]> {
    await this.ready;
    const id = messageId();
    return (await this.send(id, {
      type: 'ask',
      id,
      ask,
    })) as ReaderAnswers[K];
  }

  /** Runs a job, writing in `dir`. */
  async run(job: PdfJob, dir: string, secrets: JobSecrets) {
    await this.ready;
    const id = messageId();
    return (await this.send(id, {
      type: 'run',
      id,
      job,
      dir,
      secrets,
    })) as PdfJobResult;
  }

  stop() {
    this.child.kill();
  }
}

interface Open {
  id: PdfId;
  /** The sample it was opened from, to open it again. */
  token: string;
  /** Where its sample was written, as the reader opens it. */
  file: string;
  /** Goes up each time it is opened again, as main's does. */
  version: number;
  pages: number;
  locked: boolean;
  /** The password that unlocked it, kept as main keeps one, so it opens
   *  again without asking. */
  password?: string;
}

/** A picture, or why there isn't one. */
export interface Answer {
  status: 200 | 404 | 500;
  type: string;
  body: Uint8Array;
}

const missing: Answer = {
  status: 404,
  type: 'text/plain; charset=utf-8',
  body: new TextEncoder().encode('Not found.'),
};

const ok = <T>(value: T): IpcResult<T> => ({ ok: true, value });
const refused = (message: string): IpcResult<never> => ({
  ok: false,
  error: { message },
});

export interface Bench {
  /** Answers one call on window.pdf, by name, with the page's arguments. */
  call(name: string, args: unknown): Promise<IpcResult<unknown>>;
  /** Answers a request for a page's picture, by its URL's path and query. */
  picture(url: string): Promise<Answer>;
  /** Answers a request for a picture compared, by its URL's path. */
  look(url: string): Answer;
  /** Closes every open document, stops the worker and removes the
   *  samples written for it. */
  closeAll(): void;
}

export function createBench(): Bench {
  // Insertion order is use order: a document used again moves to the end.
  const open = new Map<PdfId, Open>();
  const written = new Map<string, Promise<string>>();
  let folder: string | null = null;
  let reader: Worker | null = null;
  // The latest page compared, as main keeps it, by its ticket.
  let shown: {
    ticket: string;
    before: Uint8Array;
    after: Uint8Array;
  } | null = null;
  let comparing = 0;

  /** The bench's own temporary folder, only its user's. */
  function where(): string {
    folder ??= realpathSync(
      mkdtempSync(path.join(tmpdir(), 'offlane-pdf-bench-')),
    );
    return folder;
  }

  const theReader = () => (reader ??= new Worker('reader'));

  /** The file a sample is read from, written the first time it is asked
   *  for under the name it goes by. */
  function sampleFile(token: string): Promise<string> {
    let file = written.get(token);
    if (!file) {
      const sample = samples[token];
      file = sample.make().then((bytes) => {
        const dir = path.join(where(), token);
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const at = path.join(dir, sample.name);
        writeFileSync(at, bytes, { mode: 0o600 });
        return at;
      });
      written.set(token, file);
      file.catch(() => written.delete(token));
    }
    return file;
  }

  /** A job worker for one job, as the core starts one for each. */
  async function runJob(job: PdfJob, found: Open): Promise<PdfJobResult> {
    const worker = new Worker('job');
    const dir = mkdtempSync(path.join(where(), 'job-'));
    try {
      return await worker.run(
        job,
        dir,
        found.password === undefined ? {} : { open: [found.password] },
      );
    } finally {
      worker.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** What each preset would likely make of `id`, as main asks a job
   *  worker. */
  async function estimate(id: unknown) {
    const found = use(id);
    if (!found || found.locked) return refused(NOT_OPEN);
    const names = Object.keys(COMPRESS_PRESETS) as PresetName[];
    const { look } = await runJob(
      {
        kind: 'compress-estimate',
        input: found.file,
        presets: names.map((name) => ({ ...COMPRESS_PRESETS[name] })),
      },
      found,
    );
    if (look?.kind !== 'estimate') return refused(CONFUSED);
    return ok({
      bytes: look.weight.total,
      weight: look.weight,
      sizes: Object.fromEntries(
        names.map((name, at) => [name, look.sizes[at]]),
      ),
    });
  }

  /** A page as it is and as a preset would make it; a newer comparison
   *  stops this one, as in the app. */
  async function compare(args: unknown[]) {
    const [id, page, preset, width] = args;
    const found = use(id);
    if (!found || found.locked) return refused(NOT_OPEN);
    if (
      !isPage(page, found) ||
      typeof preset !== 'string' ||
      !Object.hasOwn(COMPRESS_PRESETS, preset) ||
      !(pageWidths as readonly unknown[]).includes(width)
    )
      return refused('Offlane can’t show that.');
    const mine = ++comparing;
    const { look } = await runJob(
      {
        kind: 'compress-compare',
        input: found.file,
        page,
        preset: { ...COMPRESS_PRESETS[preset as PresetName] },
        width: width as (typeof pageWidths)[number],
      },
      found,
    );
    if (mine !== comparing) return refused('Cancelled');
    if (look?.kind !== 'compare') return refused(CONFUSED);
    const ticket = randomBytes(18).toString('base64url');
    shown = { ticket, before: look.before, after: look.after };
    return ok({
      before: lookUrl(plainLookBase, ticket, 'before'),
      after: lookUrl(plainLookBase, ticket, 'after'),
    });
  }

  function use(id: unknown): Open | null {
    if (typeof id !== 'string') return null;
    const found = open.get(id);
    if (!found) return null;
    open.delete(id);
    open.set(id, found);
    return found;
  }

  function isPage(page: unknown, found: Open): page is number {
    return (
      typeof page === 'number' &&
      Number.isInteger(page) &&
      page >= 0 &&
      page < found.pages
    );
  }

  function close(id: PdfId) {
    if (!open.delete(id)) return;
    theReader()
      .ask({ do: 'close', doc: id })
      .catch(() => {});
  }

  /** Notes what the reader said of a document it opened. */
  function took(found: Open, opened: PdfOpened): PdfOpened {
    if (opened.state === 'ready') {
      found.locked = false;
      found.pages = opened.info.pages.length;
      return {
        state: 'ready',
        info: { ...opened.info, version: found.version },
      };
    }
    found.locked = opened.state === 'locked';
    return opened;
  }

  async function openSample(token: unknown): Promise<IpcResult<PdfOpened>> {
    if (typeof token !== 'string' || token.length > 64)
      return refused('That file can’t be opened.');
    if (!Object.hasOwn(samples, token))
      return ok({ state: 'failed', name: 'Unknown.pdf', reason: 'gone' });
    const file = await sampleFile(token);
    const id = randomBytes(18).toString('base64url');
    const opened = await theReader().ask({ do: 'open', doc: id, path: file });
    if (opened.state === 'failed') return ok(opened);
    const found: Open = {
      id,
      token,
      file,
      version: 1,
      pages: 0,
      locked: true,
    };
    open.set(id, found);
    while (open.size > openLimit) close(open.keys().next().value as PdfId);
    return ok(took(found, opened));
  }

  async function unlock(
    id: unknown,
    password: unknown,
  ): Promise<IpcResult<PdfOpened>> {
    const found = use(id);
    if (!found) return refused(NOT_OPEN);
    if (typeof password !== 'string' || password.length > passwordLength)
      return refused('That password can’t be used.');
    const opened = await theReader().ask({
      do: 'unlock',
      doc: found.id,
      path: found.file,
      password,
    });
    const told = took(found, opened);
    if (told.state === 'ready') found.password = password;
    return ok(told);
  }

  /** Opens `id`'s sample again under the same id, as the next version.
   *  The bench's files never change, so its pages are the same. */
  async function reload(id: unknown): Promise<IpcResult<PdfOpened>> {
    const found = use(id);
    if (!found) return refused(NOT_OPEN);
    found.version += 1;
    let opened = await theReader().ask({
      do: 'open',
      doc: found.id,
      path: found.file,
    });
    // A file unlocked before opens again without asking, as in the app.
    if (opened.state === 'locked' && found.password !== undefined) {
      opened = await theReader().ask({
        do: 'unlock',
        doc: found.id,
        path: found.file,
        password: found.password,
      });
    }
    if (opened.state === 'failed') {
      close(found.id);
      return ok(opened);
    }
    return ok(took(found, opened));
  }

  /** An open, unlocked document's page, or why not. */
  function pageOf(id: unknown, page: unknown) {
    const found = use(id);
    if (!found || found.locked) return { refusal: refused(NOT_OPEN) };
    if (!isPage(page, found)) return { refusal: refused(NO_PAGE) };
    return { found, page };
  }

  return {
    async call(name, args) {
      if (!Array.isArray(args) || args.length > 4)
        return refused('That call can’t be made.');
      try {
        switch (name) {
          case 'open':
            return await openSample(args[0]);
          case 'unlock':
            return await unlock(args[0], args[1]);
          case 'close':
            if (typeof args[0] === 'string') close(args[0]);
            return ok(null);
          case 'onDisk':
            // The bench's samples are made once and never change.
            return use(args[0]) ? ok('same') : refused(NOT_OPEN);
          case 'reload':
            return await reload(args[0]);
          case 'reveal':
            // There is no Finder on the bench: it is enough that it was asked.
            return use(args[0]) ? ok(null) : refused(NOT_OPEN);
          case 'text': {
            const asked = pageOf(args[0], args[1]);
            if (asked.refusal) return asked.refusal;
            const { found, page } = asked;
            const text = checkPageText(
              await theReader().ask({ do: 'text', doc: found.id, page }),
              page,
              found.pages,
            );
            return text ? ok(text) : refused(CONFUSED);
          }
          case 'outline': {
            const found = use(args[0]);
            if (!found || found.locked) return refused(NOT_OPEN);
            const outline = checkOutline(
              await theReader().ask({ do: 'outline', doc: found.id }),
              found.pages,
            );
            return outline ? ok(outline) : refused(CONFUSED);
          }
          case 'search': {
            // Asked of the reader in parts, as main asks, each checked.
            const found = use(args[0]);
            if (!found || found.locked) return refused(NOT_OPEN);
            const [, query, from = 0] = args;
            if (typeof query !== 'string' || query.length > MAX_QUERY)
              return refused('That can’t be read from this PDF.');
            if (!isPage(from, found)) return refused(NO_PAGE);
            const hits: Hit[] = [];
            let skip: number | null = query.trim() ? 0 : null;
            while (skip !== null && hits.length < MAX_HITS) {
              const part = checkSearchPart(
                await theReader().ask({
                  do: 'search',
                  doc: found.id,
                  query,
                  from,
                  skip,
                }),
                skip,
                found.pages,
              );
              if (!part) return refused(CONFUSED);
              hits.push(...part.hits.slice(0, MAX_HITS - hits.length));
              skip = part.next;
            }
            return ok(inPageOrder(hits));
          }
          case 'links': {
            const asked = pageOf(args[0], args[1]);
            if (asked.refusal) return asked.refusal;
            const { found, page } = asked;
            const links = checkLinks(
              await theReader().ask({ do: 'links', doc: found.id, page }),
              found.pages,
            );
            return links ? ok(links) : refused(CONFUSED);
          }
          case 'ink': {
            // Where a page has anything drawn, found by the reader.
            const asked = pageOf(args[0], args[1]);
            if (asked.refusal) return asked.refusal;
            const { found, page } = asked;
            return ok(
              await theReader().ask({ do: 'ink', doc: found.id, page }),
            );
          }
          case 'openLink':
            // Nothing is opened from the bench: it says it wasn't.
            return use(args[0]) ? ok(false) : refused(NOT_OPEN);
          case 'weights': {
            // What each page takes, asked in parts as main asks the reader,
            // each part checked as main checks it.
            const found = use(args[0]);
            if (!found || found.locked) return refused(NOT_OPEN);
            const parts: WeightsPart[] = [];
            let from: number | null = 0;
            while (from !== null) {
              const part = checkWeightsPart(
                await theReader().ask({
                  do: 'weights',
                  doc: found.id,
                  from,
                }),
                from,
                found.pages,
              );
              if (!part) return refused(CONFUSED);
              parts.push(part);
              from = part.next;
            }
            return ok(gatherWeights(parts, found.pages));
          }
          case 'metadata': {
            const found = use(args[0]);
            if (!found || found.locked) return refused(NOT_OPEN);
            const told = checkMetadataFound(
              await theReader().ask({ do: 'metadata', doc: found.id }),
            );
            return told ? ok(told) : refused(CONFUSED);
          }
          case 'estimate':
            return await estimate(args[0]);
          case 'compare':
            return await compare(args);
          case 'setSecret': {
            // As setSecrets: a ticket of the right shape, for an open PDF.
            const found = use(args[0]);
            return found && !found.locked
              ? ok(`secret:${randomBytes(24).toString('base64url')}`)
              : refused(NOT_OPEN);
          }
          case 'setSecrets': {
            // No run is made on the bench: a ticket of the right shape is
            // enough, for open PDFs only. No password is said back.
            const ids: unknown = args[0];
            const fine =
              Array.isArray(ids) &&
              ids.length > 0 &&
              ids.every((id) => {
                const found = use(id);
                return found !== null && !found.locked;
              });
            return fine
              ? ok(`secret:${randomBytes(24).toString('base64url')}`)
              : refused(NOT_OPEN);
          }
          default:
            return refused('The bench can’t answer that yet.');
        }
      } catch (error) {
        // As main does: the worker's own words, which are said for a
        // person; anything else stays here, never a path.
        return refused(error instanceof WorkerSaid ? error.message : CONFUSED);
      }
    },

    async picture(url) {
      const asked = readPageUrl(url, plainPageBase);
      if (!asked) return missing;
      const found = use(asked.id);
      if (!found || found.locked || !isPage(asked.page, found)) return missing;
      try {
        const drawn: PagePicture = await theReader().ask({
          do: 'picture',
          doc: found.id,
          page: asked.page,
          width: asked.width,
        });
        return { status: 200, type: drawn.type, body: drawn.bytes };
      } catch {
        return { ...missing, status: 500 };
      }
    },

    look(url) {
      const asked = readLookUrl(url, plainLookBase);
      if (!asked || !shown || shown.ticket !== asked.ticket) return missing;
      return {
        status: 200,
        type: 'image/png',
        body: asked.side === 'before' ? shown.before : shown.after,
      };
    },

    closeAll() {
      open.clear();
      reader?.stop();
      reader = null;
      written.clear();
      if (folder) rmSync(folder, { recursive: true, force: true });
      folder = null;
    },
  };
}
