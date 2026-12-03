// The pictures Images to PDF is given, as the Desk holds files: in the
// order given, kept with the tab as any tool's files are, each with what
// the bar and the Board need to know of it. A picture needs no opening, so
// each is ready at once; its small picture, which the Board's sheets show,
// is asked of main (the same History shows) and fills in when it comes.
//
// To the Desk each picture is a file of one page, named by an id of the
// page's own making: it never goes to main, which knows pictures only by
// the token they were saved under.

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  type DeskItem,
  type Documents,
  type Item,
  addItems,
  itemPreview,
  keyOf,
  useTabState,
} from '../../pdfParts';
import type { DeskDoc } from 'offlane-core/shared/pdf/desk';
import type { PdfId, PdfInfo } from 'offlane-core/shared/pdf/types';

/** What is known of a picture's look: its small picture as a data: URL,
 *  and its shape, width over height; null for each until they come, or
 *  if they can't be had. */
export interface Look {
  url: string | null;
  aspect: number | null;
}

/** The pictures, and their looks by the Desk's key. */
export interface Pictures extends Documents {
  looks: ReadonlyMap<string, Look>;
}

/** The id a picture goes by on the Board: its key's, made to look as an
 *  open PDF's does, so nothing that keeps a Board can tell them apart. */
export const pictureId = (key: string): PdfId =>
  `img_${key.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 64);

/** A picture as the Desk holds a file that has opened: one page, its size
 *  only a stand-in, as the sheet it goes on is worked out by the tool. */
export function pictureDoc(key: string, item: DeskItem): DeskDoc {
  const info: PdfInfo = {
    id: pictureId(key),
    name: item.name,
    bytes: Number.isFinite(item.size) && item.size > 0 ? item.size : 0,
    version: 1,
    pages: [{ width: 1, height: 1, turn: 0, label: '' }],
    outline: false,
    forms: false,
    signed: false,
    xfa: false,
    attachments: 0,
    repaired: false,
    limits: { print: false, copy: false, edit: false },
    encrypted: 'no',
  };
  return {
    key,
    name: item.name,
    state: 'ready',
    info,
    disk: 'same',
    reloading: false,
  };
}

const nameOfItem = (item: Item) =>
  typeof item === 'string' ? null : item.name;

/** The shape of the picture at `url`, once the browser has read it; null
 *  if it can't. */
function aspectOf(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () =>
      resolve(
        image.naturalWidth > 0 && image.naturalHeight > 0
          ? image.naturalWidth / image.naturalHeight
          : null,
      );
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** What main shows of `item`, small, and its shape. */
async function lookOf(item: DeskItem): Promise<Look> {
  try {
    const { thumbnail } = await itemPreview(item);
    if (!thumbnail) return { url: null, aspect: null };
    return { url: thumbnail, aspect: await aspectOf(thumbnail) };
  } catch {
    return { url: null, aspect: null };
  }
}

export function usePictures(): Pictures {
  const [stored, setStored] = useTabState<Item[]>('items', []);
  // Only files: a link isn't a picture here.
  const items = useMemo(
    () => stored.filter((item): item is DeskItem => typeof item !== 'string'),
    [stored],
  );
  const [looks, setLooks] = useState<ReadonlyMap<string, Look>>(
    () => new Map(),
  );
  // The pictures whose look has been asked for, by key; a key taken out
  // meanwhile is forgotten, and its answer is not kept.
  const asked = useRef(new Set<string>());
  const latest = useRef(items);
  latest.current = items;

  useEffect(() => {
    const keys = new Set(items.map(keyOf));
    for (const item of items) {
      const key = keyOf(item);
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      lookOf(item)
        .then((look) => {
          if (!asked.current.has(key)) return;
          setLooks((now) => new Map(now).set(key, look));
        })
        .catch(() => {});
    }
    for (const key of asked.current) {
      if (keys.has(key)) continue;
      asked.current.delete(key);
      setLooks((now) => {
        if (!now.has(key)) return now;
        const next = new Map(now);
        next.delete(key);
        return next;
      });
    }
  }, [items]);

  const docs = useMemo(
    () => items.map((item) => pictureDoc(keyOf(item), item)),
    [items],
  );
  const infos = useMemo(
    () =>
      new Map(
        docs.flatMap((doc) =>
          doc.state === 'ready' ? [[doc.info.id, doc.info] as const] : [],
        ),
      ),
    [docs],
  );

  /** Changes the pictures given, from the list as it is now. */
  const changeItems = (change: (now: DeskItem[]) => DeskItem[]) =>
    setStored((now) => {
      const files = now.filter(
        (item): item is DeskItem => typeof item !== 'string',
      );
      const next = change(files);
      return next === files ? now : next;
    });

  return {
    docs,
    items,
    infos,
    looks,
    warned: new Set(),

    add(given) {
      const files = given.filter(
        (item): item is DeskItem => typeof item !== 'string',
      );
      const links = given.filter((item) => typeof item === 'string');
      const options = { accepts: ['image' as const], nameOf: nameOfItem };
      const { refused, added } = addItems<DeskItem>([], files, options);
      if (added > 0)
        changeItems((now) => addItems(now, files, options).next ?? now);
      return { refused: [...refused, ...links], added };
    },

    replace(key, item) {
      changeItems((now) => {
        const at = now.findIndex((each) => keyOf(each) === key);
        if (at < 0) return now;
        const next = [...now];
        next[at] = item;
        return next;
      });
    },

    close(key) {
      changeItems((now) => now.filter((item) => keyOf(item) !== key));
    },

    closeAll() {
      changeItems(() => []);
    },

    // A picture is never locked, failed, or watched on disk: it is read
    // whole when the PDF is made.
    retry() {},
    unlock: () => Promise.resolve({ state: 'refused', words: '' }),
    reload: () => Promise.resolve(),
    check: () => Promise.resolve(true),
    reveal() {},
    warn() {},

    itemOf(key) {
      return latest.current.find((item) => keyOf(item) === key);
    },
  };
}
