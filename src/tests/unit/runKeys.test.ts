import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  focusRunOnOpen,
  isRunKey,
  type KeyPress,
  mustChoose,
} from '../../renderer/toolkit/runKeys';
import type { Options } from '../../shared/tools';

const press = (over: Partial<KeyPress> = {}): KeyPress => ({
  key: 'Enter',
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  ...over,
});

describe('⌘↵ on a tool’s page', () => {
  test('runs it once, from anywhere', () => {
    assert.equal(isRunKey(press(), false), true);
  });

  test('not held down, nor with another key, nor plain ↵', () => {
    assert.equal(isRunKey(press({ repeat: true }), false), false);
    assert.equal(isRunKey(press({ shiftKey: true }), false), false);
    assert.equal(isRunKey(press({ altKey: true }), false), false);
    assert.equal(isRunKey(press({ ctrlKey: true }), false), false);
    assert.equal(isRunKey(press({ metaKey: false }), false), false);
    assert.equal(isRunKey(press({ key: 'k' }), false), false);
  });

  test('not while something is open over the page, or a field took it', () => {
    assert.equal(isRunKey(press(), true), false);
    assert.equal(isRunKey(press({ defaultPrevented: true }), false), false);
    assert.equal(isRunKey(press({ isComposing: true }), false), false);
  });
});

describe('the button takes the focus on opening', () => {
  const all = {
    opened: true,
    ready: true,
    locked: false,
    blocked: false,
    editor: false,
    choose: false,
  };

  test('opened with its files and nothing to choose', () => {
    assert.equal(focusRunOnOpen(all), true);
  });

  test('not otherwise', () => {
    for (const key of ['locked', 'blocked', 'editor', 'choose'] as const) {
      assert.equal(focusRunOnOpen({ ...all, [key]: true }), false, key);
    }
    for (const key of ['opened', 'ready'] as const) {
      assert.equal(focusRunOnOpen({ ...all, [key]: false }), false, key);
    }
  });

  test('a file an option asks for is to be chosen first', () => {
    const options: Options = {
      audio: { kind: 'file', label: 'Audio', accept: 'audio/*' },
      mix: { kind: 'toggle', label: 'Mix', value: false },
    };
    assert.equal(mustChoose(options, { audio: '', mix: false }), true);
    assert.equal(mustChoose(options, { audio: 'song.mp3', mix: false }), false);
    assert.equal(mustChoose({ mix: options.mix }, { mix: true }), false);
  });
});
