// What a preview falls back on when the core says it is too large.
// Video to GIF's is made smaller, then of its first seconds only. The GIF
// itself is still saved as chosen, so each says what is different about
// what is shown. Apart from the page so the unit tests load it without one.
import type { SettingValue } from 'offlane-core/shared/tools';
import { PREVIEW_UNREADABLE } from '../../shared/previewBytes';

/** A smaller preview, made only when those before it are too large. */
export type SmallerTry = {
  values: Record<string, SettingValue>;
  /** What is said of it: how it differs from what will be saved. */
  said: string;
};

/** What the core says of a preview larger than it hands over. */
export const TOO_LARGE = 'This preview is too large to show.';

/** What an older core says of one too large for the answer it puts it in. */
export const TOO_LARGE_TO_SEND = 'The answer was too large to send.';

/** What the core says of one it stopped itself, as the page drops the answer
 *  to any it cancelled. */
export const STOPPED = 'Cancelled';

/** Whether the core said a preview is too large, in either way. */
const isTooLarge = (message: string) =>
  message === TOO_LARGE || message === TOO_LARGE_TO_SEND;

/** Said when there is no preview to show, though the run itself can go
 *  ahead: `what` is what it saves. */
export const noPreview = (what: 'GIF' | 'video' | 'result') =>
  `The preview couldn’t be made. The ${what} can still be saved.`;

/** The smallest the tool offers. */
const WIDTH = '320 px';
const RATE = '10 fps';
/** How much of the part is shown when all of it is too much, in seconds. */
const FIRST = [2, 1];

/** The smaller previews to try in turn for a GIF made with `values`. */
export function gifPreviewTries(
  values: Record<string, SettingValue>,
): SmallerTry[] {
  const { start, end } = values;
  const small = { ...values, width: WIDTH, frameRate: RATE };
  const tries: SmallerTry[] = [];
  // Asked for as small as this already, it would only be too large again.
  if (values.width !== WIDTH || values.frameRate !== RATE) {
    tries.push({
      values: small,
      said: 'Shown at most 320 px wide, at 10 frames a second. The GIF is saved at the size and frame rate you chose.',
    });
  }
  if (typeof start !== 'number' || typeof end !== 'number') return tries;
  for (const seconds of FIRST) {
    if (end - start <= seconds) continue;
    tries.push({
      values: { ...small, end: start + seconds },
      said: `Only the first ${seconds === 1 ? 'second is' : `${seconds} seconds are`} shown, at most 320 px wide and at 10 frames a second. The GIF is saved whole, as you chose.`,
    });
  }
  return tries;
}

/** Why there is no preview, in words for the person. One that only
 *  couldn't be handed over says nothing against the run; any other reason
 *  is the tool's own, and stays as it is. */
export const previewError = (
  error: string,
  what: Parameters<typeof noPreview>[0],
) =>
  isTooLarge(error) || error === PREVIEW_UNREADABLE || error === STOPPED
    ? noPreview(what)
    : error;

/**
 * Makes a preview as chosen, or else the first of `tries` that isn't too
 * large. Any other failure is the answer, as a smaller one would fail the
 * same way.
 */
export async function firstThatFits<T>(
  chosen: Record<string, SettingValue>,
  tries: readonly SmallerTry[],
  make: (values: Record<string, SettingValue>) => Promise<T>,
): Promise<{ made: T; said: string }> {
  let last: unknown;
  for (const { values, said } of [{ values: chosen, said: '' }, ...tries]) {
    try {
      return { made: await make(values), said };
    } catch (error) {
      if (!(error instanceof Error) || !isTooLarge(error.message)) throw error;
      last = error;
    }
  }
  throw last;
}
