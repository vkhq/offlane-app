// SPDX-License-Identifier: GPL-3.0-or-later
// A card's or a pin's More button asks for its menu at the pointer when it
// is clicked, and under itself when VoiceOver or a key presses it, so the
// menu shows where the person is, wherever the pointer was left.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { MouseEvent } from 'react';

import { screenActOf } from '../../../shared/capture/cardScreen';
import { menuAct } from '../../../renderer/launcher/views/captureParts';

const A = '11111111-1111-4111-8111-111111111111';

/** A press on a button drawn at this box, with this many clicks. */
const press = (detail: number, box = { left: 172.5, bottom: 128.25 }) =>
  ({
    detail,
    currentTarget: { getBoundingClientRect: () => box },
  }) as unknown as MouseEvent<HTMLElement>;

describe('the More button', () => {
  test('clicked, asks for its menu at the pointer', () => {
    assert.deepEqual(menuAct(A, press(1)), { do: 'menu', id: A });
  });

  test('pressed by VoiceOver or a key, asks for it under itself', () => {
    const act = menuAct(A, press(0));
    assert.deepEqual(act, { do: 'menu', id: A, at: { x: 172.5, y: 128.25 } });
    // As main takes it.
    assert.deepEqual(screenActOf(act), {
      do: 'menu',
      id: A,
      at: { x: 173, y: 128 },
    });
    // Never off the page's top or left.
    assert.deepEqual(menuAct(A, press(0, { left: -3, bottom: -1 })).at, {
      x: 0,
      y: 0,
    });
  });
});
