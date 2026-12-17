// SPDX-License-Identifier: GPL-3.0-or-later
// Tab inside a modal dialog: past the last control it comes back to the
// first, Shift-Tab before the first goes to the last, focus that fell out
// comes back in, and a dialog opened inside another holds it while open.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type FocusRoot,
  holdTab,
  MODAL,
  TABBABLE,
  tabTarget,
} from '../../renderer/focusTrap';

/** A control, noting when it is given the focus. */
function control(name: string, drawn = true) {
  const item = {
    name,
    focused: 0,
    focus() {
      item.focused += 1;
    },
    getClientRects: () => ({ length: drawn ? 1 : 0 }),
  };
  return item;
}
type Control = ReturnType<typeof control>;

/** A dialog holding `items`, and the modal dialogs opened inside it. */
const dialog = (items: Control[], inner: FocusRoot[] = []): FocusRoot => ({
  querySelectorAll: (selector: string) => {
    if (selector === MODAL) return inner as never;
    assert.equal(selector, TABBABLE);
    return items;
  },
});

/** A Tab press, noting whether the browser was stopped. */
function press(over: Partial<KeyboardEvent> = {}) {
  const event = {
    key: 'Tab',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      event.stopped = true;
    },
    ...over,
  };
  return event;
}

describe('where Tab goes', () => {
  const items = ['a', 'b', 'c'];

  test('on by itself between the first and the last', () => {
    assert.equal(tabTarget(items, 'a', false), null);
    assert.equal(tabTarget(items, 'b', true), null);
  });

  test('round from the last to the first, and back from the first to the last', () => {
    assert.equal(tabTarget(items, 'c', false), 'a');
    assert.equal(tabTarget(items, 'a', true), 'c');
  });

  test('focus outside comes in at the start, or at the end going back', () => {
    assert.equal(tabTarget(items, null, false), 'a');
    assert.equal(tabTarget(items, 'elsewhere', true), 'c');
  });

  test('nowhere, with nothing to land on', () => {
    assert.equal(tabTarget([], null, false), null);
  });
});

describe('a Tab press in the Settings dialog', () => {
  test('past the last control comes back to the first', () => {
    const [close, search, choose] = ['close', 'search', 'choose'].map((name) =>
      control(name),
    );
    const event = press();
    assert.equal(holdTab(event, dialog([close, search, choose]), choose), true);
    assert.equal(event.stopped, true);
    assert.equal(close.focused, 1);
  });

  test('Shift-Tab before the first goes to the last', () => {
    const [close, choose] = [control('close'), control('choose')];
    const event = press({ shiftKey: true });
    assert.equal(holdTab(event, dialog([close, choose]), close), true);
    assert.equal(choose.focused, 1);
  });

  test('focus that fell out, as when its control went, comes back in', () => {
    const [close, choose] = [control('close'), control('choose')];
    // The window's own controls behind Settings are never reached.
    const behind = control('hide sidebar');
    assert.equal(holdTab(press(), dialog([close, choose]), behind), true);
    assert.equal(close.focused, 1);
    assert.equal(behind.focused, 0);
    assert.equal(
      holdTab(press({ shiftKey: true }), dialog([close, choose]), null),
      true,
    );
    assert.equal(choose.focused, 1);
  });

  test('between controls the browser moves it, as ever', () => {
    const [close, search, choose] = ['close', 'search', 'choose'].map((name) =>
      control(name),
    );
    const event = press();
    assert.equal(
      holdTab(event, dialog([close, search, choose]), search),
      false,
    );
    assert.equal(event.stopped, false);
  });

  test('a control that isn’t drawn is skipped', () => {
    const [close, hidden] = [control('close'), control('hidden', false)];
    assert.equal(holdTab(press(), dialog([close, hidden]), close), true);
    assert.equal(close.focused, 1);
    assert.equal(hidden.focused, 0);
  });

  test('a dialog open inside it holds Tab while it is open', () => {
    const [close, choose] = [control('close'), control('choose')];
    const [change, use] = [control('change'), control('use')];
    const steps = dialog([change, use]);
    assert.equal(
      holdTab(press(), dialog([close, choose, change, use], [steps]), use),
      true,
    );
    assert.equal(change.focused, 1);
    assert.equal(close.focused, 0);
  });

  test('with nothing to land on, the focus stays where it is', () => {
    const event = press();
    assert.equal(holdTab(event, dialog([]), null), false);
    assert.equal(event.stopped, true);
  });

  test('a Tab another part of the page already took is left to it', () => {
    // A sheet inside Settings moves the focus itself and stops the
    // browser; the press then reaches Settings with the focus already
    // moved, and moving it again would skip a control.
    const [cancel, add] = [control('cancel'), control('add')];
    const event = press({ defaultPrevented: true });
    assert.equal(holdTab(event, dialog([cancel, add]), add), false);
    assert.equal(cancel.focused, 0);
  });

  test('other keys, and Tab with ⌘, ⌥ or ⌃, are left alone', () => {
    const [close] = [control('close')];
    for (const event of [
      press({ key: 'a' }),
      press({ metaKey: true }),
      press({ altKey: true }),
      press({ ctrlKey: true }),
    ]) {
      assert.equal(holdTab(event, dialog([close]), close), false);
      assert.equal(event.stopped, false);
    }
    assert.equal(close.focused, 0);
  });
});
