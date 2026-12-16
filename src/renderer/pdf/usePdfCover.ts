// SPDX-License-Identifier: GPL-3.0-or-later
// A finished run's PDF, shown on its result card by its first page (see
// cover.ts).

import { useEffect, useRef, useState } from 'react';

import { widthFor } from 'offlane-core/shared/pdf/pageUrl';
import { coverOf } from './cover';

/** How wide a page is drawn on a result card, at most, in CSS pixels: a
 *  page stood upright in the card's picture. */
const COVER_SHOWN = 80;

/**
 * The picture of the first page of the PDF the run `jobId` made, once it
 * has come; null until then, and for one that can't be shown. Nothing is
 * asked while `wanted` is false.
 */
export function usePdfCover(jobId: string, wanted: boolean): string | null {
  const [cover, setCover] = useState<string | null>(null);
  // Main never lets a page's picture be cached, so the browser keeps it
  // only while something holds it: this image does, for as long as the
  // card shows it.
  const held = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const load = (url: string) => {
      const image = new Image();
      image.src = url;
      // A cover asked for before, for another run, holds nothing now.
      if (live) held.current = image;
      return image.decode();
    };
    coverOf(
      {
        outputFile: (id, index) => window.tools.outputFile(id, index),
        open: (token) => window.pdf.open(token),
        close: (id) => window.pdf.close(id),
        load,
      },
      jobId,
      widthFor(COVER_SHOWN, window.devicePixelRatio),
    )
      .then((url) => {
        if (live) setCover(url);
      })
      .catch(() => {
        // A result moved or deleted since, or a picture that didn't come:
        // the card keeps its icon.
      });
    return () => {
      live = false;
      held.current = null;
      setCover(null);
    };
  }, [jobId, wanted]);
  return cover;
}
