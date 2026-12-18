// SPDX-License-Identifier: GPL-3.0-or-later
// How far a range slider drawn with the range-brand utility is filled.
import type { CSSProperties } from 'react';

/**
 * The share of its track a range slider's value fills, from 0 to 1, as the
 * custom property the range-brand utility draws its red up to. A value
 * outside the range, or a range with no width, fills as far as it can
 * reach, or nothing.
 */
export function rangeFill(
  value: number,
  min: number,
  max: number,
): CSSProperties {
  const share =
    Number.isFinite(value) && Number.isFinite(min) && max > min
      ? Math.min(1, Math.max(0, (value - min) / (max - min)))
      : 0;
  return { '--fill': String(share) } as CSSProperties;
}
