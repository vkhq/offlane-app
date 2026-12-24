// SPDX-License-Identifier: GPL-3.0-or-later
// What is typed in a field and not yet entered. Such a field takes it on
// Return, or as it is left. Its page can also go without that: another tab
// is shown (a press on a tab doesn't take the focus), its tab closes, or the
// window does. What is typed is then taken as if the field had been left,
// so it isn't lost.
import { useLayoutEffect, useRef } from 'react';

/** How to take what is typed in each field that has something to take. */
const drafts = new Set<() => void>();
let changed = () => {};

/** Has `listener` told when a field comes to have something to take, or no
 *  longer has (see sessions.ts, which tells main). */
export function onDrafts(listener: () => void) {
  changed = listener;
}

/** Whether a field has something typed that it hasn't taken. */
export const hasDrafts = () => drafts.size > 0;

/** Has every field take what is typed in it; whether any had something. The
 *  page has it once it is drawn again. */
export function keepDrafts(): boolean {
  const kept = [...drafts];
  for (const keep of kept) keep();
  return kept.length > 0;
}

/** Lets go of what the fields still have, once they were asked to take it:
 *  one that couldn't isn't waited for. */
export function dropDrafts() {
  drafts.clear();
}

/**
 * Has a field's draft kept when its page goes. `held` is whether there is
 * something typed that taking would keep: false for what the field would
 * drop as it is left, and for what it has already. `keep` takes it, as
 * leaving the field does.
 */
export function useDraft(held: boolean, keep: () => void) {
  const latest = useRef({ held, keep });
  latest.current = { held, keep };
  const take = useRef(() => {
    if (latest.current.held) latest.current.keep();
  });
  // Looked at each time it is drawn, so typing on after a draft was let go
  // of counts as one again; told only when it comes or goes.
  useLayoutEffect(() => {
    const { current: own } = take;
    if (held === drafts.has(own)) return;
    if (held) drafts.add(own);
    else drafts.delete(own);
    changed();
  });
  useLayoutEffect(() => {
    const { current: own } = take;
    return () => {
      own();
      if (drafts.delete(own)) changed();
    };
  }, []);
}
