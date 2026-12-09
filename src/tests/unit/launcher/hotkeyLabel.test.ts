// How the launcher page writes a hotkey while Combo Key runs, and how a
// screen reader hears one written with ✦.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { COMBO_SYMBOL } from 'offlane-core/shared/launcher/hotkey';
import { hotkeyLabel } from '../../../shared/launcher/hotkeyLabel';

describe('hotkey labels', () => {
  test('a hotkey is written as macOS writes it while Combo Key is off', () => {
    assert.deepEqual(hotkeyLabel('Control+Alt+Command+L', null), {
      shown: '⌃⌥⌘L',
      spoken: null,
    });
  });

  test('its three modifiers become one ✦, said in words', () => {
    assert.deepEqual(hotkeyLabel('Control+Alt+Command+L', { shift: false }), {
      shown: `${COMBO_SYMBOL}L`,
      spoken: 'Control Option Command L',
    });
  });

  test('⇧ held as well is written before ✦ when Combo Key leaves it out', () => {
    assert.deepEqual(
      hotkeyLabel('Command+Control+Alt+Shift+Space', { shift: false }),
      { shown: '⇧✦Space', spoken: 'Control Option Shift Command Space' },
    );
  });

  test('with ⇧ part of Combo Key, all four become ✦', () => {
    assert.deepEqual(
      hotkeyLabel('Control+Alt+Shift+Command+K', { shift: true }),
      { shown: '✦K', spoken: 'Control Option Shift Command K' },
    );
  });

  test('a hotkey without all of its modifiers is written as it is', () => {
    assert.deepEqual(hotkeyLabel('Control+Alt+L', { shift: false }), {
      shown: '⌃⌥L',
      spoken: null,
    });
    // With ⇧ part of Combo Key, ⌃⌥⌘ alone is not pressed with it.
    assert.deepEqual(hotkeyLabel('Control+Alt+Command+L', { shift: true }), {
      shown: '⌃⌥⌘L',
      spoken: null,
    });
  });

  test('nothing recorded is nothing written', () => {
    assert.deepEqual(hotkeyLabel('', { shift: false }), {
      shown: '',
      spoken: null,
    });
  });
});
