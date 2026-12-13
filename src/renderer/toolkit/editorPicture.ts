import { useEffect, useState } from 'react';

import type { MediaRef } from 'offlane-core/shared/types';
import { droppedFileOf } from '../sessions';
import { mediaKeyOf } from './editorVideo';

/** A picture shown whole on a page: where the page draws it from, and its
 *  size in pixels, the right way up. */
export type EditorPicture = {
  url: string;
  width: number;
  height: number;
  /** Whether it is the picture itself, or a small stand-in for it (the
   *  file's thumbnail), the same shape. */
  whole: boolean;
};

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

/** A file's thumbnail, as History and the drop zone show it (640 by 480
 *  at most, a JPEG): one given by token, or an earlier step's first. */
async function thumbnailOf(media: MediaRef): Promise<string | null> {
  if (media.source === 'file') {
    return (await window.sessions.preview(media.token)).thumbnail;
  }
  if (media.source === 'tool' && media.index === 0) {
    return (await window.tools.preview(media.jobId)).thumbnail;
  }
  return null;
}

/** Said when the picture is known only by its token, as a file a later
 *  step or the launcher gave: the page has no way to read it whole. */
export const PICTURE_NOT_HERE = 'not-here';

/**
 * An editor's picture at its full size, read from the file the person
 * dropped or picked on the page (see droppedFileOf), as main hands a page
 * no path and no file's bytes. Shown from a blob: address, let go of when
 * the file changes or the editor goes. Chromium turns it the right way up
 * as the core does, so its size is the size marks are made at.
 *
 * `failed` is PICTURE_NOT_HERE when the page doesn't hold the file, or
 * why the picture can't be shown (a kind Chromium can't draw, as HEIC).
 * With `standIn`, a preview that needs only the picture's shape is given
 * its thumbnail instead (`whole` false) where the page doesn't hold it.
 */
export function useEditorPicture(media: MediaRef | null, standIn = false) {
  const [picture, setPicture] = useState<EditorPicture | null>(null);
  const [failed, setFailed] = useState('');
  const key = mediaKeyOf(media);

  useEffect(() => {
    setPicture(null);
    setFailed('');
    if (!media) return;
    let live = true;
    const file = media.source === 'file' ? droppedFileOf(media.token) : null;
    if (!file) {
      if (!standIn) {
        setFailed(PICTURE_NOT_HERE);
        return;
      }
      thumbnailOf(media)
        .then(async (url) => {
          if (!url) throw new Error('none');
          const size = await sizeOf(url);
          if (live) setPicture({ url, ...size, whole: false });
        })
        .catch(() => {
          if (live) setFailed(PICTURE_NOT_HERE);
        });
      return () => {
        live = false;
      };
    }
    const url = URL.createObjectURL(file);
    sizeOf(url)
      .then((size) => {
        if (live) setPicture({ url, ...size, whole: true });
      })
      .catch(() => {
        if (live) {
          setFailed(
            'This kind of picture can’t be shown here. Convert it to PNG or JPEG first, then mark it up.',
          );
        }
      });
    return () => {
      live = false;
      URL.revokeObjectURL(url);
    };
    // Once per file: a new object for the same file is the same file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { picture, failed, mediaKey: key };
}
