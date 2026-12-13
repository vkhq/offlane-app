// Mark Up Image by keyboard alone: each tool's key, Tab through the marks
// and on past them, moving and resizing what is picked, undo and zoom.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  keyAction,
  nextPicked,
  type Press,
  type PressState,
  TOOL_KEYS,
  TOOLS,
} from '../../../shared/markup/keys';

const press = (key: string, more: Partial<Press> = {}): Press => ({
  key,
  meta: false,
  ctrl: false,
  alt: false,
  shift: false,
  ...more,
});
const none: PressState = { picked: false, cropping: false, more: true };
const picked: PressState = { picked: true, cropping: false, more: true };

describe('keys on the picture', () => {
  test('every tool has a key of its own', () => {
    const keys = TOOLS.map((tool) => TOOL_KEYS[tool]);
    assert.equal(new Set(keys).size, TOOLS.length);
    for (const tool of TOOLS) {
      assert.deepEqual(keyAction(press(TOOL_KEYS[tool].toLowerCase()), none), {
        kind: 'tool',
        tool,
      });
    }
  });

  test('arrow keys move what is picked, Option resizes, Shift goes further', () => {
    assert.deepEqual(keyAction(press('ArrowLeft'), picked), {
      kind: 'move',
      dx: -1,
      dy: 0,
    });
    assert.deepEqual(keyAction(press('ArrowDown', { shift: true }), picked), {
      kind: 'move',
      dx: 0,
      dy: 10,
    });
    assert.deepEqual(keyAction(press('ArrowRight', { alt: true }), picked), {
      kind: 'resize',
      dx: 1,
      dy: 0,
    });
  });

  test('with nothing picked, arrows and Delete are left to the page', () => {
    assert.equal(keyAction(press('ArrowLeft'), none), null);
    assert.equal(keyAction(press('Backspace'), none), null);
    assert.deepEqual(keyAction(press('Backspace'), picked), { kind: 'delete' });
  });

  test('the crop moves with the arrows too', () => {
    const cropping = { picked: false, cropping: true, more: false };
    assert.deepEqual(keyAction(press('ArrowUp'), cropping), {
      kind: 'move',
      dx: 0,
      dy: -1,
    });
  });

  test('Return puts a mark in, or edits the one picked', () => {
    assert.deepEqual(keyAction(press('Enter'), none), { kind: 'place' });
    assert.deepEqual(keyAction(press('Enter'), picked), { kind: 'edit' });
  });

  test('⌘Z undoes, ⇧⌘Z redoes, ⌘+ and ⌘− zoom', () => {
    assert.deepEqual(keyAction(press('z', { meta: true }), none), {
      kind: 'undo',
    });
    assert.deepEqual(keyAction(press('Z', { meta: true, shift: true }), none), {
      kind: 'redo',
    });
    assert.deepEqual(keyAction(press('=', { meta: true }), none), {
      kind: 'zoom',
      by: 1,
    });
    assert.deepEqual(keyAction(press('-', { meta: true }), none), {
      kind: 'zoom',
      by: -1,
    });
    // Other shortcuts are the page's and the app's own.
    assert.equal(keyAction(press('Enter', { meta: true }), none), null);
    assert.equal(keyAction(press('a', { meta: true }), none), null);
  });

  test('Tab picks each mark, then moves on from the picture', () => {
    assert.deepEqual(keyAction(press('Tab'), picked), {
      kind: 'next',
      back: false,
    });
    assert.equal(keyAction(press('Tab'), { ...picked, more: false }), null);
  });
});

describe('the mark Tab picks', () => {
  test('in order, then none past either end', () => {
    const ids = [4, 7, 9];
    assert.equal(nextPicked(ids, null, false), 4);
    assert.equal(nextPicked(ids, null, true), 9);
    assert.equal(nextPicked(ids, 4, false), 7);
    assert.equal(nextPicked(ids, 9, false), null);
    assert.equal(nextPicked(ids, 4, true), null);
    assert.equal(nextPicked([], null, false), null);
  });
});
