// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo } from 'react';

import { fewerPeaks } from '../../shared/recordings';

/** How tall the drawing is, in its own units; it is stretched to its box. */
const TALL = 100;

/** The least a bar is tall, so a quiet part still shows as a line. */
const LEAST = 6;

/**
 * A recording's loudness as a row of bars: those played in the brand
 * colour, the selection tinted behind them, and a line at the playhead.
 * Flat bars stand in while it is read, and stay for a file it can't be
 * read from. A picture only: what it says is said by whoever draws it.
 */
export function Wave({
  peaks,
  bars,
  played = 0,
  selection = null,
  playhead = false,
  className,
}: {
  /** Undefined while it is read; null for none. */
  peaks: readonly number[] | null | undefined;
  bars: number;
  /** How far through the playhead is, from 0 to 1. */
  played?: number;
  /** The stretch marked, as shares of the length. */
  selection?: { from: number; to: number } | null;
  /** Whether the playhead's line is drawn. */
  playhead?: boolean;
  className?: string;
}) {
  const heights = useMemo(() => {
    const shown = peaks ? fewerPeaks(peaks, bars) : [];
    const loudest = Math.max(0.01, ...shown);
    return Array.from({ length: bars }, (_, bar) =>
      peaks
        ? LEAST +
          (TALL - LEAST) * Math.min(1, Math.max(0, shown[bar] ?? 0) / loudest)
        : LEAST,
    );
  }, [peaks, bars]);

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${bars} ${TALL}`}
      preserveAspectRatio="none"
      className={`${className ?? ''} ${
        peaks === undefined ? 'motion-safe:animate-pulse' : ''
      }`}
    >
      {selection && (
        <rect
          x={selection.from * bars}
          width={Math.max(0, selection.to - selection.from) * bars}
          y={0}
          height={TALL}
          className="fill-brand/15"
        />
      )}
      {heights.map((height, bar) => (
        <rect
          key={bar}
          x={bar + 0.2}
          width={0.6}
          y={(TALL - height) / 2}
          height={height}
          className={
            (bar + 0.5) / bars <= played ? 'fill-brand' : 'fill-ink/25'
          }
        />
      ))}
      {playhead && (
        <line
          x1={played * bars}
          x2={played * bars}
          y1={0}
          y2={TALL}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          className="stroke-ink"
        />
      )}
    </svg>
  );
}
