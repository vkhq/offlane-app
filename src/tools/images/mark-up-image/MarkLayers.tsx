import { useEffect, useMemo, useState } from 'react';

import {
  type Box,
  blurCell,
  blurSoftness,
  layersOf,
  type Mark,
  type Measure,
  markupSvg,
  type RegionMark,
} from 'offlane-core/shared/images/markup';

/**
 * Classes for a layer of drawn marks. The SVG is the picture's size and is
 * stretched to the layer's. Its text is set in the app's own Noto Sans
 * (the face the core draws in), without kerning or joined letters, as the
 * core draws each letter on its own.
 */
const drawnLayer =
  'pointer-events-none absolute inset-0 [&>svg]:size-full [&_text]:font-sans [&_text]:[font-variant-ligatures:none]';

/**
 * A blurred part as the core makes it: the picture under it averaged into
 * squares (see blurCell), then softened (see blurSoftness). The squares are
 * worked out here from the picture; the softening is CSS's blur, whose
 * size is the core's. Over squares that aren't softened, so its edges
 * never show what is under it.
 */
function BlurPatch({
  box,
  image,
  zoom,
}: {
  box: Box;
  image: HTMLImageElement | null;
  zoom: number;
}) {
  const [squares, setSquares] = useState('');
  const [x, y, w, h] = box;
  useEffect(() => {
    setSquares('');
    if (!image) return;
    const cell = blurCell(box);
    const across = Math.ceil(w / cell);
    const down = Math.ceil(h / cell);
    const canvas = document.createElement('canvas');
    canvas.width = across;
    canvas.height = down;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      x,
      y,
      across * cell,
      down * cell,
      0,
      0,
      across,
      down,
    );
    setSquares(canvas.toDataURL('image/png'));
    // The box's place and size are its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, x, y, w, h]);
  const place = {
    left: x * zoom,
    top: y * zoom,
    width: w * zoom,
    height: h * zoom,
  };
  return (
    <div className="absolute overflow-hidden bg-ink/30" style={place}>
      {squares && (
        <>
          <img
            src={squares}
            alt=""
            className="absolute inset-0 size-full [image-rendering:pixelated]"
          />
          <img
            src={squares}
            alt=""
            className="absolute inset-0 size-full [image-rendering:pixelated]"
            style={{ filter: `blur(${blurSoftness(box) * zoom}px)` }}
          />
        </>
      )}
    </div>
  );
}

/**
 * The marks over the picture, in the order the core puts them on: each run
 * of drawn marks as one SVG, made by the core's own markupSvg (so what is
 * saved is what is seen), and each blur or cover as the part it replaces.
 * The SVG is only ever made from marks the core's checks let through, so
 * it holds nothing but shapes, colours and escaped words.
 *
 * A blur here is made from the picture alone; in the saved copy, marks
 * drawn before it under it are blurred in with the picture. Either way
 * nothing under it can be read.
 */
export function MarkLayers({
  marks,
  width,
  height,
  zoom,
  measure,
  image,
}: {
  marks: readonly Mark[];
  width: number;
  height: number;
  zoom: number;
  measure: Measure;
  image: HTMLImageElement | null;
}) {
  const layers = useMemo(
    () =>
      layersOf(marks).map((layer): { svg: string } | { region: RegionMark } =>
        'drawn' in layer
          ? { svg: markupSvg(width, height, layer.drawn, null, measure) }
          : { region: layer.region },
      ),
    [marks, width, height, measure],
  );
  return (
    <>
      {layers.map((layer, i) =>
        'svg' in layer ? (
          <div
            key={i}
            className={drawnLayer}
            // The core's drawing of checked marks: see above.
            dangerouslySetInnerHTML={{ __html: layer.svg }}
          />
        ) : layer.region.kind === 'cover' ? (
          <div
            key={i}
            className="absolute"
            style={{
              left: layer.region.box[0] * zoom,
              top: layer.region.box[1] * zoom,
              width: layer.region.box[2] * zoom,
              height: layer.region.box[3] * zoom,
              backgroundColor: layer.region.colour,
            }}
          />
        ) : (
          <BlurPatch key={i} box={layer.region.box} image={image} zoom={zoom} />
        ),
      )}
    </>
  );
}
