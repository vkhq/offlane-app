// SPDX-License-Identifier: GPL-3.0-or-later
// Typing a signature: a name, written in one of three hand faces that ship
// with the app, so nothing is fetched and it looks the same on every Mac.
// Caveat and Dancing Script are under the SIL Open Font License, Homemade
// Apple under the Apache License; see THIRD-PARTY-NOTICES.md.

import '@fontsource/caveat/400.css';
import '@fontsource/dancing-script/400.css';
import '@fontsource/homemade-apple/400.css';

import { INK, type InkColour, MAX_TYPED, cleanTyped, fitWithin } from './ink';
import { canvasPng, trimmed } from './Draw';
import { MAX_SIGNATURE_SIDE } from '../../../shared/pdf/signatures';

export type HandFace = 'caveat' | 'dancing' | 'apple';

/** Each face: its name, the family the canvas asks for, the classes that
 *  show it on the page (smaller for a long name, so it fits), and how big
 *  it is kept, as faces differ in how large their letters look at one
 *  size. */
export const HAND_FACES: readonly {
  id: HandFace;
  name: string;
  family: string;
  className: string;
  big: string;
  small: string;
  /** The size it is kept at, in CSS pixels. */
  px: number;
}[] = [
  {
    id: 'caveat',
    name: 'Caveat',
    family: 'Caveat',
    className: "font-['Caveat']",
    big: 'text-[40px]',
    small: 'text-[26px]',
    px: 40,
  },
  {
    id: 'dancing',
    name: 'Dancing Script',
    family: 'Dancing Script',
    className: "font-['Dancing_Script']",
    big: 'text-[34px]',
    small: 'text-[22px]',
    px: 34,
  },
  {
    id: 'apple',
    name: 'Homemade Apple',
    family: 'Homemade Apple',
    className: "font-['Homemade_Apple']",
    big: 'text-[22px]',
    small: 'text-[15px]',
    px: 22,
  },
];

/** Past this many characters, a name is shown in the smaller size. */
const LONG = 18;

/** Shown in place of a name while none is typed. */
const sample = (label: string) =>
  label === 'initials' ? 'Your Initials' : 'Your Name';

/** How many canvas pixels a kept signature has for each CSS pixel. */
const KEPT_SCALE = 3;

const inkText: Record<InkColour, string> = {
  black: 'text-neutral-900',
  blue: 'text-blue-800',
};

/** A typed signature as a PNG in its face and ink, cut to the ink; null
 *  when nothing is typed or the face can't draw it. */
export async function typedPng(
  text: string,
  face: HandFace,
  colour: InkColour,
): Promise<Uint8Array | null> {
  const words = cleanTyped(text).trim();
  if (!words) return null;
  const { family, px } =
    HAND_FACES.find((one) => one.id === face) ?? HAND_FACES[0];
  const size = px * KEPT_SCALE;
  // Letters the hand face lacks are drawn in the app's own face rather
  // than as empty boxes.
  const font = `${size}px "${family}", "Noto Sans Variable", sans-serif`;
  // The face is loaded on first use; without this, the first picture
  // would be drawn in the stand-in face.
  await document.fonts.load(font, words);

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) return null;
  measure.font = font;
  const metrics = measure.measureText(words);
  // Hand faces reach well past their box: room on every side, cut after.
  const room = size;
  const wanted = fitWithin(
    Math.ceil(metrics.width + room * 2),
    Math.ceil(size * 2.2),
    MAX_SIGNATURE_SIDE,
  );
  const scale = wanted.width / Math.ceil(metrics.width + room * 2);
  const canvas = document.createElement('canvas');
  canvas.width = wanted.width;
  canvas.height = wanted.height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.scale(scale, scale);
  context.font = font;
  context.textBaseline = 'alphabetic';
  context.fillStyle = INK[colour].css;
  context.fillText(words, room, size * 1.45);
  const cut = trimmed(canvas);
  return cut ? canvasPng(cut) : null;
}

export function TypeIt({
  text,
  face,
  colour,
  onText,
  onFace,
  label,
}: {
  text: string;
  face: HandFace;
  colour: InkColour;
  onText: (text: string) => void;
  onFace: (face: HandFace) => void;
  /** "signature" or "initials", for the field's name. */
  label: string;
}) {
  const shown = cleanTyped(text).trim();
  const long = [...shown].length > LONG;
  const pick = (index: number) =>
    onFace(HAND_FACES[(index + HAND_FACES.length) % HAND_FACES.length].id);

  return (
    <div className="flex flex-col gap-2">
      <input
        type="text"
        autoFocus
        aria-label={`Type your ${label}`}
        placeholder={sample(label)}
        maxLength={MAX_TYPED * 2}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(event) => onText(cleanTyped(event.target.value))}
        className="h-8 rounded-lg bg-field px-2.5 text-[13px] outline-none placeholder:text-ink-faint focus-visible:ring-3 focus-visible:ring-brand/25"
      />
      <div
        role="radiogroup"
        aria-label="Hand"
        className="flex flex-col gap-1"
        onKeyDown={(event) => {
          const at = HAND_FACES.findIndex((one) => one.id === face);
          if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
            event.preventDefault();
            pick(at + 1);
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
            event.preventDefault();
            pick(at - 1);
          }
        }}
      >
        {HAND_FACES.map((one) => {
          const chosen = one.id === face;
          return (
            <button
              key={one.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={one.name}
              tabIndex={chosen ? 0 : -1}
              onClick={() => onFace(one.id)}
              ref={(element) => {
                // Arrow keys move the choice; focus follows it.
                if (
                  chosen &&
                  element?.parentElement?.contains(document.activeElement)
                )
                  element.focus();
              }}
              className={`flex h-12 min-w-0 cursor-pointer items-center rounded-lg bg-white px-3 leading-none outline-none ${
                chosen
                  ? 'ring-2 ring-brand'
                  : 'ring-1 ring-line hover:ring-field-strong'
              } focus-visible:ring-3 focus-visible:ring-brand/40`}
            >
              {/* Hand faces reach far above and below their line: the
                  padding gives the clipping box room for them, and the
                  margins take it back out of the row. */}
              <span
                className={`-mx-2 -my-4 block min-w-0 truncate px-2 py-4 ${one.className} ${long ? one.small : one.big} ${shown ? inkText[colour] : 'text-ink-faint'}`}
              >
                {shown || sample(label)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
