import { useEffect, useRef, useState } from 'react';

import { BeforeAfter, noPreview, previewError, useToolPreview } from '../../ui';
import type { ToolPreviewProps } from '../../ui';
import { fitPicture } from 'offlane-core/shared/images/cutout';
import { HALF } from '../../../shared/pdf/beforeAfter';

/** The tallest the preview is shown, in CSS pixels. */
const tallest = 448;

/** What is behind the cut-out where it is see-through: a checkerboard. */
const checkerboard =
  'bg-[conic-gradient(var(--color-field)_25%,var(--color-paper)_0_50%,var(--color-field)_0_75%,var(--color-paper)_0)] bg-size-[16px_16px]';

/** The preview's two pictures, as the page draws them. */
type Pair = { before: string; after: string; width: number; height: number };

/**
 * The preview's picture split in two: the handler writes the picture as
 * it is and as it will be side by side, the same size, in one PNG (so the
 * two always match), and each half is drawn here as a data: address, which
 * the page's policy allows for pictures.
 */
async function split(bytes: Uint8Array): Promise<Pair> {
  const bitmap = await createImageBitmap(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
  );
  try {
    const width = Math.floor(bitmap.width / 2);
    const height = bitmap.height;
    if (width < 1 || height < 1) throw new Error('The preview is empty.');
    const half = (left: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The preview can’t be drawn.');
      context.drawImage(bitmap, left, 0, width, height, 0, 0, width, height);
      return canvas.toDataURL('image/png');
    };
    return { before: half(0), after: half(width), width, height };
  } finally {
    bitmap.close();
  }
}

/** How wide the element is, kept up to date as the window changes. */
function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { box, width };
}

/**
 * Remove Background's preview step: the first picture, at up to 1,024 px,
 * as it is and with its subject cut out by the engine chosen, one over the
 * other with a handle between, the cut-out on a checkerboard where it is
 * see-through. Made again once the options rest after a change (not for
 * the format, which doesn't change how it looks); the last stays, dimmed,
 * until the next is ready.
 */
export function CutoutPreview({
  toolId,
  media,
  files,
  values,
}: ToolPreviewProps) {
  const { preview, busy, error } = useToolPreview(toolId, media, {
    ...values,
    format: 'PNG',
  });
  const [pair, setPair] = useState<Pair | null>(null);
  const [failed, setFailed] = useState('');
  const [at, setAt] = useState(HALF);
  const { box, width: room } = useWidth();

  useEffect(() => {
    if (!preview) return;
    let live = true;
    split(preview.bytes).then(
      (next) => {
        if (!live) return;
        setPair(next);
        setFailed('');
      },
      () => {
        if (live) setFailed(noPreview('result'));
      },
    );
    return () => {
      live = false;
    };
  }, [preview]);

  // Until the first is made, a space of a photo's usual shape, as large as
  // there is room for: a picture is never shown larger than it is.
  const size = pair
    ? fitPicture(pair.width, pair.height, room, tallest)
    : fitPicture(4 * tallest, 3 * tallest, room, tallest);
  const problem = busy ? '' : previewError(error, 'result') || failed;
  const others = files.length - 1;

  return (
    <div ref={box} className="flex w-full flex-col gap-2">
      {/* Said in a space of its own, or under the last pair: a small
          picture has no room for it. */}
      {!pair && problem && (
        <p
          role="status"
          className="grid aspect-4/3 max-h-112 w-full place-items-center rounded-2xl bg-field px-6 text-center text-[13px] text-ink-soft"
        >
          {problem}
        </p>
      )}
      {room > 0 && (pair || !problem) && (
        <BeforeAfter
          before={pair?.before ?? null}
          after={pair?.after ?? null}
          size={size}
          at={at}
          onAt={setAt}
          drawing={busy}
          label="The first picture, before and after"
          behindAfter={checkerboard}
          drawingWords="Cutting out…"
        />
      )}
      {pair && problem && (
        <p role="status" className="px-1 text-center text-[12px] text-ink-soft">
          {problem}
        </p>
      )}
      {others > 0 && (
        <p className="px-1 text-center text-[12px] text-ink-soft">
          The first picture. The other{' '}
          {others === 1 ? 'one is' : `${others} are`} made the same way.
        </p>
      )}
    </div>
  );
}
