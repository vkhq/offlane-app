import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkFrameReport,
  droppedFrames,
  FRAME_LINES_PER_MINUTE,
  frameLine,
  mainFrameTrace,
} from '../../../shared/launcher/frameTrace';

const view = { kind: 'view', view: 'clipboard', at: 5000, paint: 5021.26 };
const scroll = {
  kind: 'scroll',
  at: 5000,
  ms: 990,
  frames: 58,
  dropped: 2,
  interval: 16.7,
};

describe('the frame trace’s report from the page', () => {
  test('takes a view’s and a scroll’s report as they are', () => {
    assert.deepEqual(checkFrameReport(view), view);
    assert.deepEqual(checkFrameReport(scroll), scroll);
  });

  test('refuses anything else', () => {
    for (const bad of [
      null,
      'launcher-trace {}',
      [],
      { ...view, kind: 'other' },
      { ...view, view: 'settings' },
      { ...view, extra: 1 },
      { ...view, paint: 4999 },
      { ...view, paint: 5000 + 61_000 },
      { ...view, at: Number.NaN },
      { ...scroll, frames: 1.5 },
      { ...scroll, frames: -1 },
      { ...scroll, dropped: 10 ** 9 },
      { ...scroll, interval: 1 },
      { ...scroll, ms: -3 },
      { ...scroll, ms: '9' },
    ]) {
      assert.equal(checkFrameReport(bad), null, JSON.stringify(bad));
    }
  });

  test('a line holds main’s id and the numbers, rounded to a tenth', () => {
    assert.equal(
      frameLine(view as never, 'a1b2c3d4'),
      'launcher-trace {"side":"classic","id":"a1b2c3d4","view":"clipboard","at":5000,"ms":{"paint":21.3}}',
    );
    assert.equal(
      frameLine(scroll as never, 'a1b2c3d4'),
      'launcher-trace {"side":"classic","id":"a1b2c3d4","scroll":true,"at":5000,"ms":{"scroll":990,"interval":16.7},"frames":58,"dropped":2}',
    );
  });
});

describe('frames dropped', () => {
  test('none at an even pace, and the gaps counted in intervals', () => {
    const even = Array.from({ length: 10 }, (_, i) => i * 16.7);
    const { dropped, interval } = droppedFrames(even);
    assert.equal(dropped, 0);
    assert.ok(Math.abs(interval - 16.7) < 1e-9);
    // One gap of three intervals misses two frames; one of two, one.
    const missed = [0, 16.7, 66.8, 83.5, 116.9];
    assert.equal(droppedFrames(missed).dropped, 3);
  });

  test('fewer than two frames drop none', () => {
    assert.equal(droppedFrames([]).dropped, 0);
    assert.equal(droppedFrames([3]).dropped, 0);
  });
});

describe('main’s half of the frame trace', () => {
  test('writes nothing while off', () => {
    const lines: string[] = [];
    const trace = mainFrameTrace({
      on: false,
      now: () => 0,
      log: (line) => void lines.push(line),
    });
    trace(view);
    assert.deepEqual(lines, []);
  });

  test('writes at most so many lines a minute, whatever the page sends', () => {
    const lines: string[] = [];
    let clock = 0;
    const trace = mainFrameTrace({
      on: true,
      now: () => clock,
      log: (line) => void lines.push(line),
      newId: () => '00000000',
    });
    for (let i = 0; i < FRAME_LINES_PER_MINUTE + 10; i += 1) trace(view);
    assert.equal(lines.length, FRAME_LINES_PER_MINUTE);
    clock = 60_000;
    trace(view);
    assert.equal(lines.length, FRAME_LINES_PER_MINUTE + 1);
  });
});
