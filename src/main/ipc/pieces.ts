// Bytes a page sends or is sent, carried in pieces when the core is in its
// own process. In one process a page's recording piece, or a whole GIF,
// goes to and from the core's objects as it is. Over the socket a message
// carries at most 1 MB of JSON, and bytes come back only as one binary
// frame of at most 16 MB, so a recording's pieces go as base64 text of at
// most 512 KB each, and a GIF comes back piece by piece from where the last
// one ended, as a tool's preview does once it is made. The page sees no
// difference: it still sends a piece, and gets the whole GIF or preview. An
// older core sends a preview in its answer, as JSON, and it is made bytes
// again here, so the page is given bytes however the core sent them.
import {
  type CallOutcome,
  type CoreError,
  errorCodes,
} from 'offlane-core/shared/core/errors';
import type { CallContext } from 'offlane-core/dist/core.js';
import { PREVIEW_UNREADABLE, previewFrom } from '../../shared/previewBytes';
import type { MethodTable } from './adapter';

/** The most bytes of a recording the core takes in one call: an even
 *  number, so a meeting's piece is never cut mid-sample. */
export const RECORDING_PIECE_BYTES = 512 * 1024;

/** The largest GIF the app plays, as the core says too. */
export const MAX_GIF_BYTES = 1024 * 1024 * 1024;

/** The largest preview shown, as the core says too. */
export const MAX_PREVIEW_BYTES = 256 * 1024 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A recording's piece as the page sent it, as bytes: an ArrayBuffer, or a
 * view of one. Anything else is null, and goes to the core as it was sent,
 * for it to refuse.
 */
export function bytesOf(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

/**
 * `bytes` cut into pieces of at most `most` bytes, each as base64 text, in
 * order. An empty piece is still one piece, so the call is made and the
 * core still checks the recording is the caller's.
 */
export function base64Pieces(
  bytes: Uint8Array,
  most = RECORDING_PIECE_BYTES,
): string[] {
  if (bytes.byteLength === 0) return [''];
  const pieces: string[] = [];
  for (let start = 0; start < bytes.byteLength; start += most) {
    pieces.push(
      Buffer.from(
        bytes.buffer,
        bytes.byteOffset + start,
        Math.min(most, bytes.byteLength - start),
      ).toString('base64'),
    );
  }
  return pieces;
}

const changed: CoreError = {
  code: errorCodes.failed,
  message: 'This GIF couldn’t be read. Try again.',
};

const unreadable: CoreError = {
  code: errorCodes.failed,
  message: PREVIEW_UNREADABLE,
};

/** What the core says of a preview that was stopped, said here of one
 *  stopped between its pieces. */
const cancelled: CoreError = { code: errorCodes.failed, message: 'Cancelled' };

/** What the core said of one piece of a file, checked against what came. */
type FilePiece = { size: number; start: number; length: number };

/**
 * One piece's answer, checked: the whole file's size, at most `most`; where
 * the piece starts, which must be where it was asked from; and how long it
 * is, which must be the bytes that came and must not run past the end. Null
 * if any of that is wrong.
 */
export function checkPiece(
  result: unknown,
  asked: number,
  bytes: Uint8Array | undefined,
  most: number,
): FilePiece | null {
  if (!isRecord(result) || result.binary !== true || !bytes) return null;
  const { size, start, length } = result;
  if (
    !Number.isSafeInteger(size) ||
    (size as number) < 0 ||
    (size as number) > most ||
    start !== asked ||
    !Number.isSafeInteger(length) ||
    length !== bytes.byteLength ||
    asked + (length as number) > (size as number)
  ) {
    return null;
  }
  return { size: size as number, start: asked, length: length as number };
}

/** A file the core sends in pieces, and what is said when it can't be put
 *  together. */
type PiecedFile = {
  method: 'jobs.gifBytes' | 'jobs.previewBytes';
  id: unknown;
  /** The most bytes it may have. */
  most: number;
  /** Its size, where the core has said it already. */
  size?: number;
  /** Said when a piece doesn't fit. */
  wrong: CoreError;
  /** Whether nobody wants it any more: no further piece is asked for. */
  stopped?: () => boolean;
};

/**
 * The whole file, asked for piece by piece, each from where the last ended.
 * A piece that doesn't fit what came before (the file changed while it was
 * read) fails it rather than give a mix of two files.
 */
async function wholeFile(
  table: MethodTable,
  ctx: CallContext,
  { method, id, most, size, wrong, stopped = () => false }: PiecedFile,
): Promise<{ whole: Uint8Array } | { error: CoreError }> {
  let whole: Uint8Array | null = null;
  let expected = size;
  let start = 0;
  for (;;) {
    let bytes: Uint8Array | undefined;
    const outcome = await table.call(
      method,
      {
        ...ctx,
        binary: (sent) => {
          bytes = sent;
        },
      },
      { id, start },
    );
    if (stopped()) return { error: cancelled };
    if ('error' in outcome) return outcome;
    const piece = checkPiece(outcome.result, start, bytes, most);
    if (!piece || piece.size !== (expected ?? piece.size)) {
      return { error: wrong };
    }
    expected = piece.size;
    whole ??= new Uint8Array(piece.size);
    if (bytes) whole.set(bytes, start);
    start += piece.length;
    if (start >= piece.size) return { whole };
    // A piece with nothing in it, short of the end, would never finish.
    if (piece.length === 0) return { error: wrong };
  }
}

/** The whole GIF, handed to the caller's `binary` in one, as the core in
 *  this process hands it. */
async function wholeGif(
  table: MethodTable,
  ctx: CallContext,
  id: unknown,
): Promise<CallOutcome> {
  const made = await wholeFile(table, ctx, {
    method: 'jobs.gifBytes',
    id,
    most: MAX_GIF_BYTES,
    wrong: changed,
  });
  if ('error' in made) return made;
  ctx.binary?.(made.whole);
  return { result: { binary: true, size: made.whole.byteLength } };
}

/** A preview being made or fetched, and whether it was cancelled or
 *  replaced since. */
type PreviewRun = { stopped: boolean };

/**
 * A tool's preview, its bytes as bytes: made, then fetched in pieces, or
 * from the answer itself, where a core too old to send pieces put them as
 * JSON. One without any fails the call, rather than leave the page to draw
 * what isn't a picture. Once `run` is stopped no further piece is asked for,
 * and the answer is that it was cancelled, even if all of it had come.
 */
async function wholePreview(
  table: MethodTable,
  ctx: CallContext,
  params: Record<string, unknown>,
  run: PreviewRun,
): Promise<CallOutcome> {
  const { id } = params;
  const stopped = () => run.stopped || ctx.signal.aborted;
  const fetched = async (): Promise<CallOutcome> => {
    const outcome = await table.call('jobs.makePreview', ctx, {
      ...params,
      pieces: true,
    });
    if (stopped()) return { error: cancelled };
    if ('error' in outcome) return outcome;
    const answer = outcome.result;
    let sent: Uint8Array | undefined;
    if (isRecord(answer) && answer.bytes === undefined) {
      if (typeof answer.size !== 'number') return { error: unreadable };
      const made = await wholeFile(table, ctx, {
        method: 'jobs.previewBytes',
        id,
        most: MAX_PREVIEW_BYTES,
        size: answer.size,
        wrong: unreadable,
        stopped,
      });
      if ('error' in made) return made;
      sent = made.whole;
    }
    const preview = previewFrom(answer, sent);
    return preview ? { result: preview } : { error: unreadable };
  };
  const outcome = await fetched();
  // The core keeps a preview until its last piece is read, so one given up
  // here is let go of there. One cancelled already has been, and the id of
  // one replaced is another's by now.
  const givenUp =
    ctx.signal.aborted || ('error' in outcome && outcome.error === unreadable);
  if (givenUp && !run.stopped) {
    const { signal } = new AbortController();
    await table
      .call('jobs.cancelPreview', { ...ctx, signal }, { id })
      .catch(() => {});
  }
  return outcome;
}

/**
 * The methods a page calls, with those that carry bytes carried in pieces
 * the core's socket can take. A recording's piece goes as base64 text, cut
 * to the most the core takes in one call, each written before the next is
 * sent, so the pieces stay in order; the first that fails ends it, as one
 * failed write would. A GIF asked for whole comes back in pieces and is
 * handed on whole. A meeting's piece is cut as a recording's is, each part
 * placed where the last ended. A preview is made, then fetched in pieces;
 * cancelling it, or making another with its id, stops it between two of
 * them. Everything else is called as it is.
 */
export function inPieces(table: MethodTable): MethodTable {
  /** The previews under way, by the page that asked and their id. An id that
   *  isn't text names none, and the core refuses it. */
  const previews = new Map<string, PreviewRun>();
  const previewKey = (ctx: CallContext, id: unknown) =>
    `${ctx.owner}|${typeof id === 'string' ? id : ''}`;
  const stopPreview = (key: string) => {
    const run = previews.get(key);
    if (run) run.stopped = true;
  };

  return {
    has: (name) => table.has(name),
    async call(name, ctx, params) {
      if (name === 'recordings.append' && isRecord(params)) {
        const bytes = bytesOf(params.data);
        if (!bytes) return table.call(name, ctx, params);
        let outcome: CallOutcome = { result: null };
        for (const data of base64Pieces(bytes)) {
          outcome = await table.call(name, ctx, { id: params.id, data });
          if ('error' in outcome) return outcome;
        }
        return outcome;
      }
      // A meeting's piece is cut the same way, each part starting where the
      // one before it ended, in samples: two bytes each, and a part is
      // always a whole number of them.
      if (name === 'meetings.append' && isRecord(params)) {
        const bytes = bytesOf(params.data);
        const { at } = params;
        if (!bytes || typeof at !== 'number') {
          return table.call(name, ctx, params);
        }
        let outcome: CallOutcome = { result: null };
        let start = at;
        for (const data of base64Pieces(bytes)) {
          outcome = await table.call(name, ctx, {
            id: params.id,
            source: params.source,
            at: start,
            data,
          });
          if ('error' in outcome) return outcome;
          start += RECORDING_PIECE_BYTES / 2;
        }
        return outcome;
      }
      if (
        name === 'jobs.gifBytes' &&
        isRecord(params) &&
        params.start === undefined
      ) {
        return wholeGif(table, ctx, params.id);
      }
      if (name === 'jobs.makePreview' && isRecord(params)) {
        const key = previewKey(ctx, params.id);
        stopPreview(key);
        const run: PreviewRun = { stopped: false };
        previews.set(key, run);
        try {
          return await wholePreview(table, ctx, params, run);
        } finally {
          if (previews.get(key) === run) previews.delete(key);
        }
      }
      if (name === 'jobs.cancelPreview' && isRecord(params)) {
        stopPreview(previewKey(ctx, params.id));
      }
      return table.call(name, ctx, params);
    },
  };
}
