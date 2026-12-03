// A PDF's bookmarks as the Viewer's column shows them: a tree whose parts
// open and close, each going to its page among the Viewer's pages, the one
// the view is in marked, and keys that work as in any tree on a Mac.
//
// The Viewer's pages may come from more than one PDF and may be in an order
// of their own, so a bookmark goes to the first place its page is shown, or
// nowhere when that page isn't shown.
//
// No Electron, Node, React or engine imports, so the page and the unit tests
// load it.
import type { FindPage } from './find';
import type { OutlineItem } from 'offlane-core/shared/pdf/text';
import type { PdfId } from 'offlane-core/shared/pdf/types';

/** A bookmark with the PDF it is in. */
export interface Bookmark {
  title: string;
  doc: PdfId;
  page: number | null;
  open: boolean;
  down: Bookmark[];
}

/** The bookmarks of `doc`, with it named on each. */
export function bookmarksOf(doc: PdfId, items: readonly OutlineItem[]) {
  const of = (list: readonly OutlineItem[]): Bookmark[] =>
    list.map((item) => ({
      title: item.title,
      doc,
      page: item.page,
      open: item.open,
      down: of(item.down),
    }));
  return of(items);
}

/**
 * The bookmarks of the Viewer's PDFs, in the order they are first shown.
 * With one PDF, its own; with several, each under its name, going to its
 * first page, so those of one aren't taken as another's. A PDF without
 * bookmarks is left out.
 */
export function bookmarksFor(
  docs: readonly { doc: PdfId; name: string; items: readonly OutlineItem[] }[],
): Bookmark[] {
  const kept = docs.filter((each) => each.items.length > 0);
  if (kept.length === 1) return bookmarksOf(kept[0].doc, kept[0].items);
  return kept.map((each) => ({
    title: each.name,
    doc: each.doc,
    page: 0,
    open: true,
    down: bookmarksOf(each.doc, each.items),
  }));
}

/** The first place in the Viewer each page of each PDF is shown at. */
export function placesOf(pages: readonly FindPage[]): Map<string, number> {
  const places = new Map<string, number>();
  pages.forEach((page, place) => {
    if (page.doc === null) return;
    const key = `${page.doc}:${page.page}`;
    if (!places.has(key)) places.set(key, place);
  });
  return places;
}

/** One line of the tree as it is shown. */
export interface OutlineRow {
  /** Where it is in the tree, as the places of it and those above it:
   *  "0.2.1". The same while the bookmarks are. */
  key: string;
  title: string;
  depth: number;
  /** Its place among the Viewer's pages; null when its page isn't shown. */
  place: number | null;
  /** Whether it has bookmarks under it, and if so whether they show. */
  parent: boolean;
  open: boolean;
}

/** The keys of the bookmarks the PDF says start open. */
export function openAtFirst(items: readonly Bookmark[]): Set<string> {
  const opened = new Set<string>();
  const walk = (list: readonly Bookmark[], prefix: string) =>
    list.forEach((item, i) => {
      const key = prefix ? `${prefix}.${i}` : String(i);
      if (item.open && item.down.length > 0) opened.add(key);
      walk(item.down, key);
    });
  walk(items, '');
  return opened;
}

/** The lines the tree shows: every bookmark whose parents are all open. */
export function outlineRows(
  items: readonly Bookmark[],
  opened: ReadonlySet<string>,
  places: ReadonlyMap<string, number>,
): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const walk = (list: readonly Bookmark[], prefix: string, depth: number) =>
    list.forEach((item, i) => {
      const key = prefix ? `${prefix}.${i}` : String(i);
      const parent = item.down.length > 0;
      const open = parent && opened.has(key);
      rows.push({
        key,
        title: item.title || 'Untitled',
        depth,
        place:
          item.page === null
            ? null
            : (places.get(`${item.doc}:${item.page}`) ?? null),
        parent,
        open,
      });
      if (open) walk(item.down, key, depth + 1);
    });
  walk(items, '', 0);
  return rows;
}

/**
 * The line the view is in: the last one shown whose page is the page in
 * view or before it, as reading goes. -1 when there is none.
 */
export function currentRow(rows: readonly OutlineRow[], place: number) {
  let best = -1;
  let bestPlace = -1;
  rows.forEach((row, i) => {
    if (row.place === null || row.place > place) return;
    if (row.place >= bestPlace) {
      best = i;
      bestPlace = row.place;
    }
  });
  return best;
}

/** The line above `at` that `at` is under, or -1. */
export function parentRow(rows: readonly OutlineRow[], at: number): number {
  const depth = rows[at]?.depth ?? 0;
  for (let i = at - 1; i >= 0; i--) if (rows[i].depth < depth) return i;
  return -1;
}

/** What a key does on the line `at` of the tree. */
export type OutlineAction =
  | { do: 'focus'; at: number }
  | { do: 'open' | 'close'; key: string }
  | { do: 'go'; place: number };

export function outlineKey(
  key: string,
  rows: readonly OutlineRow[],
  at: number,
): OutlineAction | null {
  if (rows.length === 0) return null;
  const row = rows[at];
  const last = rows.length - 1;
  switch (key) {
    case 'ArrowDown':
      return { do: 'focus', at: Math.min(last, at + 1) };
    case 'ArrowUp':
      return { do: 'focus', at: Math.max(0, at - 1) };
    case 'Home':
      return { do: 'focus', at: 0 };
    case 'End':
      return { do: 'focus', at: last };
    case 'ArrowRight':
      if (!row?.parent) return null;
      return row.open
        ? { do: 'focus', at: Math.min(last, at + 1) }
        : { do: 'open', key: row.key };
    case 'ArrowLeft': {
      if (!row) return null;
      if (row.open) return { do: 'close', key: row.key };
      const up = parentRow(rows, at);
      return up >= 0 ? { do: 'focus', at: up } : null;
    }
    case 'Enter':
    case ' ':
      return row?.place !== null && row?.place !== undefined
        ? { do: 'go', place: row.place }
        : null;
    default:
      return null;
  }
}
