// SPDX-License-Identifier: GPL-3.0-or-later
// The pdf:// pictures, when the core runs in its own process: a page's
// picture, and the two pictures of a comparison, drawn by the core and sent
// back as bytes after its answer. The page asks with the same URLs as when
// the core runs in this process, and gets the same answers, so it can't
// tell the two apart.
//
// Each URL is read back exactly as the shared code makes it before anything
// is asked of the core, and the call goes on the page's own connection, the
// one that opened the PDF: the core answers only for PDFs that connection
// has open. A page never learns more from a refusal than "no picture".
//
// No Electron value is imported: the methods are passed in, so unit tests
// call this with fakes.
import type { CallOutcome } from 'offlane-core/shared/core/errors';
import { errorCodes } from 'offlane-core/shared/core/errors';
import type { OwnerKey } from 'offlane-core/shared/core/owner';
import { appLookBase, readLookUrl } from 'offlane-core/shared/pdf/looks';
import {
  type PagePriority,
  readPageUrl,
} from 'offlane-core/shared/pdf/pageUrl';
import { appContext, localPage, type MethodTable } from '../ipc/adapter';

/** Said with every answer, picture or not: nothing is kept or guessed. */
const always = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

const noPicture = (status: number) =>
  new Response(null, { status, headers: always });

/** The kinds of picture each method may answer with; anything else the
 *  core sent is not shown. */
const pictureTypes: Record<string, ReadonlySet<string>> = {
  'pdf.picture': new Set(['image/jpeg', 'image/png']),
  'pdf.lookPicture': new Set(['image/png']),
};

/** Refusals that mean the core was asked for something that isn't there,
 *  rather than that it couldn't draw it now. */
const notThere: ReadonlySet<number> = new Set([
  errorCodes.badParams,
  errorCodes.noMethod,
  errorCodes.forbidden,
  errorCodes.unauthenticated,
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The answer to a picture's request from what the core sent: its bytes, of
 * the kind and size its answer says, or no picture. A refusal is a 404, as
 * the core in this process gives for a page that isn't open; anything else
 * (the core away, the drawing stopped) a 503, which the page may ask again.
 */
export function pictureResponse(
  method: string,
  outcome: CallOutcome,
  bytes: Uint8Array | undefined,
): Response {
  if ('error' in outcome) {
    return noPicture(notThere.has(outcome.error.code) ? 404 : 503);
  }
  const { result } = outcome;
  const type = isRecord(result) ? result.type : undefined;
  if (
    !bytes ||
    !isRecord(result) ||
    result.binary !== true ||
    typeof type !== 'string' ||
    !pictureTypes[method]?.has(type) ||
    result.size !== bytes.byteLength
  ) {
    return noPicture(503);
  }
  // Typed as a view of any buffer; a Response reads only this view of it.
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      ...always,
      'Content-Type': type,
      'Content-Length': String(bytes.byteLength),
    },
  });
}

/** How many pictures one page may have asked the core for at once. The
 *  core answers at most 64 calls in flight on a connection, and the page's
 *  other calls share it, so a long board of pages never takes them all. */
export const PICTURES_AT_ONCE = 24;

/** How many may wait their turn; more are refused, as the core in this
 *  process refuses them. */
export const MAX_WAITING_PICTURES = 2000;

/** Which wait goes first: those on screen, then those just off it, then the
 *  rest, each in the order asked. A comparison's picture is on screen. */
const ranks: Record<PagePriority, number> = { visible: 0, near: 1, rest: 2 };

type Waiting = { rank: number; go: () => void };

/**
 * One page's turns at the core: at most `limit` pictures asked for at once,
 * the others waiting in order of their rank. `take` resolves with a function
 * that gives the turn back, or with null when the request was given up while
 * it waited, or too many were waiting.
 */
export class PictureTurns {
  private running = 0;
  private readonly waiting: Waiting[] = [];

  constructor(
    private readonly limit = PICTURES_AT_ONCE,
    private readonly maxWaiting = MAX_WAITING_PICTURES,
  ) {}

  /** Whether nothing is asked for or waiting, so the turns can go. */
  get idle(): boolean {
    return this.running === 0 && this.waiting.length === 0;
  }

  take(rank: number, signal: AbortSignal): Promise<(() => void) | null> {
    if (signal.aborted) return Promise.resolve(null);
    if (this.running < this.limit) {
      this.running += 1;
      return Promise.resolve(this.giveBack());
    }
    if (this.waiting.length >= this.maxWaiting) return Promise.resolve(null);
    return new Promise((resolve) => {
      const entry: Waiting = {
        rank,
        go: () => {
          signal.removeEventListener('abort', leave);
          this.running += 1;
          resolve(this.giveBack());
        },
      };
      const leave = () => {
        const at = this.waiting.indexOf(entry);
        if (at >= 0) this.waiting.splice(at, 1);
        resolve(null);
      };
      signal.addEventListener('abort', leave, { once: true });
      // After the last of the same rank or better, so each rank keeps the
      // order it was asked in.
      const at = this.waiting.findIndex((other) => other.rank > rank);
      this.waiting.splice(at < 0 ? this.waiting.length : at, 0, entry);
    });
  }

  /** Gives a turn back once, and lets the next waiting go. */
  private giveBack(): () => void {
    let given = false;
    return () => {
      if (given) return;
      given = true;
      this.running -= 1;
      this.waiting.shift()?.go();
    };
  }
}

/**
 * Answers pdf:// for the page `owner` names (null when no page may have
 * pictures now) by asking the core over that page's own connection. A
 * request the page gives up on (a thumbnail scrolled away) stops the
 * drawing in the core too.
 */
export function socketPdfPictures(
  registry: Pick<MethodTable, 'call'>,
  makeTurns: () => PictureTurns = () => new PictureTurns(),
) {
  // Each page's turns, kept only while it has pictures asked for.
  const turnsOf = new Map<number, PictureTurns>();
  return async (request: Request, owner: OwnerKey | null) => {
    if (request.method !== 'GET') return noPicture(405);
    const page = owner === null ? null : localPage(owner);
    if (page === null) return noPicture(404);

    const look = request.url.startsWith(appLookBase);
    const asked = look ? readLookUrl(request.url) : readPageUrl(request.url);
    if (!asked) return noPicture(404);
    const method = look ? 'pdf.lookPicture' : 'pdf.picture';

    const turns = turnsOf.get(page) ?? makeTurns();
    turnsOf.set(page, turns);
    const rank = 'priority' in asked ? ranks[asked.priority] : ranks.visible;
    const done = await turns.take(rank, request.signal);
    if (!done) {
      if (turns.idle && turnsOf.get(page) === turns) turnsOf.delete(page);
      return noPicture(503);
    }
    try {
      return await draw(registry, method, page, asked, request.signal);
    } finally {
      done();
      if (turns.idle && turnsOf.get(page) === turns) turnsOf.delete(page);
    }
  };
}

/** Asks the core for one picture, for the page `page`, and answers with it. */
async function draw(
  registry: Pick<MethodTable, 'call'>,
  method: string,
  page: number,
  asked: unknown,
  signal: AbortSignal,
): Promise<Response> {
  let bytes: Uint8Array | undefined;
  const ctx = {
    ...appContext({ id: page }, (sent) => {
      bytes = sent;
    }),
    signal,
  };
  const outcome = await registry.call(method, ctx, asked);
  return pictureResponse(method, outcome, bytes);
}
