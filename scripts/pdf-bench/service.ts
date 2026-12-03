// What the bench answers in place of main: the calls a page makes on
// window.pdf, and the pictures of pages. It runs the PDF worker's own engine
// code in this process, over the test documents, so a screen on the bench
// shows real pages drawn by the real engine.
//
// Calls answer with the same envelope main's handlers do, and every value
// from the page is checked as main checks it, so a screen meets the same
// answers and the same errors here as in the app. Pages are drawn by the
// worker's own code; until the bench opens documents as the worker does,
// it describes them here, with the engine, as plainly as it can.
//
// For the bench only: nothing in the app imports it.

import { randomBytes } from 'node:crypto';

import {
  type EngineDocument,
  loadEngine,
  openPdf,
} from '../../src/main/pdf/worker/engine';
import { estimateCompress } from '../../src/main/pdf/worker/compress';
import { comparePage } from '../../src/main/pdf/worker/compressLook';
import { drawPage } from '../../src/main/pdf/worker/render';
import { pageInk } from '../../src/main/pdf/worker/ink';
import { pageLinks } from '../../src/main/pdf/worker/links';
import { outlineOf } from '../../src/main/pdf/worker/outline';
import {
  NO_PAGE,
  pageText,
  readLoadedPage,
} from '../../src/main/pdf/worker/text';
import { weightsFrom } from '../../src/main/pdf/worker/weights';
import { foundIn } from '../../src/main/pdf/worker/metadata';
import {
  COMPRESS_PRESETS,
  type PresetName,
} from 'offlane-core/shared/pdf/compress';
import type { IpcResult } from 'offlane-core/shared/ipc';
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
  findIn,
  inPageOrder,
  searchFor,
} from 'offlane-core/shared/pdf/text';
import type {
  PageInfo,
  PdfId,
  PdfInfo,
  PdfOpened,
  Turn,
} from 'offlane-core/shared/pdf/types';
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

/** How many documents stay open at once; opening another closes the one
 *  used least lately. */
const openLimit = 16;

const passwordLength = 1024;

interface Open {
  id: PdfId;
  /** The sample it was opened from, to open it again. */
  token: string;
  /** Goes up each time it is opened again, as main's does. */
  version: number;
  name: string;
  bytes: number;
  document: EngineDocument;
  /** Whether it needed a password to open, and still does. Kept, as asking
   *  the engine again after a password worked would try an empty one. */
  needsPassword: boolean;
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
  /** Closes every open document. */
  closeAll(): void;
}

export function createBench(): Bench {
  // Insertion order is use order: a document used again moves to the end.
  const open = new Map<PdfId, Open>();
  const bytesOf = new Map<string, Promise<Uint8Array>>();
  // The latest page compared, as main keeps it, by its ticket.
  let shown: {
    ticket: string;
    before: Uint8Array;
    after: Uint8Array;
  } | null = null;
  let comparing = 0;

  /** What each preset would likely make of `id`, worked out here by the
   *  worker's own code, as a job would. */
  async function estimate(id: unknown) {
    const found = use(id);
    if (!found || found.locked) return refused('That PDF isn’t open any more.');
    const bytes = await bytesOf.get(found.token)!;
    const names = Object.keys(COMPRESS_PRESETS) as PresetName[];
    const { weight, sizes } = await estimateCompress(
      bytes.slice(),
      found.password ?? '',
      names.map((name) => COMPRESS_PRESETS[name]),
    );
    return ok({
      bytes: weight.total,
      weight,
      sizes: Object.fromEntries(names.map((name, at) => [name, sizes[at]])),
    });
  }

  /** A page as it is and as a preset would make it; a newer comparison
   *  stops this one, as in the app. */
  async function compare(args: unknown[]) {
    const [id, page, preset, width] = args;
    const found = use(id);
    if (!found || found.locked) return refused('That PDF isn’t open any more.');
    if (
      typeof page !== 'number' ||
      !Number.isInteger(page) ||
      page < 0 ||
      page >= found.document.countPages() ||
      typeof preset !== 'string' ||
      !Object.hasOwn(COMPRESS_PRESETS, preset) ||
      !(pageWidths as readonly unknown[]).includes(width)
    )
      return refused('Offlane can’t show that.');
    const mine = ++comparing;
    const bytes = await bytesOf.get(found.token)!;
    const made = await comparePage(
      bytes.slice(),
      found.password ?? '',
      page,
      COMPRESS_PRESETS[preset as PresetName],
      width as number,
    );
    if (mine !== comparing) return refused('Cancelled');
    const ticket = randomBytes(18).toString('base64url');
    shown = { ticket, ...made };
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

  function close(id: PdfId) {
    const found = open.get(id);
    if (!found) return;
    open.delete(id);
    found.document.destroy();
  }

  function opened(found: Open): PdfOpened {
    if (found.locked)
      return { state: 'locked', id: found.id, name: found.name };
    return { state: 'ready', info: describe(found) };
  }

  async function openSample(token: unknown): Promise<IpcResult<PdfOpened>> {
    if (typeof token !== 'string' || token.length > 64)
      return refused('That file can’t be opened.');
    const sample = Object.hasOwn(samples, token) ? samples[token] : null;
    if (!sample)
      return ok({ state: 'failed', name: 'Unknown.pdf', reason: 'gone' });

    let made = bytesOf.get(token);
    if (!made) {
      made = sample.make();
      bytesOf.set(token, made);
      made.catch(() => bytesOf.delete(token));
    }
    const bytes = await made;
    let document: EngineDocument;
    try {
      // The engine keeps what it is given: each document gets a copy.
      document = await openPdf(bytes.slice());
    } catch {
      const reason = looksLikePdf(bytes) ? 'damaged' : 'not-pdf';
      return ok({ state: 'failed', name: sample.name, reason });
    }
    const id = randomBytes(18).toString('base64url');
    const needsPassword = document.needsPassword();
    const found: Open = {
      id,
      token,
      version: 1,
      name: sample.name,
      bytes: bytes.length,
      document,
      needsPassword,
      locked: needsPassword,
    };
    open.set(id, found);
    while (open.size > openLimit) close(open.keys().next().value as PdfId);
    return ok(opened(found));
  }

  function unlock(id: unknown, password: unknown): IpcResult<PdfOpened> {
    const found = use(id);
    if (!found) return refused('That PDF isn’t open any more.');
    if (typeof password !== 'string' || password.length > passwordLength)
      return refused('That password can’t be used.');
    if (found.locked && found.document.authenticatePassword(password) > 0) {
      found.locked = false;
      found.password = password;
    }
    return ok(opened(found));
  }

  /** Opens `id`'s sample again under the same id, as the next version.
   *  The bench's files never change, so its pages are the same. */
  async function reload(id: unknown): Promise<IpcResult<PdfOpened>> {
    const found = use(id);
    if (!found) return refused('That PDF isn’t open any more.');
    const again = await openSample(found.token);
    if (!again.ok || again.value.state === 'failed') {
      close(found.id);
      return again;
    }
    const newId =
      again.value.state === 'ready' ? again.value.info.id : again.value.id;
    const fresh = open.get(newId)!;
    open.delete(newId);
    close(found.id);
    fresh.id = found.id;
    fresh.version = found.version + 1;
    // A file unlocked before opens again without asking, as in the app.
    if (
      fresh.locked &&
      found.password !== undefined &&
      fresh.document.authenticatePassword(found.password) > 0
    ) {
      fresh.locked = false;
      fresh.password = found.password;
    }
    open.set(found.id, fresh);
    return ok(opened(fresh));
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
            return unlock(args[0], args[1]);
          case 'close':
            if (typeof args[0] === 'string') close(args[0]);
            return ok(null);
          case 'onDisk':
            // The bench's samples are made in memory and never change.
            return use(args[0])
              ? ok('same')
              : refused('That PDF isn’t open any more.');
          case 'reload':
            return await reload(args[0]);
          case 'reveal':
            // There is no Finder on the bench: it is enough that it was asked.
            return use(args[0])
              ? ok(null)
              : refused('That PDF isn’t open any more.');
          case 'text': {
            // A page's words, read by the worker's own code and checked as
            // main checks them.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const count = found.document.countPages();
            const page: unknown = args[1];
            if (
              typeof page !== 'number' ||
              !Number.isInteger(page) ||
              page < 0 ||
              page >= count
            )
              return refused(NO_PAGE);
            const text = checkPageText(
              await pageText(found.document, page),
              page,
              count,
            );
            return text
              ? ok(text)
              : refused('Something went wrong with that PDF.');
          }
          case 'outline': {
            // Its bookmarks, read by the worker's own code and checked as
            // main checks them.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const outline = checkOutline(
              outlineOf(found.document),
              found.document.countPages(),
            );
            return outline
              ? ok(outline)
              : refused('Something went wrong with that PDF.');
          }
          case 'search': {
            // Every page at once, with the worker's own reading: the
            // bench's samples are small enough not to need parts.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const query: unknown = args[1];
            if (typeof query !== 'string' || query.length > MAX_QUERY)
              return refused('That can’t be read from this PDF.');
            const wanted = searchFor(query);
            const hits: Hit[] = [];
            const count = found.document.countPages();
            for (
              let i = 0;
              wanted && i < count && hits.length < MAX_HITS;
              i++
            ) {
              const page = found.document.loadPage(i);
              try {
                const { words } = readLoadedPage(page);
                hits.push(...findIn(words, wanted, i, MAX_HITS - hits.length));
              } finally {
                page.destroy();
              }
            }
            return ok(inPageOrder(hits));
          }
          case 'links': {
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const count = found.document.countPages();
            const page: unknown = args[1];
            if (
              typeof page !== 'number' ||
              !Number.isInteger(page) ||
              page < 0 ||
              page >= count
            )
              return refused(NO_PAGE);
            const links = checkLinks(pageLinks(found.document, page), count);
            return links
              ? ok(links)
              : refused('Something went wrong with that PDF.');
          }
          case 'ink': {
            // Where a page has anything drawn, found as the reader finds it.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const page: unknown = args[1];
            if (
              typeof page !== 'number' ||
              !Number.isInteger(page) ||
              page < 0 ||
              page >= found.document.countPages()
            )
              return refused(NO_PAGE);
            return ok(await pageInk(found.document, page));
          }
          case 'openLink':
            // Nothing is opened from the bench: it says it wasn't.
            return use(args[0])
              ? ok(false)
              : refused('That PDF isn’t open any more.');
          case 'weights': {
            // What each page takes, asked in parts as main asks the reader,
            // each part checked as main checks it.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const parts: WeightsPart[] = [];
            let from: number | null = 0;
            while (from !== null) {
              const part = checkWeightsPart(
                await weightsFrom(found.document, from),
                from,
                found.document.countPages(),
              );
              if (!part) return refused('Something went wrong with that PDF.');
              parts.push(part);
              from = part.next;
            }
            return ok(gatherWeights(parts, found.document.countPages()));
          }
          case 'metadata': {
            // What it holds beside its pages, read by the worker's own
            // code and checked as main checks it.
            const found = use(args[0]);
            if (!found || found.locked)
              return refused('That PDF isn’t open any more.');
            const pdf = found.document.asPDF();
            const told = pdf && checkMetadataFound(await foundIn(pdf));
            return told
              ? ok(told)
              : refused('Something went wrong with that PDF.');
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
              : refused('That PDF isn’t open any more.');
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
              : refused('That PDF isn’t open any more.');
          }
          default:
            return refused('The bench can’t answer that yet.');
        }
      } catch {
        // As main does: what went wrong stays here, never a path or a
        // message from the engine.
        return refused('Something went wrong with that PDF.');
      }
    },

    async picture(url) {
      const asked = readPageUrl(url, plainPageBase);
      if (!asked) return missing;
      // The engine first, so nothing waits between finding the document
      // and drawing it: another request in between could close it.
      const engine = await loadEngine();
      const found = use(asked.id);
      if (!found || found.locked) return missing;
      if (asked.page >= found.document.countPages()) return missing;
      try {
        const drawn = drawPage(engine, found.document, asked.page, asked.width);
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
      for (const id of open.keys()) close(id);
    },
  };
}

function looksLikePdf(bytes: Uint8Array) {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return start.includes('%PDF-');
}

const turnOf = (rotate: number): Turn =>
  ((((Math.round(rotate / 90) * 90) % 360) + 360) % 360) as Turn;

/** What a page is told about an open document. */
function describe(found: Open): PdfInfo {
  const { document } = found;
  const pdf = document.asPDF();
  const pages: PageInfo[] = [];
  for (let i = 0; i < document.countPages(); i++) {
    const page = document.loadPage(i);
    try {
      const [x0, y0, x1, y1] = page.getBounds();
      const rotate =
        'getObject' in page ? page.getObject().getInheritable('Rotate') : null;
      pages.push({
        width: x1 - x0,
        height: y1 - y0,
        turn: turnOf(rotate?.isNumber() ? rotate.asNumber() : 0),
        label: page.getLabel() || String(i + 1),
      });
    } finally {
      page.destroy();
    }
  }

  // Read by path from the trailer: the engine's null object, which a
  // missing key gives, can't be read any further on its own.
  const trailer = pdf?.getTrailer();
  const fields = trailer?.get('Root', 'AcroForm', 'Fields');
  const fieldCount = fields?.isArray() ? fields.length : 0;
  let signed = false;
  for (let i = 0; fields && i < fieldCount; i++)
    if (
      fields.get(i, 'FT').isName() &&
      fields.get(i, 'FT').asName() === 'Sig' &&
      fields.get(i, 'V').isDictionary()
    )
      signed = true;

  return {
    id: found.id,
    name: found.name,
    bytes: found.bytes,
    version: found.version,
    pages,
    outline: (document.loadOutline()?.length ?? 0) > 0,
    forms: fieldCount > 0,
    signed,
    xfa: Boolean(trailer && !trailer.get('Root', 'AcroForm', 'XFA').isNull()),
    attachments: pdf ? Object.keys(pdf.getEmbeddedFiles()).length : 0,
    repaired: pdf?.wasRepaired() ?? false,
    limits: {
      print: !document.hasPermission('print'),
      copy: !document.hasPermission('copy'),
      edit: !document.hasPermission('edit'),
    },
    encrypted: found.needsPassword
      ? 'password'
      : trailer && !trailer.get('Encrypt').isNull()
        ? 'limits'
        : 'no',
  };
}
