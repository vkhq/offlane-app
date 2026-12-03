// A page's right-click menu: the app's own native menu, as tabs have, so
// it looks and behaves as every Mac menu does. A right-click on a page
// that isn't chosen chooses it alone first, as in the Finder; the menu
// then acts on what is chosen.

import { type RefObject, useLayoutEffect, useRef } from 'react';

import type { Board } from 'offlane-core/shared/pdf/board';
import {
  type BoardEdit,
  menuAction,
  pageMenu,
} from '../../../shared/pdf/boardMenu';
import type { BoardKeyAction } from '../../../shared/pdf/boardKeys';
import { click, targetsOf } from '../../../shared/pdf/select';

export function usePageMenu({
  board,
  edits,
  canLook,
  onBoard,
  onAction,
  onMoveTo,
}: {
  board: RefObject<Board>;
  edits: ReadonlySet<BoardEdit>;
  canLook: boolean;
  onBoard: (board: Board) => void;
  onAction: (action: BoardKeyAction) => void;
  /** Move To… was chosen for these pages. */
  onMoveTo: (keys: string[]) => void;
}) {
  const latest = useRef({ edits, canLook, onBoard, onAction, onMoveTo });
  useLayoutEffect(() => {
    latest.current = { edits, canLook, onBoard, onAction, onMoveTo };
  });

  /** Shows the menu for a right-click on the page `key`. */
  return (key: string) => {
    const { edits: allowedEdits, canLook: looks } = latest.current;
    const before = board.current;
    const chosen = before.selected.includes(key)
      ? { ...before, focus: key }
      : click(before, key, { meta: false, shift: false });
    if (chosen !== before) latest.current.onBoard(chosen);
    const targets = targetsOf(chosen);
    const lines = pageMenu(chosen, targets, allowedEdits, looks);
    if (lines.length === 0) return;
    // Only the app has native menus; the bench and a plain browser have no
    // bridge, and show none.
    window.app
      ?.contextMenu(lines)
      .then((choice) => {
        // The Board may have changed while the menu was open; the choice
        // acts on it as it is now.
        if (choice === 'move-to') {
          const now = new Set(board.current.pages.map(({ key }) => key));
          const keys = targets.filter((key) => now.has(key));
          if (keys.length > 0) latest.current.onMoveTo(keys);
          return;
        }
        const action = menuAction(choice, board.current, targets);
        if (action) latest.current.onAction(action);
      })
      .catch((error: unknown) =>
        console.warn('The page’s menu could not be shown:', error),
      );
  };
}
