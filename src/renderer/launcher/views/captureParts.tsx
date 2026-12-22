// SPDX-License-Identifier: GPL-3.0-or-later
// What a capture's card and a pinned picture both draw: a button for an
// action, with its name and key for VoiceOver and the pointer alike, and a
// note of what was just done.
import type { MouseEvent, ReactNode } from 'react';

import type { CardAction } from 'offlane-core/shared/capture/card';
import type {
  PageAction,
  ScreenAct,
  ScreenNote,
} from '../../../shared/capture/cardScreen';
import {
  CircleAlert,
  Files,
  type AppIcon,
  PenLine,
  Pin,
  Save,
  ScanText,
  Trash,
  X,
} from '../../components/icons';

/** Each action's icon, where its button draws one. */
const ICONS: Partial<Record<PageAction, AppIcon>> = {
  copy: Files,
  save: Save,
  markup: PenLine,
  text: ScanText,
  pin: Pin,
  unpin: X,
  delete: Trash,
};

/** The key the core lists for an action, if it lists one. */
export function keysOf(
  keys: readonly { key: string; action: CardAction }[],
  action: CardAction,
): string | undefined {
  return keys.find((one) => one.action === action)?.key;
}

/** The core's key names, as VoiceOver's list of keys spells them. */
const ariaKeys = (key: string) =>
  key === 'Esc'
    ? 'Escape'
    : [...key]
        .map((part) =>
          part === '⌘'
            ? 'Meta'
            : part === '⇧'
              ? 'Shift'
              : part === '⌥'
                ? 'Alt'
                : part === '⌃'
                  ? 'Control'
                  : part === '⌫'
                    ? 'Backspace'
                    : part,
        )
        .join('+');

/** A card's or a pin's menu, asked for by its More button: under the
 *  button where the press came from other than the pointer (VoiceOver, or
 *  a key), which clicks with no count; at the pointer for a click. */
export function menuAct(
  id: string,
  event: MouseEvent<HTMLElement>,
): Extract<ScreenAct, { do: 'menu' }> {
  if (event.detail !== 0) return { do: 'menu', id };
  const box = event.currentTarget.getBoundingClientRect();
  return {
    do: 'menu',
    id,
    at: { x: Math.max(0, box.left), y: Math.max(0, box.bottom) },
  };
}

/**
 * A button on a card or a pin. It isn't reached with Tab, which moves
 * between cards: the keys reach each action by its own key, and VoiceOver
 * reaches the button itself.
 */
export function ActionButton({
  title,
  label,
  keys,
  action,
  onPress,
  className = '',
  children,
}: {
  title: string;
  label: string;
  keys?: string;
  action?: PageAction;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  children?: ReactNode;
}) {
  const Icon = action ? ICONS[action] : undefined;
  return (
    <button
      type="button"
      tabIndex={-1}
      title={keys ? `${title} (${keys})` : title}
      aria-label={label}
      aria-keyshortcuts={keys ? ariaKeys(keys) : undefined}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={onPress}
      className={`flex size-launcher-card-button shrink-0 items-center justify-center rounded-launcher-card-button-css squircle bg-launcher-tint text-launcher-ink hover:bg-launcher-menu ${className}`}
    >
      {children ?? (Icon && <Icon aria-hidden size={14} />)}
    </button>
  );
}

/** What was just done, or why it couldn't be, over the picture. */
export function Note({ note }: { note: ScreenNote }) {
  return (
    <p
      role="status"
      className="absolute inset-0 flex items-center justify-center gap-1 bg-launcher-note px-3 text-center text-launcher-small text-launcher-ink"
    >
      {note.tone === 'error' && (
        <CircleAlert
          aria-hidden
          size={14}
          className="shrink-0 text-launcher-error"
        />
      )}
      {note.text}
    </p>
  );
}
