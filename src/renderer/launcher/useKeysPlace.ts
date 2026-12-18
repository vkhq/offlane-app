// SPDX-License-Identifier: GPL-3.0-or-later
// Where the launcher's keys are, for whose ⌘Z it is: the search field's, a
// run card's, or another field's. A click on a part of the panel that can't
// take the keys (a card's text, the space between things) leaves them on
// nothing, where ⌘Z would do nothing at all; they go back to the search
// field then, as they do as the panel shows.
import { type RefObject, useEffect, useState } from 'react';

import { focusedCardButton, JOB_CARDS_ID } from './JobCards';

export interface KeysPlace {
  /** What ↵ does with the card's button that has the keys, by its title;
   *  null while no card's button has them. */
  cardButton: string | null;
  /** Whether the search field has the keys. */
  keysInSearch: boolean;
}

/** Whether `element` is the search field or in the run cards: the keys
 *  that leave one of them for nothing go back to the field. */
const fieldOrCards = (
  element: EventTarget | null,
  field: HTMLElement | null,
): boolean =>
  element !== null &&
  (element === field ||
    (element instanceof HTMLElement &&
      element.closest(`#${JOB_CARDS_ID}`) !== null));

export function useKeysPlace(
  inputRef: RefObject<HTMLInputElement | null>,
): KeysPlace {
  const [cardButton, setCardButton] = useState<string | null>(null);
  // The field has them as the page starts (it takes them by itself).
  const [keysInSearch, setKeysInSearch] = useState(true);
  // Wherever the keys go, whether a card has them: by the element that
  // has them, as a card that goes with them fires nothing as they leave.
  useEffect(() => {
    const onFocusIn = () => setCardButton(focusedCardButton());
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  // Likewise whether the search field has them, for whose ⌘Z it is.
  useEffect(() => {
    const onFocusIn = () =>
      setKeysInSearch(document.activeElement === inputRef.current);
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [inputRef]);
  // Leaving for nothing, as a click on what can't take them does: from the
  // field or a card, back to the field, so ⌘Z and typing still work;
  // from anywhere else, nowhere is said to have them. Looked at once the
  // move is done. A panel that only lost its window's keys still has an
  // element with them, and is left as it is: they come back to it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget !== null) return;
      const from = event.target;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const now = document.activeElement;
        if (now !== null && now !== document.body) return;
        const field = inputRef.current;
        if (field?.isConnected && fieldOrCards(from, field)) {
          field.focus();
          return;
        }
        setCardButton(null);
        setKeysInSearch(false);
      }, 0);
    };
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusout', onFocusOut);
      if (timer !== null) clearTimeout(timer);
    };
  }, [inputRef]);
  return { cardButton, keysInSearch };
}
