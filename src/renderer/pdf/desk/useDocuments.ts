// The PDFs a Desk is given, opened and kept open while it is on screen.
//
// What the person gave is the list of files (`items`), kept with the tab as
// any tool's files are; how each one stands (opening, locked, open, or why
// it couldn't be) follows that list. A file added is opened; a file taken
// out, or the Desk going, closes it in main. Main names each by an id and
// never gives the page a path; a password goes to main to unlock a file and
// is not kept here.
//
// Answers can come back after the file they are for was closed or swapped
// for another: each opening is numbered, and an answer for one that is no
// longer wanted closes what it opened instead of showing it.

import { useEffect, useMemo, useRef, useState } from 'react';

import { addItems } from '../../toolkit/pageDrops';
import type { Item } from '../../toolkit/DropZone';
import { savedFileOf } from '../../sessions';
import { useTabState } from '../../tabState';
import {
  type DeskDoc,
  docFrom,
  idOf,
  infosOf,
  keepsWork,
  openingDoc,
} from 'offlane-core/shared/pdf/desk';
import type { PdfId, PdfInfo, PdfOpened } from 'offlane-core/shared/pdf/types';

/** A file the Desk was given: one dropped or chosen, or one kept with a
 *  session. Links aren't PDFs a Desk can open. */
export type DeskItem = Exclude<Item, string>;

/** Lasting keys for the files given, so a file keeps its key, and what
 *  was done with it, while others come and go around it. */
const itemKeys = new WeakMap<object, string>();
export function keyOf(item: DeskItem): string {
  let key = itemKeys.get(item);
  if (!key) {
    key = crypto.randomUUID();
    itemKeys.set(item, key);
  }
  return key;
}

const nameOfItem = (item: Item) =>
  typeof item === 'string' ? null : item.name;

/** What trying a password came to. */
export type UnlockResult =
  | { state: 'open' }
  | { state: 'wrong' }
  /** It couldn't be tried: words to show, such as being too quick. */
  | { state: 'refused'; words: string };

export interface Documents {
  /** Every file given, in order, as it stands. */
  docs: readonly DeskDoc[];
  /** The files themselves, in the same order. */
  items: readonly DeskItem[];
  /** The open PDFs by id, as the Board wants them. */
  infos: ReadonlyMap<PdfId, PdfInfo>;
  /** Adds files, or with `single` puts the first in place of what there
   *  was. Gives back those refused for their kind, and how many were
   *  added. */
  add(given: Item[]): { refused: Item[]; added: number };
  /** Puts `item` where the file `key` was, closing that one. */
  replace(key: string, item: DeskItem): void;
  /** Closes the file `key` and takes it out of the list. */
  close(key: string): void;
  /** Closes every file. */
  closeAll(): void;
  /** Puts the files in the order of `keys`; any not named keep theirs,
   *  after those that are. Only where files can be put in order. */
  order?(keys: readonly string[]): void;
  /** Tries to open the file `key` again after it failed. */
  retry(key: string): void;
  /** Tries a password on the locked file `key`. */
  unlock(key: string, password: string): Promise<UnlockResult>;
  /** Opens the file `key` again from disk, as after it changed. */
  reload(key: string): Promise<void>;
  /** Looks at whether each open file is still as it was opened; true when
   *  every one is. */
  check(): Promise<boolean>;
  /** The item given for the file `key`. */
  itemOf(key: string): DeskItem | undefined;
  /** Shows the file `key` in the Finder. */
  reveal(key: string): void;
  /** Signed files the person has been warned about, by key. */
  warned: ReadonlySet<string>;
  /** Notes that the person was warned about the signed file `key`. */
  warn(key: string): void;
}

export function useDocuments({
  single = false,
  onReloaded,
}: {
  /** One file at a time: another given takes its place. */
  single?: boolean;
  /** Told when a file was opened again: whether the work done on it can
   *  stay, as it has the same number of pages. */
  onReloaded?: (key: string, keeps: boolean) => void;
} = {}): Documents {
  const [stored, setStored] = useTabState<Item[]>('items', []);
  // Only files: a link a tool page was given elsewhere isn't a PDF here.
  const items = useMemo(
    () => stored.filter((item): item is DeskItem => typeof item !== 'string'),
    [stored],
  );
  const [states, setStates] = useState<ReadonlyMap<string, DeskDoc>>(
    () => new Map(),
  );
  const [warned, setWarned] = useState<ReadonlySet<string>>(() => new Set());

  // What main holds for this Desk: each file's id, by key, and the number
  // of its latest opening. Kept in a ref, as answers come back after draws.
  const held = useRef(new Map<string, { run: number; id: PdfId | null }>());
  const runs = useRef(0);
  const latest = useRef({ items, onReloaded });
  latest.current = { items, onReloaded };

  const setDoc = (doc: DeskDoc) =>
    setStates((now) => new Map(now).set(doc.key, doc));

  /** Lets main go of the file `key`, if it holds one. */
  const letGo = (key: string) => {
    const was = held.current.get(key);
    held.current.delete(key);
    if (was?.id) window.pdf.close(was.id);
  };

  /** Whether `run` is still the opening wanted for `key`. */
  const wanted = (key: string, run: number) =>
    held.current.get(key)?.run === run;

  /** Notes what main answered for `key`'s opening `run`, if it is still
   *  wanted; if not, closes what it opened. */
  const settle = (
    key: string,
    run: number,
    opened: PdfOpened,
    tried = false,
  ) => {
    const id =
      opened.state === 'ready'
        ? opened.info.id
        : opened.state === 'locked'
          ? opened.id
          : null;
    if (!wanted(key, run)) {
      if (id && !idHeldElsewhere(id)) window.pdf.close(id);
      return;
    }
    held.current.set(key, { run, id });
    setDoc(docFrom(key, opened, tried));
  };

  /** Whether another file in this Desk holds `id`: a reload answers with
   *  the same id it was given. */
  const idHeldElsewhere = (id: PdfId) => {
    for (const each of held.current.values()) if (each.id === id) return true;
    return false;
  };

  /** Opens `item` as `key`, as a new opening. */
  const start = (key: string, item: DeskItem) => {
    const run = ++runs.current;
    letGo(key);
    held.current.set(key, { run, id: null });
    setDoc(openingDoc(key, item.name));
    savedFileOf(item)
      .then((saved) => window.pdf.open(saved.token))
      .then((opened) => settle(key, run, opened))
      .catch((error: unknown) => {
        console.warn('A PDF could not be opened:', error);
        if (!wanted(key, run)) return;
        setDoc({ key, name: item.name, state: 'failed', reason: 'busy' });
      });
  };

  // Files added are opened; files taken out are closed. A file already
  // opening or open is left as it is.
  useEffect(() => {
    const keys = new Set<string>();
    for (const item of items) {
      const key = keyOf(item);
      keys.add(key);
      if (!held.current.has(key)) start(key, item);
    }
    for (const key of held.current.keys()) {
      if (keys.has(key)) continue;
      letGo(key);
      setStates((now) => {
        if (!now.has(key)) return now;
        const next = new Map(now);
        next.delete(key);
        return next;
      });
    }
    // `start` and `letGo` read only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Going, the Desk lets main go of everything it opened. Should it come
  // back (React may do so while developing), the files open again.
  useEffect(() => {
    const holding = held.current;
    return () => {
      for (const key of holding.keys()) letGo(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const docs = useMemo(
    () =>
      items.map(
        (item) => states.get(keyOf(item)) ?? openingDoc(keyOf(item), item.name),
      ),
    [items, states],
  );
  const infos = useMemo(() => infosOf(docs), [docs]);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const docOf = (key: string) => docsRef.current.find((doc) => doc.key === key);

  /** Changes the files given, from the list as it is now: two changes
   *  made before the Desk is drawn again each see the other's. */
  const changeItems = (change: (now: DeskItem[]) => DeskItem[]) =>
    setStored((now) => {
      const files = now.filter(
        (item): item is DeskItem => typeof item !== 'string',
      );
      const next = change(files);
      return next === files ? now : next;
    });
  /** Files a password is being tried on, or being opened again: a second
   *  press before the first is answered does nothing. */
  const busy = useRef(new Set<string>());

  return {
    docs,
    items,
    infos,
    warned,

    add(given) {
      // Links are never taken: only files can be opened.
      const files = given.filter(
        (item): item is DeskItem => typeof item !== 'string',
      );
      const links = given.filter((item) => typeof item === 'string');
      const { refused, added } = addItems<DeskItem>([], files, {
        single,
        accepts: ['pdf'],
        nameOf: nameOfItem,
      });
      if (added > 0)
        changeItems(
          (now) =>
            addItems(now, files, {
              single,
              accepts: ['pdf'],
              nameOf: nameOfItem,
            }).next ?? now,
        );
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
      setWarned((now) => {
        if (!now.has(key)) return now;
        const next = new Set(now);
        next.delete(key);
        return next;
      });
    },

    closeAll() {
      changeItems(() => []);
      setWarned(new Set());
    },

    order(keys) {
      changeItems((now) => {
        const place = new Map(keys.map((key, index) => [key, index]));
        const at = (item: DeskItem) => place.get(keyOf(item)) ?? keys.length;
        // A stable sort, so files not named keep their order.
        const next = [...now].sort((a, b) => at(a) - at(b));
        return next.every((item, index) => item === now[index]) ? now : next;
      });
    },

    retry(key) {
      const item = latest.current.items.find((each) => keyOf(each) === key);
      if (item) start(key, item);
    },

    async unlock(key, password) {
      const doc = docOf(key);
      if (!doc || doc.state !== 'locked' || busy.current.has(key))
        return { state: 'refused', words: '' };
      const run = held.current.get(key)?.run;
      if (run === undefined) return { state: 'refused', words: '' };
      busy.current.add(key);
      setDoc({ ...doc, trying: true });
      try {
        const opened = await window.pdf.unlock(doc.id, password);
        settle(key, run, opened, true);
        if (opened.state === 'ready') return { state: 'open' };
        if (opened.state === 'locked') return { state: 'wrong' };
        return { state: 'refused', words: '' };
      } catch (error) {
        const now = docOf(key);
        if (wanted(key, run) && now?.state === 'locked')
          setDoc({ ...now, trying: false });
        return {
          state: 'refused',
          words: error instanceof Error ? error.message : String(error),
        };
      } finally {
        busy.current.delete(key);
      }
    },

    async reload(key) {
      const doc = docOf(key);
      if (!doc || doc.state !== 'ready' || busy.current.has(key)) return;
      const run = held.current.get(key)?.run;
      if (run === undefined) return;
      busy.current.add(key);
      setDoc({ ...doc, reloading: true });
      let opened: PdfOpened;
      try {
        opened = await window.pdf.reload(doc.info.id);
      } catch (error) {
        // Main refused to open it again (it was closed meanwhile): it
        // stays as it was, and is noticed again when next looked at.
        console.warn('A PDF could not be opened again:', error);
        const now = docOf(key);
        if (wanted(key, run) && now?.state === 'ready')
          setDoc({ ...now, reloading: false });
        return;
      } finally {
        busy.current.delete(key);
      }
      if (!wanted(key, run)) return;
      // A file that failed is no longer held by main under that id.
      if (opened.state === 'failed') held.current.set(key, { run, id: null });
      settle(key, run, opened);
      setWarned((now) => {
        if (!now.has(key)) return now;
        const next = new Set(now);
        next.delete(key);
        return next;
      });
      latest.current.onReloaded?.(
        key,
        opened.state === 'ready' && keepsWork(doc.info, opened.info),
      );
    },

    async check() {
      const open = docsRef.current.filter(
        (doc) => doc.state === 'ready' && !doc.reloading,
      );
      const found = await Promise.all(
        open.map(async (doc) => {
          if (doc.state !== 'ready') return true;
          try {
            const disk = await window.pdf.onDisk(doc.info.id);
            const now = docOf(doc.key);
            if (
              now?.state === 'ready' &&
              now.info.id === doc.info.id &&
              now.info.version === doc.info.version &&
              now.disk !== disk
            )
              setDoc({ ...now, disk });
            return disk === 'same';
          } catch {
            // Closed meanwhile: nothing to say about it.
            return true;
          }
        }),
      );
      return found.every(Boolean);
    },

    itemOf(key) {
      return latest.current.items.find((item) => keyOf(item) === key);
    },

    reveal(key) {
      const doc = docOf(key);
      const id = doc ? idOf(doc) : null;
      if (!id) return;
      window.pdf
        .reveal(id)
        .catch((error: unknown) =>
          console.warn('The PDF could not be shown in the Finder:', error),
        );
    },

    warn(key) {
      setWarned((now) => new Set(now).add(key));
    },
  };
}
