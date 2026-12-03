import type { DragEvent, KeyboardEvent } from 'react';

import type { ResultRef } from 'offlane-core/shared/results';

/** Main has said why it couldn't be done: a card has nowhere to. */
const failed = (error: unknown) => console.error('[results] not done:', error);

export const copyResult = (result: ResultRef) =>
  void window.results.copy(result).catch(failed);

export const trashResult = (result: ResultRef) =>
  void window.results.trash(result).catch(failed);

/** What makes part of a card drag its result's files out; nothing until it
 *  has any. */
export const dragProps = (result: ResultRef | undefined) =>
  result
    ? {
        draggable: true,
        onDragStart: (event: DragEvent) => {
          // A drag of the files themselves, which main begins.
          event.preventDefault();
          void window.results.drag(result).catch(failed);
        },
      }
    : {};

/** ⌘C with a card focused copies its result, unless text is selected. */
export function copyKey(event: KeyboardEvent, result: ResultRef | undefined) {
  if (
    !result ||
    event.key.toLowerCase() !== 'c' ||
    !(event.metaKey || event.ctrlKey) ||
    event.shiftKey ||
    event.altKey ||
    event.repeat ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    !(window.getSelection()?.isCollapsed ?? true)
  ) {
    return;
  }
  event.preventDefault();
  copyResult(result);
}
