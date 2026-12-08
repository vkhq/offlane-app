// The gaps Window Layouts leaves, as Settings › Launcher offers them: the
// list of sizes, a kept size that isn't one of them, and reading a choice
// back, where anything that isn't a gap the core takes is refused.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isGap, MAX_GAP } from 'offlane-core/shared/windows/layout';
import {
  GAP_STEPS,
  gapChoices,
  gapLabel,
  readGap,
} from '../../../shared/launcher/windowGaps';

describe('window gaps in Settings', () => {
  test('every step offered is a gap the core takes', () => {
    for (const step of GAP_STEPS) assert.ok(isGap(step), String(step));
  });

  test('the steps are offered in order, from none', () => {
    const values = gapChoices(0).map(({ value }) => Number(value));
    assert.deepEqual(
      values,
      [...GAP_STEPS].sort((a, b) => a - b),
    );
    assert.equal(gapChoices(0)[0].label, 'None');
  });

  test('a kept gap off the steps is offered in its place', () => {
    const values = gapChoices(14).map(({ value }) => value);
    assert.ok(values.includes('14'));
    assert.equal(values.indexOf('14'), values.indexOf('12') + 1);
    assert.equal(values.filter((value) => value === '14').length, 1);
    assert.ok(
      gapChoices(MAX_GAP).some(({ value }) => value === String(MAX_GAP)),
    );
  });

  test('a kept gap on the steps is not offered twice', () => {
    const values = gapChoices(8).map(({ value }) => value);
    assert.equal(values.length, GAP_STEPS.length);
  });

  test('something that is not a gap adds nothing', () => {
    for (const bad of [-1, 1.5, MAX_GAP + 1, Number.NaN, '14', null]) {
      assert.equal(gapChoices(bad).length, GAP_STEPS.length, String(bad));
    }
  });

  test('gaps are said in points', () => {
    assert.equal(gapLabel(0), 'None');
    assert.equal(gapLabel(1), '1 Point');
    assert.equal(gapLabel(8), '8 Points');
  });

  test('a choice is read back as the gap it names', () => {
    assert.equal(readGap('0'), 0);
    assert.equal(readGap('16'), 16);
    assert.equal(readGap(String(MAX_GAP)), MAX_GAP);
  });

  test('a choice that is not a gap is refused', () => {
    for (const bad of [
      '',
      '-4',
      '4.5',
      ' 4',
      '0x10',
      '1e1',
      String(MAX_GAP + 1),
      '9999',
      'None',
    ]) {
      assert.equal(readGap(bad), null, bad);
    }
  });
});
