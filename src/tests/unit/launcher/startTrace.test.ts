// SPDX-License-Identifier: GPL-3.0-or-later
// A cold start's lines in the launcher's trace: one per point, the first
// time it is passed, each with its time since the process started.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  START_POINTS,
  startLine,
  startTrace,
} from '../../../main/launcher/startTrace';
import { TRACE_PREFIX } from '../../../shared/launcher/trace';
import { parseTraceLine } from '../../../../scripts/footprint/latency';

const ORIGIN = 1_765_450_000_000.25;

const parse = (line: string) => {
  assert.ok(line.startsWith(TRACE_PREFIX), line);
  return JSON.parse(line.slice(TRACE_PREFIX.length));
};

function traced(on = true) {
  let time = 0;
  let reads = 0;
  const lines: string[] = [];
  const trace = startTrace({
    on,
    sinceStart: () => {
      reads++;
      return time;
    },
    origin: ORIGIN,
    log: (line) => void lines.push(line),
    newId: () => 'b0000001',
  });
  return {
    trace,
    lines,
    to: (ms: number) => {
      time = ms;
    },
    reads: () => reads,
  };
}

describe('the start’s trace line', () => {
  test('is the prefix and one line of JSON, times to a tenth of a ms', () => {
    assert.equal(
      startLine('b0000001', ORIGIN, 'turnOn', 1234.56),
      'launcher-trace {"side":"classic","id":"b0000001","start":"turnOn",' +
        '"at":1765450000000.3,"ms":{"turnOn":1234.6}}',
    );
  });

  test('is read by the bench as any other line, its point kept', () => {
    const line = parseTraceLine(
      `12:00:00 ${startLine('b0000001', ORIGIN, 'shown', 3100)}`,
    );
    assert.ok(line);
    assert.equal(line.side, 'classic');
    assert.deepEqual(line.ms, { shown: 3100 });
    // Not taken for a query's or a show's.
    assert.equal(line.q, undefined);
    assert.equal(line.show, undefined);
  });
});

describe('the start’s trace', () => {
  test('writes each point once, as it is passed, with its time since the process started', () => {
    const { trace, lines, to } = traced();
    START_POINTS.forEach((point, index) => {
      to(100 * (index + 1));
      trace.mark(point);
      trace.mark(point);
    });
    assert.equal(lines.length, START_POINTS.length);
    lines.forEach((line, index) => {
      const record = parse(line);
      const point = START_POINTS[index];
      assert.equal(record.side, 'classic');
      assert.equal(record.id, 'b0000001');
      assert.equal(record.start, point);
      assert.equal(record.at, 1765450000000.3);
      assert.deepEqual(record.ms, { [point]: 100 * (index + 1) });
    });
  });

  test('a point passed again later writes nothing more', () => {
    const { trace, lines, to } = traced();
    trace.mark('turnOn');
    to(9000);
    trace.mark('turnOn');
    assert.equal(lines.length, 1);
    assert.deepEqual(parse(lines[0]).ms, { turnOn: 0 });
  });

  test('off, it reads no clock and writes nothing', () => {
    const { trace, lines, reads } = traced(false);
    for (const point of START_POINTS) trace.mark(point);
    assert.equal(reads(), 0);
    assert.deepEqual(lines, []);
  });
});
