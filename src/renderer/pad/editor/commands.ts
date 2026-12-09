// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's own editing commands: moving a list item up or down past its
// neighbour, ticking a task, and folding a heading's section away. Each is
// a ProseMirror command on the editor's state alone, so the tests run them
// without a page.
import { Fragment, type Node, type ResolvedPos } from 'prosemirror-model';
import {
  type Command,
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

import { padSchema } from './schema';

const { list_item: listItem, heading } = padSchema.nodes;

/** The depth of the innermost list item around `$pos`, or null. */
function itemDepth($pos: ResolvedPos): number | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type === listItem) return depth;
  }
  return null;
}

/**
 * Moves the list item the cursor is in past its neighbour: up with
 * `dir` -1, down with 1. The item goes with what is nested in it, and the
 * cursor goes with the item. An item already first (or last) stays, and
 * the keys are left to anything else that wants them.
 */
export function moveListItem(dir: -1 | 1): Command {
  return (state, dispatch) => {
    const { $from, $to } = state.selection;
    const depth = itemDepth($from);
    if (depth === null) return false;
    // A selection that leaves the item moves nothing.
    if ($to.pos > $from.end(depth)) return false;
    const list = $from.node(depth - 1);
    const index = $from.index(depth - 1);
    const other = index + dir;
    if (other < 0 || other >= list.childCount) return false;
    if (!dispatch) return true;

    const item = list.child(index);
    const neighbour = list.child(other);
    const itemStart = $from.before(depth);
    const [first, second] = dir < 0 ? [neighbour, item] : [item, neighbour];
    const from = dir < 0 ? itemStart - neighbour.nodeSize : itemStart;
    const to = from + first.nodeSize + second.nodeSize;
    const tr = state.tr.replaceWith(
      from,
      to,
      Fragment.fromArray([second, first]),
    );
    // The item now starts where its neighbour did, or after it.
    const shift = dir < 0 ? -neighbour.nodeSize : neighbour.nodeSize;
    const selection = TextSelection.create(
      tr.doc,
      state.selection.anchor + shift,
      state.selection.head + shift,
    );
    dispatch(tr.setSelection(selection).scrollIntoView());
    return true;
  };
}

/**
 * Ticks the task the cursor is in, or unticks it. In a list item that
 * isn't a task, makes it one, unticked.
 */
export const toggleTask: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const depth = itemDepth($from);
  if (depth === null) return false;
  if (dispatch) {
    const item = $from.node(depth);
    const checked = item.attrs.checked === null ? false : !item.attrs.checked;
    dispatch(
      state.tr.setNodeMarkup($from.before(depth), undefined, {
        ...item.attrs,
        checked,
      }),
    );
  }
  return true;
};

/** Ticks or unticks the task whose item starts at `pos`: its box was
 *  pressed. */
export function setTaskAt(pos: number, checked: boolean): Command {
  return (state, dispatch) => {
    const item = state.doc.nodeAt(pos);
    if (item?.type !== listItem || item.attrs.checked === null) return false;
    dispatch?.(
      state.tr.setNodeMarkup(pos, undefined, { ...item.attrs, checked }),
    );
    return true;
  };
}

// Folding. A heading folds away what follows it up to the next heading as
// high or higher, as an outline does. What is folded is how the page is
// looked at, not what it says: it is never saved, and a page opens
// unfolded.

/** The headings folded, by where each starts. */
type Folds = readonly number[];

const foldKey = new PluginKey<Folds>('pad-folds');

/** Where a heading's section ends: the next heading as high or higher, or
 *  the end of the page. Headings are only ever at the top of a page. */
export function sectionEnd(doc: Node, headingPos: number): number {
  const level = doc.nodeAt(headingPos)?.attrs.level ?? 1;
  let end = doc.content.size;
  let found = false;
  doc.forEach((node, offset) => {
    if (found || offset <= headingPos) return;
    if (node.type === heading && node.attrs.level <= level) {
      end = offset;
      found = true;
    }
  });
  return end;
}

/** The top-level heading the cursor is in, by where it starts; null if it
 *  isn't in one. */
function headingAt(state: EditorState): number | null {
  const { $from } = state.selection;
  if ($from.depth < 1) return null;
  return $from.node(1).type === heading ? $from.before(1) : null;
}

const foldsOf = (state: EditorState): Folds => foldKey.getState(state) ?? [];

/** Folds the section under the heading the cursor is in, or unfolds it:
 *  `fold` says which; omitted, whichever it isn't. */
export function foldHeading(fold?: boolean): Command {
  return (state, dispatch) => {
    const at = headingAt(state);
    if (at === null) return false;
    const folded = foldsOf(state).includes(at);
    const want = fold ?? !folded;
    if (want === folded) return false;
    // An empty section has nothing to fold.
    if (
      want &&
      sectionEnd(state.doc, at) === at + state.doc.nodeAt(at)!.nodeSize
    ) {
      return false;
    }
    dispatch?.(state.tr.setMeta(foldKey, { pos: at, folded: want }));
    return true;
  };
}

/** Folds or unfolds the heading starting at `pos`: its arrow was pressed. */
export function setFoldAt(pos: number, folded: boolean): Command {
  return (state, dispatch) => {
    if (state.doc.nodeAt(pos)?.type !== heading) return false;
    dispatch?.(state.tr.setMeta(foldKey, { pos, folded }));
    return true;
  };
}

/** The headings folded in `state`, by where each starts. */
export const foldedHeadings = (state: EditorState): Folds => foldsOf(state);

/** Whether `pos` lies in a folded section: hidden from view. */
export function isFolded(state: EditorState, pos: number): boolean {
  return foldsOf(state).some((at) => {
    const after = at + state.doc.nodeAt(at)!.nodeSize;
    return pos >= after && pos < sectionEnd(state.doc, at);
  });
}

/** The folds after a change: each kept where its heading moved, unless
 *  its heading went or the cursor went into its section, which then opens
 *  so that nothing is typed out of sight. */
function nextFolds(folds: Folds, tr: Transaction, state: EditorState): Folds {
  const asked = tr.getMeta(foldKey) as
    | { pos: number; folded: boolean }
    | undefined;
  let next = folds
    .map((pos) => tr.mapping.mapResult(pos, 1))
    .filter(({ deleted }) => !deleted)
    .map(({ pos }) => pos)
    .filter((pos) => tr.doc.nodeAt(pos)?.type === heading);
  if (asked) {
    next = next.filter((pos) => pos !== asked.pos);
    if (asked.folded) next.push(asked.pos);
  }
  const head = state.selection.head;
  return [...new Set(next)].filter((pos) => {
    const after = pos + tr.doc.nodeAt(pos)!.nodeSize;
    return !(head >= after && head < sectionEnd(tr.doc, pos));
  });
}

/** Keeps the folds, and hides what each folds away. */
export const foldPlugin = new Plugin<Folds>({
  key: foldKey,
  state: {
    init: () => [],
    apply: (tr, folds, _old, state) => nextFolds(folds, tr, state),
  },
  props: {
    decorations(state) {
      const decorations: Decoration[] = [];
      for (const pos of foldsOf(state)) {
        const node = state.doc.nodeAt(pos)!;
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, { class: 'pad-folded' }),
        );
        const end = sectionEnd(state.doc, pos);
        state.doc.nodesBetween(pos + node.nodeSize, end, (child, at) => {
          decorations.push(
            Decoration.node(at, at + child.nodeSize, { class: 'hidden' }),
          );
          return false;
        });
      }
      return DecorationSet.create(state.doc, decorations);
    },
  },
});
