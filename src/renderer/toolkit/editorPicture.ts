import { useEffect, useState } from 'react';

import type { MediaRef } from 'offlane-core/shared/types';
import { mediaKeyOf } from './editorVideo';

/** A picture shown whole on a page: where the page draws it from, and its
 *  size in pixels, the right way up. */
export type EditorPicture = { url: string; width: number; height: number };

/** A picture's size, once it is drawn from `url`; throws if it can't be. */
async function sizeOf(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.naturalWidth < 1 || image.naturalHeight < 1) {
    throw new Error('empty');
  }
  return { width: image.naturalWidth, height: image.naturalHeight };
}

/**
 * An editor's picture at its full size, wherever it came from: dropped on
 * the page, just captured, or an earlier step's. Main hands over its bytes
 * (never its path), as a PNG where Chromium can't draw the kind it is, and
 * they are shown from a blob: address, let go of when the file changes or
 * the editor goes. Chromium turns it the right way up as the core does, so
 * its size is the size marks are made at. `failed` says why it can't be
 * shown.
 */
export function useEditorPicture(media: MediaRef | null) {
  const [picture, setPicture] = useState<EditorPicture | null>(null);
  const [failed, setFailed] = useState('');
  const key = mediaKeyOf(media);

  useEffect(() => {
    setPicture(null);
    setFailed('');
    if (!media) return;
    let live = true;
    let url = '';
    const open = async () => {
      const { bytes, type } = await window.media.picture(media);
      if (!live) return;
      url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
      const size = await sizeOf(url).catch(() => {
        throw new Error('This picture couldn’t be opened.');
      });
      if (live) setPicture({ url, ...size });
    };
    open().catch((error: unknown) => {
      if (live) {
        setFailed(error instanceof Error ? error.message : String(error));
      }
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
    // Once per file: a new object for the same file is the same file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { picture, failed, mediaKey: key };
}
