import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { keydownHandler } from 'prosemirror-keymap';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import {
  foldedHeadings,
  isFolded,
  sectionEnd,
} from '../../../renderer/pad/editor/commands';
import {
  fromMarkdown,
  toMarkdown,
} from '../../../renderer/pad/editor/markdown';
import { padKeys, padPlugins } from '../../../renderer/pad/editor/setup';

/** A page with the cursor just before `before`'s first appearance. */
function page(text: string, before: string): EditorState {
  const doc = fromMarkdown(text);
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText) return;
    const at = node.text!.indexOf(before);
    if (at >= 0) found = pos + at;
  });
  assert.ok(found >= 0, `“${before}” is in the page`);
  return EditorState.create({
    doc,
    plugins: padPlugins(),
    selection: TextSelection.create(doc, found),
  });
}

/** Whether ProseMirror takes Mod as ⌘ here, as it does on macOS; elsewhere
 *  it is Ctrl. The same test it makes. */
const MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|[oa]d)/.test(navigator.platform);

/** Keys pressed in an editor with Pad's keys: ⌘ is pressed as the Mod key
 *  ProseMirror takes on this machine. */
function editor(state: EditorState) {
  const view = {
    state,
    dispatch(tr: Parameters<EditorView['dispatch']>[0]) {
      view.state = view.state.apply(tr);
    },
  };
  const handle = keydownHandler(padKeys());
  return {
    press(
      key: string,
      mods: { mod?: boolean; alt?: boolean; shift?: boolean } = {},
    ): boolean {
      const event = {
        key,
        keyCode: 0,
        ctrlKey: !!mods.mod && !MAC,
        metaKey: !!mods.mod && MAC,
        altKey: !!mods.alt,
        shiftKey: !!mods.shift,
      } as KeyboardEvent;
      return handle(view as unknown as EditorView, event);
    },
    get state() {
      return view.state;
    },
    get text() {
      return toMarkdown(view.state.doc);
    },
    /** The words of the textblock the cursor is in. */
    get here() {
      return view.state.selection.$from.parent.textContent;
    },
  };
}

describe('moving a list item: ⌥⌘↑ and ⌥⌘↓', () => {
  const list = '- one\n- two\n- three';

  test('moves the item down past the next, with the cursor', () => {
    const pad = editor(page(list, 'two'));
    assert.equal(pad.press('ArrowDown', { mod: true, alt: true }), true);
    assert.equal(pad.text, '- one\n- three\n- two');
    assert.equal(pad.here, 'two');
  });

  test('moves the item up past the one before, and back', () => {
    const pad = editor(page(list, 'three'));
    pad.press('ArrowUp', { mod: true, alt: true });
    assert.equal(pad.text, '- one\n- three\n- two');
    pad.press('ArrowUp', { mod: true, alt: true });
    assert.equal(pad.text, '- three\n- one\n- two');
    assert.equal(pad.here, 'three');
    pad.press('ArrowDown', { mod: true, alt: true });
    pad.press('ArrowDown', { mod: true, alt: true });
    assert.equal(pad.text, list);
  });

  test('keeps the cursor where it was in the item’s words', () => {
    const pad = editor(page(list, 'wo'));
    pad.press('ArrowUp', { mod: true, alt: true });
    const { $from } = pad.state.selection;
    assert.equal($from.parent.textContent.slice($from.parentOffset), 'wo');
  });

  test('takes what is nested in the item with it', () => {
    const pad = editor(page('- a\n  - a1\n- b', 'a'));
    pad.press('ArrowDown', { mod: true, alt: true });
    assert.equal(pad.text, '- b\n- a\n  - a1');
  });

  test('a nested item moves among its own list only', () => {
    const pad = editor(page('- a\n  - a1\n  - a2\n- b', 'a2'));
    pad.press('ArrowUp', { mod: true, alt: true });
    assert.equal(pad.text, '- a\n  - a2\n  - a1\n- b');
    // First of its list: it stays.
    assert.equal(pad.press('ArrowUp', { mod: true, alt: true }), false);
    assert.equal(pad.text, '- a\n  - a2\n  - a1\n- b');
  });

  test('the first item can’t go up, nor the last down', () => {
    const first = editor(page(list, 'one'));
    assert.equal(first.press('ArrowUp', { mod: true, alt: true }), false);
    const last = editor(page(list, 'three'));
    assert.equal(last.press('ArrowDown', { mod: true, alt: true }), false);
    assert.equal(last.text, list);
  });

  test('outside a list, nothing moves', () => {
    const pad = editor(page('just words', 'words'));
    assert.equal(pad.press('ArrowDown', { mod: true, alt: true }), false);
  });

  test('tasks keep their ticks as they move', () => {
    const pad = editor(page('- [ ] a\n- [x] b', 'b'));
    pad.press('ArrowUp', { mod: true, alt: true });
    assert.equal(pad.text, '- [x] b\n- [ ] a');
  });
});

describe('tasks', () => {
  test('⌘↵ makes an item a task, ticks it, and unticks it', () => {
    const pad = editor(page('- buy milk', 'milk'));
    pad.press('Enter', { mod: true });
    assert.equal(pad.text, '- [ ] buy milk');
    pad.press('Enter', { mod: true });
    assert.equal(pad.text, '- [x] buy milk');
    pad.press('Enter', { mod: true });
    assert.equal(pad.text, '- [ ] buy milk');
  });

  test('⌘↵ outside a list does nothing', () => {
    const pad = editor(page('words', 'words'));
    assert.equal(pad.press('Enter', { mod: true }), false);
  });

  test('↵ after a task starts another, unticked', () => {
    const state = page('- [x] first', 'first');
    const end = TextSelection.create(
      state.doc,
      state.selection.from + 'first'.length,
    );
    const pad = editor(state.apply(state.tr.setSelection(end)));
    pad.press('Enter');
    assert.equal(pad.text, '- [x] first\n- [ ]');
  });

  test('↵ after a plain item starts a plain one', () => {
    const state = page('- first', 'first');
    const end = TextSelection.create(state.doc, state.selection.from + 5);
    const pad = editor(state.apply(state.tr.setSelection(end)));
    pad.press('Enter');
    const list = pad.state.doc.firstChild!;
    assert.equal(list.childCount, 2);
    assert.equal(list.child(1).attrs.checked, null);
  });

  test('⌫ at the start of a task’s words takes the box away first', () => {
    const pad = editor(page('- [ ] call', 'call'));
    assert.equal(pad.press('Backspace'), true);
    assert.equal(pad.text, '- call');
  });

  test('⌫ in the middle of a task’s words is ordinary', () => {
    const state = page('- [ ] call', 'all');
    const pad = editor(state);
    assert.equal(pad.press('Backspace'), false);
  });
});

describe('folding a heading: ⌥⌘[ and ⌥⌘]', () => {
  const outline = [
    '# Trip',
    'intro',
    '## Tickets',
    'booked',
    '## Bags',
    'packed',
    '# Home',
    'after',
  ].join('\n\n');

  const posOf = (state: EditorState, words: string) => {
    let found = -1;
    state.doc.forEach((node, offset) => {
      if (found < 0 && node.textContent === words) found = offset;
    });
    return found;
  };

  test('a section runs to the next heading as high or higher', () => {
    const state = page(outline, 'Trip');
    const trip = posOf(state, 'Trip');
    assert.equal(sectionEnd(state.doc, trip), posOf(state, 'Home'));
    const tickets = posOf(state, 'Tickets');
    assert.equal(sectionEnd(state.doc, tickets), posOf(state, 'Bags'));
    const home = posOf(state, 'Home');
    assert.equal(sectionEnd(state.doc, home), state.doc.content.size);
  });

  test('folds the section under the heading the cursor is in, and unfolds it', () => {
    const pad = editor(page(outline, 'Trip'));
    assert.equal(pad.press('[', { mod: true, alt: true }), true);
    const trip = posOf(pad.state, 'Trip');
    assert.deepEqual(foldedHeadings(pad.state), [trip]);
    assert.equal(isFolded(pad.state, posOf(pad.state, 'Bags')), true);
    assert.equal(isFolded(pad.state, posOf(pad.state, 'Home')), false);
    // Folding is how the page is looked at: what it says is the same.
    assert.equal(pad.text, outline);
    assert.equal(pad.press(']', { mod: true, alt: true }), true);
    assert.deepEqual(foldedHeadings(pad.state), []);
  });

  test('outside a heading, or with nothing under it, nothing folds', () => {
    assert.equal(
      editor(page(outline, 'intro')).press('[', { mod: true, alt: true }),
      false,
    );
    assert.equal(
      editor(page('# Alone', 'Alone')).press('[', { mod: true, alt: true }),
      false,
    );
  });

  test('a fold moves with its heading as the page changes above it', () => {
    const pad = editor(page(outline, 'Tickets'));
    pad.press('[', { mod: true, alt: true });
    const view = pad.state;
    const next = view.apply(view.tr.insertText('New words. ', 1));
    assert.deepEqual(foldedHeadings(next), [posOf(next, 'Tickets')]);
  });

  test('the cursor going into a folded section opens it', () => {
    const pad = editor(page(outline, 'Tickets'));
    pad.press('[', { mod: true, alt: true });
    const state = pad.state;
    const inside = posOf(state, 'booked') + 1;
    const next = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, inside)),
    );
    assert.deepEqual(foldedHeadings(next), []);
  });

  test('a fold goes with its heading when the heading goes', () => {
    const pad = editor(page(outline, 'Tickets'));
    pad.press('[', { mod: true, alt: true });
    const state = pad.state;
    const at = posOf(state, 'Tickets');
    const next = state.apply(
      state.tr.delete(at, at + state.doc.nodeAt(at)!.nodeSize),
    );
    assert.deepEqual(foldedHeadings(next), []);
  });
});

describe('the other keys', () => {
  test('⌥⌘1 makes a heading and ⌥⌘0 a paragraph again', () => {
    const pad = editor(page('words', 'words'));
    pad.press('2', { mod: true, alt: true });
    assert.equal(pad.text, '## words');
    pad.press('0', { mod: true, alt: true });
    assert.equal(pad.text, 'words');
  });

  test('⌘B marks the selection strong, and ⌘Z undoes it', () => {
    const state = page('make bold', 'bold');
    const from = state.selection.from;
    const pad = editor(
      state.apply(
        state.tr.setSelection(TextSelection.create(state.doc, from, from + 4)),
      ),
    );
    pad.press('b', { mod: true });
    assert.equal(pad.text, 'make **bold**');
    pad.press('z', { mod: true });
    assert.equal(pad.text, 'make bold');
  });

  test('⇧↵ breaks the line, but not in code', () => {
    const pad = editor(page('one two', 'two'));
    pad.press('Enter', { shift: true });
    assert.equal(pad.text, 'one \\\ntwo');
    const code = editor(page('```\nlet a;\n```', 'a;'));
    assert.equal(code.press('Enter', { shift: true }), false);
  });

  test('⇥ indents a list item under the one before', () => {
    const pad = editor(page('- a\n- b', 'b'));
    pad.press('Tab');
    assert.equal(pad.text, '- a\n  - b');
    pad.press('Tab', { shift: true });
    assert.equal(pad.text, '- a\n- b');
  });
});
