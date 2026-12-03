// Which picture a page's thumbnail shows, and whether it has come. The
// picture is loaded by the thumbnail's own <img>, so taking the thumbnail
// away stops the load (see `stopLoading`), and main stops drawing a picture
// nobody waits for.
//
// Pictures that have been shown are remembered for the whole page, not per
// thumbnail, so a page that grows shows its smaller picture scaled up until
// the sharp one arrives, and a page shown again shows at once. Main never
// lets a picture be cached, so the browser keeps one only while something
// holds it: each remembered picture is held here, by an image of its own,
// until it is forgotten.

import { useState } from 'react';

import {
  type PagePriority,
  type PageWidth,
  pageUrl,
} from 'offlane-core/shared/pdf/pageUrl';
import { PictureMemory, pictureKey } from '../../shared/pdf/thumb';
import type { PdfId } from 'offlane-core/shared/pdf/types';

/** Every page's pictures, shared by every thumbnail on this page. */
const memory = new PictureMemory();

/** The pictures `memory` remembers, by URL, each held by an image. */
const held = new Map<string, HTMLImageElement>();

/** Holds a picture that has just been shown. Asked for while the <img>
 *  that showed it still has it, the browser gives it from memory. */
function hold(url: string) {
  if (held.has(url)) return;
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  held.set(url, image);
}

function letGo(urls: readonly string[]) {
  for (const url of urls) held.delete(url);
}

/** Lets go of every picture of a PDF that has been closed: its id will
 *  never be asked for again, and its pictures shouldn't stay in memory. */
export function forgetPictures(doc: PdfId) {
  letGo(memory.forgetDoc(doc));
}

/** `blank` is a page with nothing on it, which has no picture to load. */
export type PictureState = 'blank' | 'loading' | 'ready' | 'failed';

export interface PagePicture {
  state: PictureState;
  /** A smaller picture of the page, scaled up under `url` while it loads. */
  standIn: string | null;
  /** The picture to show, or to load and then show. */
  url: string | null;
  /** Changes on each try, so a new try is a new <img> and a new request. */
  attempt: number;
  onLoad: () => void;
  onError: () => void;
  retry: () => void;
}

export interface PageAsked {
  /** Null for a blank page. */
  doc: PdfId | null;
  /** From 0. */
  page: number;
  version: number;
  width: PageWidth;
  priority: PagePriority;
}

/**
 * The picture for one page at `width`. While it hasn't been shown, the URL
 * follows `priority`, so a page scrolled into view asks again ahead of the
 * rest; once it has, the URL stays as it was shown, and nothing is asked
 * for again.
 */
export function usePagePicture({
  doc,
  page,
  version,
  width,
  priority,
}: PageAsked): PagePicture {
  // The last URL that answered, and how. A new URL has no answer yet.
  const [answered, setAnswered] = useState<{ url: string; ok: boolean }>();
  const [attempt, setAttempt] = useState(0);

  if (doc === null)
    return {
      state: 'blank',
      standIn: null,
      url: null,
      attempt,
      onLoad: nothing,
      onError: nothing,
      retry: nothing,
    };

  const key = pictureKey(doc, page, version);
  const choice = memory.pick(key, width);
  const url = choice.done
    ? choice.show!
    : pageUrl({ id: doc, page, width, version, priority });
  const heard = answered?.url === url ? answered : null;
  const state: PictureState = heard
    ? heard.ok
      ? 'ready'
      : 'failed'
    : choice.done
      ? 'ready'
      : 'loading';

  return {
    state,
    standIn: choice.done || state === 'failed' ? null : choice.show,
    url,
    attempt,
    onLoad: () => {
      // A picture remembered and shown again is already held.
      if (!choice.done) {
        hold(url);
        letGo(memory.remember(key, width, url));
      }
      setAnswered({ url, ok: true });
    },
    onError: () => {
      // A remembered picture that can't be shown again is no use to any
      // thumbnail of this page.
      if (choice.done) letGo(memory.forget(key));
      setAnswered({ url, ok: false });
    },
    retry: () => {
      setAnswered(undefined);
      setAttempt((n) => n + 1);
    },
  };
}

function nothing() {}

/**
 * A ref for a page's <img>: when the thumbnail goes, its picture's request
 * goes with it. Taking `src` away is what makes the browser give up a load
 * it has started; an <img> merely taken out of the page would finish it.
 * One function for every <img>, so React calls it only as one comes and
 * goes, never on each draw.
 */
export function stopLoading(image: HTMLImageElement | null) {
  return () => image?.removeAttribute('src');
}
