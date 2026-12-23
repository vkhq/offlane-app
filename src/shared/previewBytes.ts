// A tool's preview as the core's answer carries it. The core sends its bytes
// apart from the answer, but an older one puts them in it, and an answer is
// JSON, which writes bytes as a plain object: {"0":71,"1":73,…}. Nothing
// that draws a picture takes that, so they are made bytes again as the
// answer comes in, once, and what isn't bytes is refused there. No Electron,
// Node or React import.
import type { ToolPreview } from 'offlane-core/shared/tools';

/** Said of an answer that held no bytes. The page says it in words of its
 *  own (see previewTries.ts). */
export const PREVIEW_UNREADABLE = 'The preview couldn’t be read.';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `value` as bytes: bytes as they are, or an object JSON made of them, one
 * whole number from 0 to 255 for each place from 0 on. Anything else, such
 * as one with a place missing, is null.
 */
export function bytesFromJson(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (!isRecord(value)) return null;
  const { length } = Object.keys(value);
  if (length === 0) return null;
  const bytes = new Uint8Array(length);
  for (let at = 0; at < length; at += 1) {
    const byte = value[at];
    if (!Number.isInteger(byte)) return null;
    if ((byte as number) < 0 || (byte as number) > 255) return null;
    bytes[at] = byte as number;
  }
  return bytes;
}

/**
 * The preview in the core's `answer`, its bytes as bytes, or null if it has
 * none. `sent` is the bytes fetched after it, where the core sends them as
 * binary, as it does a finished GIF's.
 */
export function previewFrom(
  answer: unknown,
  sent?: Uint8Array,
): ToolPreview | null {
  if (!isRecord(answer)) return null;
  const bytes = sent ?? bytesFromJson(answer.bytes);
  if (!bytes?.byteLength) return null;
  const { size, note } = answer;
  return {
    bytes,
    size: typeof size === 'number' ? size : bytes.byteLength,
    ...(typeof note === 'string' && { note }),
  };
}
