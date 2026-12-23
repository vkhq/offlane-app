// Bytes a page sends or is sent, carried in pieces when the core is in its
// own process. In one process a page's recording piece, or a whole GIF,
// goes to and from the core's objects as it is. Over the socket a message
// carries at most 1 MB of JSON, and bytes come back only as one binary
// frame of at most 16 MB, so a recording's pieces go as base64 text of at
// most 512 KB each, and a GIF comes back piece by piece from where the last
// one ended. The page sees no difference: it still sends a piece and gets
// the whole GIF. A tool's preview comes in its answer, as JSON, and is made
// bytes again here, so the page is given bytes however the core sent them.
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

/** What the core said of one piece of a GIF, checked against what came. */
type GifPiece = { size: number; start: number; length: number };

/**
 * One piece's answer, checked: the whole file's size, within the largest
 * GIF the app plays; where the piece starts, which must be where it was
 * asked from; and how long it is, which must be the bytes that came and
 * must not run past the end. Null if any of that is wrong.
 */
export function checkGifPiece(
  result: unknown,
  asked: number,
  bytes: Uint8Array | undefined,
): GifPiece | null {
  if (!isRecord(result) || result.binary !== true || !bytes) return null;
  const { size, start, length } = result;
  if (
    !Number.isSafeInteger(size) ||
    (size as number) < 0 ||
    (size as number) > MAX_GIF_BYTES ||
    start !== asked ||
    !Number.isSafeInteger(length) ||
    length !== bytes.byteLength ||
    asked + (length as number) > (size as number)
  ) {
    return null;
  }
  return { size: size as number, start: asked, length: length as number };
}

/** A call's context for one piece: the caller's own, with its bytes kept. */
function pieceContext(ctx: CallContext, keep: (bytes: Uint8Array) => void) {
  return { ...ctx, binary: keep };
}

/**
 * The whole GIF, asked for piece by piece, each from where the last ended,
 * then handed to the caller's `binary` in one, as the core in this process
 * hands it. A piece that doesn't fit what came before (the file changed
 * while it was read) fails the call rather than give a mix of two files.
 */
async function wholeGif(
  table: MethodTable,
  ctx: CallContext,
  id: unknown,
): Promise<CallOutcome> {
  let whole: Uint8Array | null = null;
  let start = 0;
  for (;;) {
    let bytes: Uint8Array | undefined;
    const outcome = await table.call(
      'jobs.gifBytes',
      pieceContext(ctx, (sent) => {
        bytes = sent;
      }),
      { id, start },
    );
    if ('error' in outcome) return outcome;
    const piece = checkGifPiece(outcome.result, start, bytes);
    if (!piece || (whole && whole.byteLength !== piece.size)) {
      return { error: changed };
    }
    whole ??= new Uint8Array(piece.size);
    if (bytes) whole.set(bytes, start);
    start += piece.length;
    if (start >= piece.size) break;
    // A piece with nothing in it, short of the end, would never finish.
    if (piece.length === 0) return { error: changed };
  }
  ctx.binary?.(whole);
  return { result: { binary: true, size: whole.byteLength } };
}

/**
 * A tool's preview, its bytes as bytes: from its answer, where they came as
 * JSON, or from beside it. One without any fails the call, rather than
 * leave the page to draw what isn't a picture.
 */
async function wholePreview(
  table: MethodTable,
  ctx: CallContext,
  params: unknown,
): Promise<CallOutcome> {
  let bytes: Uint8Array | undefined;
  const outcome = await table.call(
    'jobs.makePreview',
    pieceContext(ctx, (sent) => {
      bytes = sent;
    }),
    params,
  );
  if ('error' in outcome) return outcome;
  const preview = previewFrom(outcome.result, bytes);
  return preview
    ? { result: preview }
    : { error: { code: errorCodes.failed, message: PREVIEW_UNREADABLE } };
}

/**
 * The methods a page calls, with those that carry bytes carried in pieces
 * the core's socket can take. A recording's piece goes as base64 text, cut
 * to the most the core takes in one call, each written before the next is
 * sent, so the pieces stay in order; the first that fails ends it, as one
 * failed write would. A GIF asked for whole comes back in pieces and is
 * handed on whole. A meeting's piece is cut as a recording's is, each part
 * placed where the last ended. A preview's bytes are made bytes again.
 * Everything else is called as it is.
 */
export function inPieces(table: MethodTable): MethodTable {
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
      if (name === 'jobs.makePreview') {
        return wholePreview(table, ctx, params);
      }
      return table.call(name, ctx, params);
    },
  };
}
