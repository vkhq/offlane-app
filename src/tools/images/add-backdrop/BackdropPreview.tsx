import { useEffect, useRef, useState } from 'react';

import { BackdropFrame, useEditorPicture } from '../../ui';
import type { ToolPreviewProps } from '../../ui';
import { backdropOfValues } from 'offlane-core/tools/options';
import { TOO_LARGE } from 'offlane-core/shared/images/backdrop';
import { backdropView } from '../../../shared/markup/backdropView';

/** The tallest the preview is shown, in CSS pixels. */
const tallest = 448;

/** What is behind a picture where it is see-through, as Remove
 *  Background's preview shows it; only the backdrop shows there once it is
 *  saved, so this is drawn only round a picture still loading. */
const waiting = 'bg-field';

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
 * Add Backdrop's preview step: the first picture on the backdrop chosen,
 * laid out by the core's own rules and drawn as the core draws it (see
 * backdropView), so the preview is what is saved. Drawn in the page, so it
 * changes as soon as an option does. A picture the page doesn't hold
 * whole (one from a step before) is shown by its thumbnail, which has the
 * same shape.
 */
export function BackdropPreview({ media, files, values }: ToolPreviewProps) {
  const { picture, failed } = useEditorPicture(media, true);
  const { box, width: room } = useWidth();
  const backdrop = backdropOfValues({
    backdrop: String(values.backdrop ?? ''),
    colour: String(values.colour ?? ''),
    shape: String(values.shape ?? ''),
    space: String(values.space ?? ''),
    corners: String(values.corners ?? ''),
    shadow: String(values.shadow ?? ''),
  });
  const whole = picture
    ? backdropView(picture.width, picture.height, backdrop, 1)
    : null;
  const scale = whole
    ? Math.min(
        room / whole.width,
        tallest / whole.height,
        picture?.whole ? 1 : Infinity,
      )
    : 0;
  const view =
    picture && scale > 0
      ? backdropView(picture.width, picture.height, backdrop, scale)
      : null;
  const others = files.length - 1;

  return (
    <div ref={box} className="flex w-full flex-col items-center gap-2">
      {view && picture ? (
        <BackdropFrame view={view}>
          <img
            src={picture.url}
            alt="The first picture on its backdrop"
            draggable={false}
            className="size-full object-fill select-none"
          />
        </BackdropFrame>
      ) : (
        <div
          role="status"
          className={`grid aspect-video w-full place-items-center rounded-2xl text-[12px] text-ink-soft ${waiting}`}
        >
          {picture && !whole
            ? TOO_LARGE
            : failed
              ? 'The preview can’t be shown for this picture.'
              : 'Getting the picture ready…'}
        </div>
      )}
      {others > 0 && (
        <p className="px-1 text-center text-[12px] text-ink-soft">
          The first picture. The other{' '}
          {others === 1 ? 'one gets' : `${others} get`} the same backdrop.
        </p>
      )}
    </div>
  );
}
