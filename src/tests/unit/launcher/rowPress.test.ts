// Clicking the launcher's rows and cells: resting the pointer on one does
// nothing, a click selects it as the arrow keys would, and a double click
// does what ↵ does, once, as does a press through accessibility. ⌘-click
// still ticks a file. The rows are drawn as the page draws them, and their
// own handlers are called with the events a browser would send.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';

import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import type { GridCell } from 'offlane-core/shared/launcher/views';
import {
  buttonKey,
  byPointer,
  keepsKeysOnPress,
  rowPress,
} from '../../../shared/launcher/rowPress';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { Cells } =
  require('../../../renderer/launcher/views/GridView') as typeof import('../../../renderer/launcher/views/GridView');
const { pressStart } =
  require('../../../renderer/launcher/pressStart') as typeof import('../../../renderer/launcher/pressStart');

describe('what a click does', () => {
  const click = (count: number, command = false) => ({ count, command });

  test('a click selects, a double click runs, and more clicks do nothing', () => {
    assert.equal(rowPress(click(1), false), 'select');
    assert.equal(rowPress(click(2), false), 'run');
    assert.equal(rowPress(click(3), false), 'none');
    assert.equal(rowPress(click(4), false), 'none');
  });

  test('a press a pointer didn’t make runs the row, whatever it counts', () => {
    // A press through accessibility counted as a click still runs.
    assert.equal(
      rowPress({ count: 1, command: false, pointer: false }, false),
      'run',
    );
    assert.equal(
      rowPress({ count: 0, command: false, pointer: false }, false),
      'run',
    );
    // A pointer's clicks are as before.
    assert.equal(
      rowPress({ count: 1, command: false, pointer: true }, false),
      'select',
    );
    assert.equal(
      rowPress({ count: 2, command: false, pointer: true }, false),
      'run',
    );
    // With ⌘, still never a run.
    assert.equal(
      rowPress({ count: 1, command: true, pointer: false }, false),
      'select',
    );
  });

  test('a click whose press counted no click came from accessibility', () => {
    // Sent as a mouse's click: only the press before it tells it apart.
    assert.equal(
      byPointer({ detail: 1, pointerType: 'mouse', pressed: 0 }),
      false,
    );
    assert.equal(byPointer({ detail: 1, pressed: 0 }), false);
    // A mouse's press counts its click.
    assert.equal(
      byPointer({ detail: 1, pointerType: 'mouse', pressed: 1 }),
      true,
    );
    assert.equal(
      byPointer({ detail: 2, pointerType: 'mouse', pressed: 2 }),
      true,
    );
    // With no press seen, as before.
    assert.equal(
      byPointer({ detail: 1, pointerType: 'mouse', pressed: null }),
      true,
    );
    assert.equal(byPointer({ detail: 0 }), false);
  });

  test('a click says whether a pointer made it', () => {
    assert.equal(byPointer({ detail: 1, pointerType: 'mouse' }), true);
    assert.equal(byPointer({ detail: 1, pointerType: 'pen' }), true);
    // Pressed through accessibility, or with a key: no pointer named.
    assert.equal(byPointer({ detail: 0, pointerType: '' }), false);
    assert.equal(byPointer({ detail: 1, pointerType: '' }), false);
    // Not said: by its count.
    assert.equal(byPointer({ detail: 0 }), false);
    assert.equal(byPointer({ detail: 1 }), true);
  });

  test('a press no pointer made runs the row, as ↵ on it would', () => {
    // Pressed through accessibility, the browser counts no click.
    assert.equal(rowPress(click(0), false), 'run');
    assert.equal(rowPress(click(0), true), 'run');
    // With ⌘, it is neither a tick nor a run.
    assert.equal(rowPress(click(0, true), true), 'none');
    assert.equal(rowPress(click(0, true), false), 'none');
  });

  test('⌘-click ticks a file, and ⌘ with a double click adds nothing', () => {
    assert.equal(rowPress(click(1, true), true), 'tick');
    assert.equal(rowPress(click(2, true), true), 'none');
    assert.equal(rowPress(click(3, true), true), 'none');
  });

  test('⌘-click on a row that is no file selects it, and never runs it', () => {
    assert.equal(rowPress(click(1, true), false), 'select');
    assert.equal(rowPress(click(2, true), false), 'none');
  });

  test('a press keeps the keys in the field unless the row drags out', () => {
    assert.equal(keepsKeysOnPress(false), true);
    assert.equal(keepsKeysOnPress(true), false);
  });

  test('on a row’s button, ↵ or Space alone runs it, and any other key is the field’s', () => {
    const key = (name: string, held: Partial<Record<string, boolean>> = {}) =>
      buttonKey({
        key: name,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        ...held,
      });
    assert.equal(key('Enter'), 'run');
    assert.equal(key(' '), 'run');
    for (const name of ['c', 'ArrowDown', 'ArrowUp', 'Tab', 'Escape']) {
      assert.equal(key(name), 'field', name);
    }
    assert.equal(key('1', { metaKey: true }), 'field');
    assert.equal(key('Enter', { metaKey: true }), 'field');
    assert.equal(key('Enter', { shiftKey: true }), 'field');
    assert.equal(key(' ', { altKey: true }), 'field');
  });
});

/** The handlers a row was drawn with. */
type Handlers = Record<string, ((event: object) => void) | undefined>;

/** Every element in a tree with the given role, by its props. */
function withRole(node: ReactNode, role: string, found: Handlers[] = []) {
  if (Array.isArray(node)) {
    for (const one of node) withRole(one, role, found);
  } else if (isValidElement<Record<string, unknown>>(node)) {
    if (node.props.role === role) found.push(node.props as Handlers);
    withRole(node.props.children as ReactNode, role, found);
  }
  return found;
}

/** Every button in a tree, by its props. */
function buttons(node: ReactNode, found: Handlers[] = []) {
  if (Array.isArray(node)) {
    for (const one of node) buttons(one, found);
  } else if (isValidElement<Record<string, unknown>>(node)) {
    if (node.type === 'button') found.push(node.props as Handlers);
    buttons(node.props.children as ReactNode, found);
  }
  return found;
}

/** Draws a component as the page would, and gives what it drew: its own
 *  elements, before any child component is drawn. */
function drawnBy<P extends object>(draw: (props: P) => ReactNode, props: P) {
  let tree: ReactNode = null;
  const Probe = () => {
    tree = draw(props);
    return tree;
  };
  renderToStaticMarkup(createElement(Probe));
  return tree as ReactNode;
}

/** The row or cell pressed, as a click names it: each press here is on
 *  the one clicked. */
const PRESSED = { contains: (node: unknown) => node === PRESSED };

/** A click as the browser sends it: the count of clicks in a run, ⌘, and
 *  whether the press was cancelled. */
function mouse(detail: number, metaKey = false) {
  const event = {
    detail,
    metaKey,
    currentTarget: PRESSED,
    cancelled: false,
    preventDefault() {
      event.cancelled = true;
    },
  };
  return event;
}

const row = (id: string, more: Partial<LauncherItem> = {}): LauncherItem => ({
  id,
  title: id,
  source: 'snippet',
  actions: ['open'],
  ...more,
});

/** A file found, which can be ticked and dragged out. */
const fileRow = (id: string) =>
  row(id, { source: 'file', kind: 'file', subtitle: '~/Desktop' });

/** What the list was asked to do, in order. */
function list(items: LauncherItem[], selected = 0) {
  const done: string[] = [];
  const props = {
    sections: [{ heading: 'Results', items }],
    selected,
    onSelect: (index: number) => done.push(`select ${index}`),
    onRun: (item: LauncherItem) => done.push(`run ${item.id}`),
    onToggle: (item: LauncherItem) => done.push(`tick ${item.id}`),
  };
  const tree = drawnBy(ResultList, props);
  const rows = withRole(tree, 'option');
  return { rows, done, buttons: buttons(tree) };
}

/** The clicks of a double click, as the browser sends them: a press and a
 *  click for each. Gives whether each press was cancelled. */
function doubleClick(handlers: Handlers, metaKey = false) {
  const cancelled: boolean[] = [];
  for (const detail of [1, 2]) {
    const press = mouse(detail, metaKey);
    // Heard by the page's window first, as where the run of clicks began.
    pressStart.down(PRESSED, detail);
    handlers.onMouseDown?.(press);
    cancelled.push(press.cancelled);
    handlers.onClick?.(mouse(detail, metaKey));
  }
  return cancelled;
}

/** A press through accessibility, as Chromium sends it (seen with a real
 *  accessibility press): a press and a release that count no click, then
 *  a click that names the mouse and counts one, as a mouse's would. */
function accessibilityPress(handlers: Handlers) {
  handlers.onMouseDown?.(mouse(0));
  handlers.onClick?.({ ...mouse(1), nativeEvent: { pointerType: 'mouse' } });
}

/** A mouse's single click: its press counts its click, as the click does. */
function mouseClick(handlers: Handlers) {
  handlers.onMouseDown?.(mouse(1));
  handlers.onClick?.({ ...mouse(1), nativeEvent: { pointerType: 'mouse' } });
}

/** The page's search field, and which element has the keys: a file row
 *  that drags out asks, and gives them back to the field. The keys sent to
 *  it are kept, and those it handles are given here. */
class FakeElement {
  given = 0;
  isConnected = true;
  keys: string[] = [];
  handles = new Set<string>();
  focus() {
    this.given++;
    page.focused = this;
  }
  dispatchEvent(event: { type: string; key: string }) {
    this.keys.push(`${event.type} ${event.key}`);
    return !this.handles.has(event.key);
  }
}

/** A key pressed on a row's button, as the browser sends it. */
function keyDown(key: string, more: { repeat?: boolean } = {}) {
  const event = {
    key,
    code: '',
    location: 0,
    repeat: more.repeat ?? false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    cancelled: false,
    stopped: false,
    preventDefault() {
      event.cancelled = true;
    },
    stopPropagation() {
      event.stopped = true;
    },
    nativeEvent: undefined as unknown,
  };
  event.nativeEvent = event;
  return event;
}

/** The browser's key event, as much of it as a key passed on needs. */
class FakeKeyboardEvent {
  constructor(
    readonly type: string,
    readonly init: { key: string },
  ) {}
  get key() {
    return this.init.key;
  }
}
const page = { field: new FakeElement(), focused: null as FakeElement | null };

describe('the result list', () => {
  const globals = globalThis as Record<string, unknown>;
  before(() => {
    page.focused = page.field;
    globals.HTMLElement = FakeElement;
    globals.KeyboardEvent = FakeKeyboardEvent;
    globals.document = {
      get activeElement() {
        return page.focused;
      },
      // The search field, found as what drives the list.
      querySelector: (selector: string) =>
        selector === '[aria-controls="launcher-results"]' ? page.field : null,
    };
  });
  after(() => {
    delete globals.HTMLElement;
    delete globals.KeyboardEvent;
    delete globals.document;
  });

  test('the pointer resting on or moving over a row does nothing', () => {
    const { rows } = list([row('a'), row('b')]);
    assert.equal(rows.length, 2);
    for (const handlers of rows) {
      assert.equal(handlers.onMouseMove, undefined);
      assert.equal(handlers.onMouseEnter, undefined);
      assert.equal(handlers.onMouseOver, undefined);
      assert.equal(handlers.onPointerMove, undefined);
      assert.equal(handlers.onPointerEnter, undefined);
    }
  });

  test('a click selects the row without running it', () => {
    const { rows, done } = list([row('a'), row('b')]);
    rows[1].onClick?.(mouse(1));
    assert.deepEqual(done, ['select 1']);
  });

  test('a double click selects, then runs once', () => {
    const { rows, done } = list([row('a'), row('b')]);
    doubleClick(rows[1]);
    assert.deepEqual(done, ['select 1', 'run b']);
  });

  test('a press on the row’s button that names no pointer runs the row, even counted as a click', () => {
    const { rows, done } = list([row('a'), row('b')]);
    rows[1].onClick?.({ ...mouse(1), nativeEvent: { pointerType: '' } });
    assert.deepEqual(done, ['run b']);
  });

  test('a press through accessibility, sent as a mouse’s click, runs the row pressed', () => {
    const capture = row('command:capture-window', {
      source: 'command',
      actions: ['run'],
    });
    const { rows, done } = list(
      [capture, row('command:offlane-folder-settings')],
      1,
    );
    accessibilityPress(rows[0]);
    assert.deepEqual(done, ['run command:capture-window']);
    // A held file's tool row too.
    const held = list([row('held:a', { source: 'held', does: 'run' })]);
    accessibilityPress(held.rows[0]);
    assert.deepEqual(held.done, ['run held:a']);
  });

  test('a mouse’s click after a press through accessibility only selects', () => {
    const { rows, done } = list([row('a'), row('b')]);
    accessibilityPress(rows[0]);
    mouseClick(rows[1]);
    assert.deepEqual(done, ['run a', 'select 1']);
  });

  test('a mouse click names its pointer and only selects', () => {
    const { rows, done } = list([row('a'), row('b')]);
    rows[1].onClick?.({ ...mouse(1), nativeEvent: { pointerType: 'mouse' } });
    assert.deepEqual(done, ['select 1']);
  });

  test('a press through accessibility runs the row pressed, not the one selected', () => {
    // The empty launcher selects a row that only opens something; a
    // capture above it, pressed with VoiceOver, is what runs.
    const capture = row('command:capture-window', {
      source: 'command',
      actions: ['run'],
    });
    const { rows, done } = list(
      [capture, row('command:offlane-folder-settings')],
      1,
    );
    rows[0].onMouseDown?.(mouse(0));
    rows[0].onClick?.(mouse(0));
    assert.deepEqual(done, ['run command:capture-window']);
  });

  test('a press through accessibility runs a file, and never ticks it', () => {
    const { rows, done } = list([fileRow('file:a')]);
    rows[0].onClick?.(mouse(0));
    assert.deepEqual(done, ['run file:a']);
  });

  test('a row that asks before running asks once on a double click', () => {
    const { rows, done } = list([row('a', { confirm: true })]);
    doubleClick(rows[0]);
    rows[0].onClick?.(mouse(3));
    assert.deepEqual(done, ['select 0', 'run a']);
  });

  test('a row that runs a tool runs once on a double click', () => {
    const { rows, done } = list([row('a', { source: 'held', does: 'run' })]);
    doubleClick(rows[0]);
    rows[0].onClick?.(mouse(3));
    assert.deepEqual(done, ['select 0', 'run a']);
  });

  test('the calculator answer is clicked like any row', () => {
    const { rows, done } = list([row('a'), row('calc:answer')]);
    doubleClick(rows[1]);
    assert.deepEqual(done, ['select 1', 'run calc:answer']);
  });

  test('⌘-click ticks a file, and ⌘-double-click does no more', () => {
    const { rows, done } = list([fileRow('one'), fileRow('two')]);
    rows[1].onMouseDown?.(mouse(1, true));
    rows[1].onClick?.(mouse(1, true));
    assert.deepEqual(done, ['tick two']);
    rows[0].onMouseDown?.(mouse(1, true));
    rows[0].onClick?.(mouse(1, true));
    rows[0].onMouseDown?.(mouse(2, true));
    rows[0].onClick?.(mouse(2, true));
    assert.deepEqual(done, ['tick two', 'tick one']);
  });

  test('a press keeps the keys in the search field', () => {
    const { rows } = list([row('a')]);
    assert.deepEqual(doubleClick(rows[0]), [true, true]);
  });

  test('a press on a file that drags out is left alone, so the drag starts', () => {
    const { rows } = list([fileRow('one')]);
    assert.equal(rows[0].draggable, true);
    const press = mouse(1);
    rows[0].onMouseDown?.(press);
    assert.equal(press.cancelled, false);
    // The press took the keys from the field; the click gives them back.
    page.focused = null;
    rows[0].onClick?.(mouse(1));
    assert.equal(page.field.given, 1);
    assert.equal(page.focused, page.field);
  });

  test('the keys given to a row’s button go back to the field at the next key', () => {
    const {
      buttons: [, second],
      done,
    } = list([row('a'), row('b')]);
    const field = new FakeElement();
    field.handles.add('ArrowDown');
    // VoiceOver moved the keys from the field to the button.
    second.onFocus?.({ relatedTarget: field });
    page.focused = null;
    // A letter: the field has the keys again, and is sent the letter; it
    // leaves it alone, so the browser types it there.
    const letter = keyDown('c');
    second.onKeyDown?.(letter);
    assert.equal(page.focused, field);
    assert.deepEqual(field.keys, ['keydown c']);
    assert.equal(letter.cancelled, false);
    assert.equal(letter.stopped, true);
    // ↓, from the button again: the field moves the selection, and the key
    // does nothing more.
    second.onFocus?.({ relatedTarget: field });
    page.focused = null;
    const down = keyDown('ArrowDown');
    second.onKeyDown?.(down);
    assert.equal(page.focused, field);
    assert.deepEqual(field.keys, ['keydown c', 'keydown ArrowDown']);
    assert.equal(down.cancelled, true);
    assert.deepEqual(done, []);
  });

  test('with nothing kept, a key on a row’s button goes to the search field', () => {
    const {
      buttons: [first],
    } = list([row('a')]);
    page.field.keys = [];
    page.focused = null;
    first.onKeyDown?.(keyDown('Tab'));
    assert.equal(page.focused, page.field);
    assert.deepEqual(page.field.keys, ['keydown Tab']);
  });

  test('↵ or Space on a row’s button runs that row, once, and gives the keys back', () => {
    const {
      buttons: [, second],
      done,
    } = list([row('a'), row('b')]);
    const field = new FakeElement();
    second.onFocus?.({ relatedTarget: field });
    page.focused = null;
    const enter = keyDown('Enter');
    second.onKeyDown?.(enter);
    // Not run again by the click the button would make of the key.
    assert.equal(enter.cancelled, true);
    assert.deepEqual(done, ['run b']);
    assert.equal(page.focused, field);
    assert.deepEqual(field.keys, []);
    // Held down, it doesn't run again.
    second.onKeyDown?.(keyDown('Enter', { repeat: true }));
    assert.deepEqual(done, ['run b']);
    second.onKeyDown?.(keyDown(' '));
    assert.deepEqual(done, ['run b', 'run b']);
  });

  test('a click on a row that kept the keys gives nothing back', () => {
    const { rows } = list([row('a')]);
    page.field.given = 0;
    rows[0].onMouseDown?.(mouse(1));
    rows[0].onClick?.(mouse(1));
    assert.equal(page.field.given, 0);
  });
});

describe('the grid', () => {
  const cell = (id: string, more: Partial<GridCell> = {}): GridCell => ({
    id,
    title: id,
    glyph: id,
    ...more,
  });

  function grid(cells: GridCell[]) {
    const done: string[] = [];
    const props = {
      title: 'Characters',
      sections: [{ title: 'All', cells }],
      columns: 4,
      selectedId: cells[0].id,
      onSelect: (id: string) => done.push(`select ${id}`),
      onRun: (pressed: GridCell) => done.push(`run ${pressed.id}`),
    };
    const drawn = withRole(drawnBy(Cells, props), 'gridcell');
    return { cells: drawn, done };
  }

  test('the pointer moving over a cell does nothing', () => {
    const { cells } = grid([cell('a'), cell('b')]);
    assert.equal(cells.length, 2);
    for (const handlers of cells) {
      assert.equal(handlers.onMouseMove, undefined);
      assert.equal(handlers.onMouseEnter, undefined);
      assert.equal(handlers.onPointerMove, undefined);
    }
  });

  test('a click selects; a double click runs once and pastes once', () => {
    const { cells, done } = grid([cell('a'), cell('b')]);
    cells[1].onClick?.(mouse(1));
    assert.deepEqual(done, ['select b']);
    const cancelled = doubleClick(cells[1]);
    cells[1].onClick?.(mouse(3));
    assert.deepEqual(done, ['select b', 'select b', 'run b']);
    assert.deepEqual(cancelled, [true, true]);
  });

  test('a press through accessibility runs the cell pressed, once', () => {
    const { cells, done } = grid([cell('a'), cell('b')]);
    cells[1].onClick?.(mouse(0));
    assert.deepEqual(done, ['run b']);
  });

  test('a press through accessibility, sent as a mouse’s click, runs the cell', () => {
    const { cells, done } = grid([cell('a'), cell('b')]);
    accessibilityPress(cells[1]);
    assert.deepEqual(done, ['run b']);
    mouseClick(cells[0]);
    assert.deepEqual(done, ['run b', 'select a']);
  });

  test('⌘ with a click selects a cell and never runs it', () => {
    const { cells, done } = grid([cell('a'), cell('b')]);
    doubleClick(cells[1], true);
    assert.deepEqual(done, ['select b']);
  });
});
