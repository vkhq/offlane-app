// SPDX-License-Identifier: GPL-3.0-or-later
// A signature from a picture: a photo or scan of it signed on paper. The
// paper is taken out by brightness, with a slider for where paper ends and
// ink starts, and what is left is shown on a checkerboard, so it is plain
// what will be placed on a page. The picture is read here, from the file
// the person chose; nothing but the finished signature goes to main.

import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';

import { rangeFill } from '../../toolkit/rangeFill';
import { smallButton } from '../../toolkit/styles';
import { fittedPng, trimmed } from './Draw';
import {
  INK,
  type InkColour,
  PAPER_LEAST,
  PAPER_MOST,
  fitWithin,
  paperLevel,
  pictureSize,
  readableSize,
  removePaper,
} from './ink';

/** A picture as read, at most PICTURE_SIDE across, and where its paper
 *  ends. */
export interface Picture {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  level: number;
}

/** The widest a picture is worked on: plenty for a signature, and small
 *  enough that moving the slider redraws it at once. */
const PICTURE_SIDE = 1600;

/** The largest file read: a photo from any phone, not a poster. */
const MOST_BYTES = 40 * 1024 * 1024;

/** The kinds of picture Offlane's page can read itself. */
const READABLE = 'image/png,image/jpeg,image/webp,image/gif,image/bmp';

const NOT_READ =
  'That picture couldn’t be opened. Choose a PNG or JPEG photo of your signature.';

/** A file read into a picture, or a sentence saying why it can't be. */
export async function readPicture(
  file: File,
): Promise<{ ok: true; picture: Picture } | { ok: false; message: string }> {
  if (!READABLE.split(',').includes(file.type)) {
    return { ok: false, message: NOT_READ };
  }
  if (file.size > MOST_BYTES) {
    return {
      ok: false,
      message: 'That picture is too large. Choose one under 40 MB.',
    };
  }
  // The header is read first: a small file can claim a vast picture, and
  // decoding one could take all the page's memory.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const claimed = pictureSize(bytes);
  if (!claimed) return { ok: false, message: NOT_READ };
  if (!readableSize(claimed)) {
    return {
      ok: false,
      message: 'That picture has too many pixels. Choose a smaller photo.',
    };
  }
  const { width } = fitWithin(claimed.width, claimed.height, PICTURE_SIDE);
  let bitmap: ImageBitmap;
  try {
    // Decoded straight to the size worked on, which for a JPEG can skip
    // most of the work, and turned as the file says. Only the width is
    // given, so the height follows from the picture as turned.
    bitmap = await createImageBitmap(new Blob([bytes], { type: file.type }), {
      ...(width < claimed.width ? { resizeWidth: width } : {}),
      resizeQuality: 'high',
      imageOrientation: 'from-image',
    });
  } catch {
    return { ok: false, message: NOT_READ };
  }
  try {
    // A photo the file says to turn arrives turned, its sides swapped.
    const [w, h] = [bitmap.width, bitmap.height];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return { ok: false, message: NOT_READ };
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, w, h);
    return {
      ok: true,
      picture: { rgba: data, width: w, height: h, level: paperLevel(data) },
    };
  } finally {
    bitmap.close();
  }
}

/** The picture with its paper taken out, as a canvas. */
function inkCanvas(picture: Picture, colour: InkColour): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const ink = removePaper(picture.rgba, picture.level, INK[colour].rgb);
  canvas
    .getContext('2d')
    ?.putImageData(new ImageData(ink, picture.width, picture.height), 0, 0);
  return canvas;
}

/** The picture's ink as a PNG, cut to the ink; null when the paper level
 *  leaves none. */
export async function picturePng(
  picture: Picture,
  colour: InkColour,
): Promise<Uint8Array | null> {
  const cut = trimmed(inkCanvas(picture, colour));
  return cut ? fittedPng(cut) : null;
}

export function FromPicture({
  picture,
  colour,
  onPicture,
  label,
}: {
  picture: Picture | null;
  colour: InkColour;
  onPicture: (picture: Picture | null) => void;
  /** "signature" or "initials", for the words. */
  label: string;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState('');
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  /** Counts reads, so only the last file chosen is shown when several are
   *  chosen quickly. */
  const reads = useRef(0);

  const take = (file: File | undefined) => {
    if (!file) return;
    const read = ++reads.current;
    setReading(true);
    setProblem('');
    readPicture(file)
      .then((answer) => {
        if (read !== reads.current) return;
        if (answer.ok) onPicture(answer.picture);
        else setProblem(answer.message);
      })
      .catch(() => {
        if (read === reads.current) setProblem(NOT_READ);
      })
      .finally(() => {
        if (read === reads.current) setReading(false);
      });
  };

  // Nothing read after the sheet closes is kept.
  useEffect(
    () => () => {
      reads.current++;
    },
    [],
  );

  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !picture) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(inkCanvas(picture, colour), 0, 0);
  }, [picture, colour]);

  const input = (
    <input
      ref={chooser}
      type="file"
      accept={READABLE}
      className="hidden"
      onChange={(event) => {
        take(event.target.files?.[0]);
        // The same file chosen again is read again.
        event.target.value = '';
      }}
    />
  );

  const drops = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      take(event.dataTransfer.files[0]);
    },
  };

  if (!picture) {
    return (
      <div className="flex flex-col gap-2">
        <div
          {...drops}
          className={`flex h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 text-center ${
            over ? 'border-brand bg-brand-soft' : 'border-line bg-canvas'
          }`}
        >
          <p className="text-[13px] font-medium">
            Drop a Picture of Your{' '}
            {label === 'initials' ? 'Initials' : 'Signature'}
          </p>
          <p className="text-[12px] text-ink-soft">
            Sign on plain white paper, then take a photo in good light.
          </p>
          <button
            type="button"
            disabled={reading}
            onClick={() => chooser.current?.click()}
            className="mt-1 h-7 rounded-lg bg-group px-3 text-[12px] font-medium disabled:text-ink-faint"
          >
            {reading ? 'Opening…' : 'Choose Picture…'}
          </button>
          {input}
        </div>
        <p role="alert" className="min-h-6.5 text-[12px] text-danger">
          {problem}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Its one row is the box's own height, so a tall picture is made
          smaller to fit it, not cut off. */}
      <div
        {...drops}
        className={`grid h-44 grid-rows-1 place-items-center overflow-hidden rounded-xl bg-[conic-gradient(var(--color-field)_25%,var(--color-paper)_0_50%,var(--color-field)_0_75%,var(--color-paper)_0)] bg-size-[16px_16px] p-3 ring-1 ${
          over ? 'ring-brand' : 'ring-line'
        }`}
      >
        <canvas
          ref={preview}
          role="img"
          aria-label={`Your ${label}, with the paper taken out.`}
          className="max-h-full max-w-full"
        />
      </div>
      <div className="flex h-6.5 items-center gap-2">
        <label
          htmlFor="signature-paper"
          className="shrink-0 text-[12px] text-ink-soft"
        >
          Keep Faint Lines
        </label>
        <input
          id="signature-paper"
          type="range"
          min={PAPER_LEAST}
          max={PAPER_MOST}
          value={picture.level}
          aria-valuetext={`${Math.round(((picture.level - PAPER_LEAST) / (PAPER_MOST - PAPER_LEAST)) * 100)}%: further keeps paler lines, and paper too`}
          onChange={(event) =>
            onPicture({ ...picture, level: Number(event.target.value) })
          }
          style={rangeFill(picture.level, PAPER_LEAST, PAPER_MOST)}
          className="min-w-0 flex-1 range-brand"
        />
        <button
          type="button"
          className={smallButton}
          disabled={reading}
          onClick={() => chooser.current?.click()}
        >
          {reading ? 'Opening…' : 'Choose Another…'}
        </button>
        {input}
      </div>
      {problem && (
        <p role="alert" className="text-[12px] text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
