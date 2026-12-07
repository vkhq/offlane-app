// What the keys do in the ⌘K menu, and which of its items typing selects.
// How the selection moves, and what → and ← do with a sub-menu, is the
// core's (actionMenu.ts), so every launcher moves alike; what is added here
// is only what the filter field needs. No Electron, Node or React imports,
// so the launcher page and the unit tests load it.
import {
  type MenuKey,
  type MenuState,
  type MenuStep,
  menuKey as menuStep,
} from 'offlane-core/shared/launcher/actionMenu';
import { normalize } from 'offlane-core/shared/launcher/normalize';
import type { ActionDescriptor } from 'offlane-core/shared/launcher/types';

/** A key pressed in the menu's filter field, as the page sees it. */
export interface MenuKeyPress {
  key: string;
  metaKey: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  ctrlKey?: boolean;
}

/** What a key does: moves through the menu (and may run an action or close
 *  it: see the step), closes the whole menu, or keeps the keys in it; null
 *  leaves it to the field. */
export type MenuKeyEffect =
  | { kind: 'step'; step: MenuStep }
  | { kind: 'close' }
  | { kind: 'stay' }
  | null;

const MENU_KEYS: readonly string[] = [
  'ArrowUp',
  'ArrowDown',
  'ArrowRight',
  'ArrowLeft',
  'Enter',
  'Escape',
] satisfies MenuKey[];

/**
 * What a key does in the open menu, whose rows are `actions` as they are
 * listed. ↑ and ↓ move, stopping at the ends; → opens the selected row's
 * sub-menu and ← closes it; ↵ runs, or opens a sub-menu; Esc closes the
 * sub-menu, or else the menu. ⌘K, which opened the menu, closes all of it.
 * ⇥ stays: the keys don't leave an open menu for what lies under it. An
 * arrow held with ⌘, ⌥, ⌃ or ⇧ is the field's, to move in or select what is
 * typed, and so is everything else.
 */
export function menuKey(
  press: MenuKeyPress,
  state: MenuState,
  actions: readonly ActionDescriptor[],
): MenuKeyEffect {
  if (press.key === 'k' && press.metaKey) return { kind: 'close' };
  if (press.key === 'Tab') return { kind: 'stay' };
  if (!MENU_KEYS.includes(press.key)) return null;
  const sideways = press.key === 'ArrowRight' || press.key === 'ArrowLeft';
  if (
    sideways &&
    (press.metaKey || press.altKey || press.shiftKey || press.ctrlKey)
  ) {
    return null;
  }
  // With no rows, ↑ and ↓ have nowhere to go, and ↵ nothing to run: the
  // menu stays as it is, open, for what is typed to be changed.
  if (actions.length === 0 && press.key !== 'Escape') {
    return sideways ? null : { kind: 'stay' };
  }
  const step = menuStep(state, press.key as MenuKey, actions);
  return step.handled ? { kind: 'step', step } : null;
}

/**
 * Which item typing selects: the first whose name begins with what is
 * typed, as in any menu; failing that, the first, which is the best match.
 */
export function typeSelect(titles: readonly string[], typed: string): number {
  const start = normalize(typed.trim());
  if (!start) return 0;
  const found = titles.findIndex((title) => normalize(title).startsWith(start));
  return Math.max(0, found);
}
