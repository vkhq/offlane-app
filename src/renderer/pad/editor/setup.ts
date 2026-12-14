// SPDX-License-Identifier: GPL-3.0-or-later
// The editor's keys and the Markdown typed as shortcuts (`# `, `- `, `> `,
// `[ ] `, three backticks), with undo and the outline's folds. On a Mac,
// Mod is ⌘: ⌥⌘↑ and ⌥⌘↓ move a list item, ⌘↵ ticks a task, ⌥⌘[ and ⌥⌘]
// fold and unfold a heading's section, ⌥⌘1 to ⌥⌘6 make a heading.
import {
  baseKeymap,
  chainCommands,
  setBlockType,
  toggleMark,
} from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType } from 'prosemirror-model';
import {
  liftListItem,
  sinkListItem,
  splitListItem,
} from 'prosemirror-schema-list';
import { type Command, type Plugin, TextSelection } from 'prosemirror-state';
import { findWrapping } from 'prosemirror-transform';

import { foldHeading, foldPlugin, moveListItem, toggleTask } from './commands';
import { padSchema } from './schema';

const { nodes, marks } = padSchema;

/** Text made literal in a regular expression, inside a character class
 *  too: every character with a meaning there, the backslash first among
 *  them, is escaped. */
export const escapeRegExp = (text: string) =>
  text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

/**
 * What a mark typed as Markdown is found by: the opening mark, words that
 * neither start nor end with a space nor hold the mark's first character,
 * and the closing mark at the end. A mark doubled (`**`) is never read as a
 * single one.
 */
export function markPattern(open: string, close: string): RegExp {
  const char = escapeRegExp(open[0]);
  return new RegExp(
    `(?:^|[^${char}])${escapeRegExp(open)}([^${char}\\s](?:[^${char}]*[^${char}\\s])?)${escapeRegExp(close)}$`,
  );
}

/**
 * A mark typed as Markdown: `**strong**`, `*em*`, `` `code` ``. As the
 * closing mark is typed, the marks go and the words between them take the
 * mark.
 */
function markRule(open: string, close: string, type: MarkType): InputRule {
  const pattern = markPattern(open, close);
  return new InputRule(pattern, (state, match, start, end) => {
    const [whole, words] = match;
    const openStart =
      start + whole.length - close.length - words.length - open.length;
    const wordsStart = openStart + open.length;
    // The closing mark's last character is the one being typed, so isn't
    // in the page yet.
    return state.tr
      .delete(wordsStart + words.length, end)
      .delete(openStart, wordsStart)
      .addMark(openStart, openStart + words.length, type.create())
      .removeStoredMark(type);
  });
}

/** `[ ] ` or `[x] ` at the start of a line makes it a task: the item it is
 *  in, or a new list with one item. */
const taskRule = new InputRule(
  /^\[([ xX])?\]\s$/,
  (state, match, start, end) => {
    const checked = (match[1] ?? ' ') !== ' ';
    const tr = state.tr.delete(start, end);
    const $at = tr.doc.resolve(start);
    const inItem =
      $at.depth >= 2 &&
      $at.node(-1).type === nodes.list_item &&
      $at.index(-1) === 0;
    if (inItem) {
      return tr.setNodeMarkup($at.before(-1), undefined, {
        ...$at.node(-1).attrs,
        checked,
      });
    }
    const range = $at.blockRange();
    const wrapping = range && findWrapping(range, nodes.bullet_list);
    if (!range || !wrapping) return null;
    tr.wrap(range, wrapping);
    const $item = tr.doc.resolve(tr.mapping.map(start));
    for (let depth = $item.depth; depth > 0; depth--) {
      if ($item.node(depth).type === nodes.list_item) {
        tr.setNodeMarkup($item.before(depth), undefined, { checked });
        break;
      }
    }
    return tr;
  },
);

/** Three dashes (or stars, or underscores) alone on a line: a rule
 *  across the page, with a new line under it. */
const ruleLine = new InputRule(
  /^(?:---|\*\*\*|___)$/,
  (state, _match, start, end) => {
    const $start = state.doc.resolve(start);
    if ($start.depth !== 1 || $start.parent.type !== nodes.paragraph) {
      return null;
    }
    if ($start.parent.content.size !== end - start) return null;
    const block = $start.before();
    const tr = state.tr.replaceWith(block, $start.after(), [
      nodes.horizontal_rule.create(),
      nodes.paragraph.create(),
    ]);
    return tr.setSelection(TextSelection.create(tr.doc, block + 2));
  },
);

/** The Markdown that becomes what it means as it is typed. */
export function padInputRules(): Plugin {
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (match) => ({
        level: match[1].length,
      })),
      wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
      wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
      wrappingInputRule(
        /^(\d+)\.\s$/,
        nodes.ordered_list,
        (match) => ({ order: Number(match[1]) }),
        (match, node) =>
          node.childCount + node.attrs.order === Number(match[1]),
      ),
      textblockTypeInputRule(/^```([\w+-]*)\s$/, nodes.code_block, (match) => ({
        params: match[1],
      })),
      taskRule,
      ruleLine,
      markRule('**', '**', marks.strong),
      markRule('*', '*', marks.em),
      markRule('`', '`', marks.code),
    ],
  });
}

/** Enter in a list: a new item after a task is a task too, unticked; an
 *  empty item ends the list, as splitListItem does. */
const newItem: Command = (state, dispatch) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type === nodes.list_item) {
      const checked = node.attrs.checked === null ? null : false;
      return splitListItem(nodes.list_item, { checked })(state, dispatch);
    }
  }
  return false;
};

/** Backspace at the very start of a task's words: it stops being a task
 *  first, before it stops being a list item. */
const untask: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0 || $from.depth < 2) return false;
  const item = $from.node(-1);
  if (item.type !== nodes.list_item || item.attrs.checked === null) {
    return false;
  }
  if ($from.index(-1) !== 0) return false;
  dispatch?.(
    state.tr.setNodeMarkup($from.before(-1), undefined, {
      ...item.attrs,
      checked: null,
    }),
  );
  return true;
};

/** Shift-Enter: a new line in the same paragraph. */
const lineBreak: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.spec.code) return false;
  dispatch?.(
    state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView(),
  );
  return true;
};

/** Tab in code puts in two spaces; elsewhere it is the list's. */
const codeTab: Command = (state, dispatch) => {
  if (!state.selection.$from.parent.type.spec.code) return false;
  dispatch?.(state.tr.insertText('  ').scrollIntoView());
  return true;
};

const headings: Record<string, Command> = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((level) => [
    `Mod-Alt-${level}`,
    setBlockType(nodes.heading, { level }),
  ]),
);

/** The editor's own keys, ahead of ProseMirror's basic ones. */
export const padKeys = (): Record<string, Command> => ({
  'Mod-z': chainCommands(undoInputRule, undo),
  'Shift-Mod-z': redo,
  'Mod-y': redo,
  'Mod-b': toggleMark(marks.strong),
  'Mod-i': toggleMark(marks.em),
  'Mod-e': toggleMark(marks.code),
  'Shift-Enter': lineBreak,
  Enter: newItem,
  Backspace: untask,
  Tab: chainCommands(codeTab, sinkListItem(nodes.list_item)),
  'Shift-Tab': liftListItem(nodes.list_item),
  'Mod-]': sinkListItem(nodes.list_item),
  'Mod-[': liftListItem(nodes.list_item),
  'Mod-Alt-ArrowUp': moveListItem(-1),
  'Mod-Alt-ArrowDown': moveListItem(1),
  'Mod-Enter': toggleTask,
  'Mod-Alt-[': foldHeading(true),
  'Mod-Alt-]': foldHeading(false),
  'Mod-Alt-0': setBlockType(nodes.paragraph),
  ...headings,
});

/** Every plugin the editor runs, in the order they take keys. */
export const padPlugins = (): Plugin[] => [
  padInputRules(),
  keymap(padKeys()),
  keymap(baseKeymap),
  history(),
  foldPlugin,
];
