import { useEffect, useMemo, useState } from 'react';

import type { Measure } from 'offlane-core/shared/images/markup';

/** The app's own face, which is the face the core draws text in: Noto
 *  Sans, at its regular weight. */
const FACE = '"Noto Sans Variable"';

/** Noto Sans's height above and below its line, as shares of its size, as
 *  the core lays text out without its letters (see markupSvg). */
const ASCENT = 1.069;
const DESCENT = 0.293;

/** Letters are measured this large, so their widths are exact enough. */
const MEASURED_AT = 1000;

/**
 * Text measured as the core measures it: each letter's own width in Noto
 * Sans, with no kerning, so lines break and boxes fit where they will in
 * the saved picture. The face is loaded for the letters in `letters` first
 * (it comes in parts, by alphabet), and the measure is made again once it
 * has, so what was measured with a stand-in face is put right.
 */
export function useMeasure(letters: string): Measure {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let live = true;
    document.fonts
      .load(`${MEASURED_AT}px ${FACE}`, letters || 'A')
      .then(() => live && setLoaded((n) => n + 1))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [letters]);
  return useMemo(() => {
    const context = document.createElement('canvas').getContext('2d');
    const widths = new Map<string, number>();
    if (context) {
      context.font = `${MEASURED_AT}px ${FACE}`;
      context.fontKerning = 'none';
    }
    return {
      ascent: ASCENT,
      descent: DESCENT,
      advance: (letter: string) => {
        let width = widths.get(letter);
        if (width === undefined) {
          width = context
            ? context.measureText(letter).width / MEASURED_AT
            : 0.6;
          widths.set(letter, width);
        }
        return width;
      },
    };
    // Made again each time more of the face has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
}
