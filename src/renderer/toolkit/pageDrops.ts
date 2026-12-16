// What a tool page does with a drop or a ⌘V anywhere on it, and how what it
// is given joins what it has. Plain logic, no React, so the unit tests load
// it; usePageInput.ts wires it to the page.
import { splitByKind } from '../../shared/acceptFiles';
import type { FileKind } from 'offlane-core/shared/fileKinds';

/** The drag of a row being put in order, told apart from a file drop. */
export const ROW_DRAG = 'application/x-offlane-row';

/**
 * What the page does with a drag that reaches it: takes the files (`take`),
 * refuses them without letting the window open them (`refuse`), as while a
 * dialog or menu is over the page, or leaves it be (`leave`): text and
 * links dragged into a field, a row put in order.
 */
export function dropAction({
  types,
  overlay,
}: {
  /** The drag's data types (DataTransfer.types). */
  types: readonly string[];
  /** A dialog, menu or the player is over the page. */
  overlay: boolean;
}): 'take' | 'refuse' | 'leave' {
  if (!types.includes('Files') || types.includes(ROW_DRAG)) return 'leave';
  return overlay ? 'refuse' : 'take';
}

/**
 * Whether ⌘V is the page's: not in a field, which pastes text, nor under a
 * dialog or menu, nor taken by something on the page already.
 */
export const pasteIsPage = ({
  textField,
  overlay,
  defaultPrevented,
}: {
  textField: boolean;
  overlay: boolean;
  defaultPrevented: boolean;
}) => !textField && !overlay && !defaultPrevented;

/**
 * What a page does with files it is given: adds them, or, once what it
 * has is a record of a run (`locked`), being started, or open in its
 * editor, offers to start a new one with them, so nothing already there is
 * replaced. A page that takes no files does nothing with them.
 */
export function pageTakes({
  files,
  locked,
  busy,
  editing,
}: {
  /** It takes files (its input is a drop zone). */
  files: boolean;
  locked: boolean;
  busy: boolean;
  editing: boolean;
}): 'add' | 'offer' | 'none' {
  if (!files) return 'none';
  return locked || busy || editing ? 'offer' : 'add';
}

/**
 * `given` added to `current`, as the drop zone adds them: those of a kind
 * the tool doesn't take (`accepts`), or without one of the `extensions` it
 * lists, refused; with `single`, the first one
 * taken in place of what there was. `next` is null when nothing was added.
 */
export function addItems<T>(
  current: readonly T[],
  given: readonly T[],
  {
    single = false,
    accepts,
    extensions,
    nameOf,
  }: {
    single?: boolean;
    accepts?: readonly FileKind[];
    extensions?: readonly string[];
    nameOf: (item: T) => string | null;
  },
): { next: T[] | null; refused: T[]; added: number } {
  const { accepted, refused } = accepts
    ? splitByKind(given, nameOf, accepts, extensions)
    : { accepted: [...given], refused: [] };
  if (accepted.length === 0) return { next: null, refused, added: 0 };
  return {
    next: single ? accepted.slice(0, 1) : [...current, ...accepted],
    refused,
    added: single ? 1 : accepted.length,
  };
}
