// SPDX-License-Identifier: GPL-3.0-or-later
// Mark Up Image's tools and keys: which key picks each tool, and what a
// key pressed on the picture does. The picture works by keyboard alone:
// a tool's letter picks it, Return puts its mark in the middle of what is
// in view, Tab steps through the marks, the arrow keys move the one
// picked and Option with them resizes it. Pure: no Electron, Node or React.

import { MARK_KINDS, type MarkKind } from 'offlane-core/shared/images/markup';

/** What the pointer does on the picture: picks marks, makes one of a
 *  kind, or sets the crop. */
export type Tool = 'select' | MarkKind | 'crop';

/** Every tool, in the order the bar shows them. */
export const TOOLS: readonly Tool[] = ['select', ...MARK_KINDS, 'crop'];

/** Each tool's key, pressed on the picture. */
export const TOOL_KEYS: Readonly<Record<Tool, string>> = {
  select: 'V',
  arrow: 'A',
  line: 'L',
  box: 'R',
  oval: 'O',
  pen: 'P',
  highlighter: 'H',
  text: 'T',
  step: 'N',
  blur: 'B',
  cover: 'K',
  crop: 'C',
};

/** What a key pressed on the picture asks for. */
export type KeyAction =
  | { kind: 'tool'; tool: Tool }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'delete' }
  | { kind: 'next'; back: boolean }
  | { kind: 'move'; dx: number; dy: number }
  | { kind: 'resize'; dx: number; dy: number }
  | { kind: 'place' }
  | { kind: 'edit' }
  | { kind: 'escape' }
  | { kind: 'zoom'; by: 1 | -1 | 0 }
  | { kind: 'actualSize' };

/** A key press, as the page has it. */
export type Press = {
  key: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
};

/** What the picture knows when a key is pressed. */
export type PressState = {
  /** A mark is picked. */
  picked: boolean;
  /** The crop is being set. */
  cropping: boolean;
  /** Whether Tab would pick another mark: there is one after (or before,
   *  with Shift) the one picked, or one at all when none is. */
  more: boolean;
};

const ARROWS: Readonly<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** How many pixels of the screen an arrow key moves by, and with Shift. */
export const NUDGE = 1;
export const SHIFT_NUDGE = 10;

/**
 * What a key does on the picture, or null to leave it to the page (Tab
 * past the last mark moves on, as Tab does). Arrow keys move by screen
 * pixels; the page turns them into the picture's at its zoom.
 */
export function keyAction(press: Press, state: PressState): KeyAction | null {
  const { key, meta, ctrl, alt, shift } = press;
  const command = meta || ctrl;
  if (command) {
    const lower = key.toLowerCase();
    if (lower === 'z') return shift ? { kind: 'redo' } : { kind: 'undo' };
    if (key === '=' || key === '+') return { kind: 'zoom', by: 1 };
    if (key === '-' || key === '_') return { kind: 'zoom', by: -1 };
    if (key === '0') return { kind: 'zoom', by: 0 };
    if (key === '1') return { kind: 'actualSize' };
    return null;
  }
  if (key === 'Tab') {
    return state.more ? { kind: 'next', back: shift } : null;
  }
  if (key === 'Escape') return { kind: 'escape' };
  const arrow = ARROWS[key];
  if (arrow) {
    if (!state.picked && !state.cropping) return null;
    const by = shift ? SHIFT_NUDGE : NUDGE;
    const [dx, dy] = [arrow[0] * by, arrow[1] * by];
    return alt ? { kind: 'resize', dx, dy } : { kind: 'move', dx, dy };
  }
  if (key === 'Backspace' || key === 'Delete') {
    return state.picked ? { kind: 'delete' } : null;
  }
  if (key === 'Enter')
    return state.picked ? { kind: 'edit' } : { kind: 'place' };
  if (alt || key.length !== 1) return null;
  const tool = (Object.keys(TOOL_KEYS) as Tool[]).find(
    (one) => TOOL_KEYS[one] === key.toUpperCase(),
  );
  return tool ? { kind: 'tool', tool } : null;
}

/** The id Tab picks after `picked` (or before it, `back`); null past the
 *  end, where Tab moves on from the picture. */
export function nextPicked(
  ids: readonly number[],
  picked: number | null,
  back: boolean,
): number | null {
  if (ids.length === 0) return null;
  if (picked === null) return back ? (ids.at(-1) ?? null) : ids[0];
  const at = ids.indexOf(picked);
  if (at < 0) return back ? (ids.at(-1) ?? null) : ids[0];
  const next = at + (back ? -1 : 1);
  return next >= 0 && next < ids.length ? ids[next] : null;
}
