// SPDX-License-Identifier: GPL-3.0-or-later
// Where the keys go once ⌘Z has undone something from the launcher. ⌘Z is
// pressed in the search field; while Undo is answered, the card of the run
// it undid is redrawn and the list is read again, which can take the keys
// from the field, leaving it without its caret and typing going nowhere.
// So the field takes them back, unless the person took them elsewhere.
//
// No React here, so it is tested without a page.

/** What has the keys, as far as this asks: whether it is still on the
 *  page. */
type Keys = { readonly isConnected: boolean } | null;

/**
 * Whether the search field takes the keys back once Undo has answered: in
 * the show ⌘Z was pressed in, where the keys are lost (on nothing, the page
 * itself, or something gone from it) or still where they were as ⌘Z was
 * pressed. Something else that has them now was chosen by the person, and
 * keeps them.
 */
export function fieldTakesKeysBack({
  sameShow,
  from,
  now,
  body,
}: {
  /** Whether the panel hasn't hidden since ⌘Z was pressed. */
  sameShow: boolean;
  /** What had the keys as ⌘Z was pressed. */
  from: Keys;
  /** What has them now. */
  now: Keys;
  /** The page itself, which has them when nothing else does. */
  body: Keys;
}): boolean {
  if (!sameShow) return false;
  if (now === null || now === body || !now.isConnected) return true;
  return now === from;
}
