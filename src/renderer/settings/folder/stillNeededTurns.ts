// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs, as its screen lists it: each kind under a
// heading of its own, in the order the core lists them, and the pages of
// the list asked for again, as many as were shown, so what was done drops
// off while the rest stays where it was.
//
// No React and no `window` here, so it is tested without a page.
import {
  STILL_NEEDED_KINDS,
  type StillNeededKind,
} from 'offlane-core/shared/folder/stillNeeded';
import type {
  StillNeededApi,
  StillNeededPageView,
  StillNeededPressed,
  StillNeededView,
} from '../../../shared/stillNeeded';

/** The list's bridge as one part of the page uses it: asking as itself. */
export interface CallerApi {
  list(cursor?: string): Promise<StillNeededPageView>;
  press(key: string): Promise<StillNeededPressed>;
}

/** How many parts have asked so far, to name each one apart. */
let callers = 0;

/**
 * The bridge for a new part of the page (`name`, "screen" or "row"):
 * named apart from every other, so its asking afresh never takes away the
 * buttons another part still shows.
 */
export function callerApi(api: StillNeededApi, name: string): CallerApi {
  callers += 1;
  const caller = `${name}-${callers}`;
  return {
    list: (cursor) => api.list(caller, cursor),
    press: (key) => api.press(caller, key),
  };
}

/** How often the list is asked for again while something on it is under
 *  way, so a finished download drops off by itself. */
export const STILL_NEEDED_POLL_MS = 2000;

/** How often the list is asked for again while it shows, with nothing on
 *  it under way: nothing tells the page when a script is put in the
 *  scripts folder, so it is looked for this often. */
export const STILL_NEEDED_LOOK_MS = 5000;

/** The most pages asked for at once: far more than the list can hold. */
const MOST_PAGES = 100;

/** Each kind's heading, in Title Case. */
export const KIND_HEADINGS: Readonly<Record<StillNeededKind, string>> = {
  toolkit: 'Toolkits to Download',
  permission: 'Permissions',
  script: 'Scripts to Approve',
  rule: 'Folder Rules to Turn On',
  hotkey: 'Hotkeys Another App Holds',
  app: 'Apps That Aren’t Installed',
  folder: 'Folders That Aren’t Here',
};

/** The things under each kind's heading, in the order the core lists the
 *  kinds, leaving out kinds with nothing. */
export function byKind(
  items: readonly StillNeededView[],
): { kind: StillNeededKind; heading: string; items: StillNeededView[] }[] {
  return STILL_NEEDED_KINDS.flatMap((kind) => {
    const of = items.filter((item) => item.kind === kind);
    return of.length === 0
      ? []
      : [{ kind, heading: KIND_HEADINGS[kind], items: of }];
  });
}

/** The list as the screen holds it: every page asked for so far, joined. */
export interface StillNeededList {
  items: StillNeededView[];
  total: number;
  next: string | null;
  /** As the last page asked for says (StillNeededPageView.scriptsOff). */
  scriptsOff?: string[];
}

/** How many scripts stay off, each counted once. */
export const scriptsOffCount = (list: StillNeededList): number =>
  new Set(list.scriptsOff ?? []).size;

/** How many things the list counts: those to do and the scripts that stay
 *  off, which wait for Script Commands. */
export const listedCount = (list: StillNeededList): number =>
  Math.max(0, list.total) + scriptsOffCount(list);

/** Whether the list has anything to show: a thing to do, or a script
 *  that stays off. */
export const anythingListed = (list: StillNeededList): boolean =>
  listedCount(list) > 0;

/** The scripts that stay off, from a page, where it names any. */
const scriptsOffOf = (page: StillNeededPageView) =>
  page.scriptsOff && page.scriptsOff.length > 0
    ? { scriptsOff: page.scriptsOff }
    : {};

/**
 * The list from its start, at least `atLeast` things long where it is that
 * long: the pages shown before, asked for again. A key the core repeats
 * across pages is listed once.
 */
export async function loadStillNeeded(
  api: Pick<CallerApi, 'list'>,
  atLeast: number,
): Promise<StillNeededList> {
  const items: StillNeededView[] = [];
  const seen = new Set<string>();
  let page: StillNeededPageView = await api.list();
  for (let asked = 1; ; asked += 1) {
    for (const item of page.items) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      items.push(item);
    }
    if (page.next === null || items.length >= atLeast || asked >= MOST_PAGES) {
      break;
    }
    page = await api.list(page.next);
  }
  return { items, total: page.total, next: page.next, ...scriptsOffOf(page) };
}

/**
 * One part of the page's reading of the list and its presses, in turn.
 * Asking for the first page again starts main's buttons for this part
 * afresh, and a later page's come back only as that page is asked for
 * again; a press in between would find its thing gone from the list. So
 * a press waits until every reading started before it has ended.
 */
export function inTurn(api: CallerApi) {
  let reading: Promise<unknown> = Promise.resolve();
  return {
    load(atLeast: number): Promise<StillNeededList> {
      const run = loadStillNeeded(api, atLeast);
      // A reading that fails ends all the same, and its failure is said
      // where it was asked for.
      reading = Promise.all([reading, run.catch(() => {})]);
      return run;
    },
    async press(key: string): Promise<StillNeededPressed> {
      await reading;
      return api.press(key);
    },
  };
}

/** The next page, joined to the list shown. */
export async function loadMore(
  api: Pick<CallerApi, 'list'>,
  list: StillNeededList,
): Promise<StillNeededList> {
  if (list.next === null) return list;
  const page = await api.list(list.next);
  const seen = new Set(list.items.map(({ key }) => key));
  return {
    items: [...list.items, ...page.items.filter(({ key }) => !seen.has(key))],
    total: page.total,
    next: page.next,
    ...scriptsOffOf(page),
  };
}

/** Whether anything on the list is under way, so it is asked for again. */
export const anyBusy = (list: StillNeededList | null): boolean =>
  list !== null && list.items.some((item) => item.busy);

/** What is said where a button's work is under way, in place of it. */
export const busyWords = (kind: StillNeededKind): string =>
  kind === 'toolkit' ? 'Downloading…' : 'Under way…';

/**
 * `read`, asked as often as there is reason to, but never more than once
 * at a time: asked while it reads, it reads once more when that ends, for
 * what changed meanwhile, however many times it was asked. Each reading
 * has the core work the list out, and one that is slow mustn't pile up
 * behind the timer and the window's focus.
 */
export function oneAtATime(read: () => Promise<unknown>): () => void {
  let reading = false;
  let again = false;
  const run = () => {
    reading = true;
    again = false;
    read()
      .catch(() => {})
      .finally(() => {
        reading = false;
        if (again) run();
      })
      .catch(() => {});
  };
  return () => {
    if (reading) again = true;
    else run();
  };
}
