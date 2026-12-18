// SPDX-License-Identifier: GPL-3.0-or-later
// How far a range slider drawn by the range-brand utility is filled.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { rangeFill } from '../../renderer/toolkit/rangeFill';

const fillOf = (value: number, min: number, max: number) =>
  (rangeFill(value, min, max) as Record<string, string>)['--fill'];

describe('a range slider’s fill', () => {
  test('is the share of the range its value has reached', () => {
    assert.equal(fillOf(0, 0, 4), '0');
    assert.equal(fillOf(1, 0, 4), '0.25');
    assert.equal(fillOf(4, 0, 4), '1');
    assert.equal(fillOf(30, 20, 60), '0.25');
  });

  test('stays on the track for a value outside it', () => {
    assert.equal(fillOf(-3, 0, 4), '0');
    assert.equal(fillOf(9, 0, 4), '1');
  });

  test('is empty for a range with no width, or a value that isn’t a number', () => {
    assert.equal(fillOf(0, 0, 0), '0');
    assert.equal(fillOf(Number.NaN, 0, 4), '0');
    assert.equal(fillOf(2, 0, Number.NaN), '0');
  });
});
