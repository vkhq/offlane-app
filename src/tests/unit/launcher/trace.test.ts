import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageTrace } from '../../../renderer/launcher/trace';
import {
  checkPageReport,
  classicRecord,
  isTraceId,
  mainTrace,
  newTraceId,
  type PageReport,
  TRACE_PREFIX,
  traceLine,
  traceOn,
} from '../../../shared/launcher/trace';

/** A clock read by hand: each reading gives the time set last. */
function fakeClock(start = 1_765_450_000_000) {
  let time = start;
  let reads = 0;
  return {
    now: () => {
      reads++;
      return time;
    },
    to: (ms: number) => {
      time = start + ms;
    },
    get reads() {
      return reads;
    },
  };
}

const parse = (line: string) => {
  assert.ok(line.startsWith(TRACE_PREFIX), line);
  return JSON.parse(line.slice(TRACE_PREFIX.length));
};

describe('the trace line', () => {
  test('is the prefix and one line of JSON, times to a tenth of a ms', () => {
    const line = traceLine({
      side: 'classic',
      id: 'c1f0a9d2',
      q: '6ft',
      at: 1765450000123.44,
      ms: { toMain: 0.44, toCore: 1.25, paint: 12.96 },
    });
    assert.equal(
      line,
      'launcher-trace {"side":"classic","id":"c1f0a9d2","q":"6ft",' +
        '"at":1765450000123.4,"ms":{"toMain":0.4,"toCore":1.3,"paint":13}}',
    );
  });

  test('stays one line whatever the query holds, and says when a part failed', () => {
    const line = traceLine({
      side: 'classic',
      id: 'c1f0a9d2',
      q: 'a\nlauncher-trace {"side":"core"}',
      at: 1,
      ms: {},
      error: true,
    });
    assert.equal(line.split('\n').length, 1);
    const record = parse(line);
    assert.equal(record.q, 'a\nlauncher-trace {"side":"core"}');
    assert.equal(record.error, true);
  });

  test('is on only for OFFLANE_TRACE=launcher', () => {
    assert.equal(traceOn({ OFFLANE_TRACE: 'launcher' }), true);
    assert.equal(traceOn({ OFFLANE_TRACE: ' launcher\n' }), true);
    assert.equal(traceOn({}), false);
    assert.equal(traceOn({ OFFLANE_TRACE: '' }), false);
    assert.equal(traceOn({ OFFLANE_TRACE: 'core' }), false);
    assert.equal(traceOn({ OFFLANE_TRACE: '1' }), false);
  });

  test('ids are 8 lowercase hex characters', () => {
    assert.equal(
      newTraceId(() => 0),
      '00000000',
    );
    assert.equal(
      newTraceId(() => 0.999999999999),
      'ffffffff',
    );
    for (let i = 0; i < 50; i++) assert.ok(isTraceId(newTraceId()));
    assert.equal(isTraceId('C1F0A9D2'), false);
    assert.equal(isTraceId('c1f0a9d'), false);
    assert.equal(isTraceId(12345678), false);
  });
});

describe('a page’s report', () => {
  const good: PageReport = {
    id: 'c1f0a9d2',
    q: '6ft',
    at: 1000,
    ms: { toMain: 0.5, inPage: 9, paint: 14 },
  };

  test('is taken when it is one', () => {
    assert.deepEqual(checkPageReport(good), good);
    assert.deepEqual(checkPageReport({ ...good, error: true }), {
      ...good,
      error: true,
    });
  });

  test('is refused when anything in it is off', () => {
    for (const bad of [
      null,
      'c1f0a9d2',
      [],
      { ...good, id: 'C1F0A9D2' },
      { ...good, q: 7 },
      { ...good, q: 'x'.repeat(1001) },
      { ...good, at: Number.NaN },
      { ...good, at: -1 },
      { ...good, ms: null },
      { ...good, ms: { toCore: 1 } },
      { ...good, ms: { paint: -1 } },
      { ...good, ms: { paint: Number.POSITIVE_INFINITY } },
      { ...good, ms: { paint: 600_000 } },
      { ...good, ms: { paint: '3' } },
      { ...good, error: 'yes' },
    ]) {
      assert.equal(checkPageReport(bad), null, JSON.stringify(bad));
    }
  });

  test('is put with main’s points in the order a query passes them', () => {
    const record = classicRecord(
      { ...good, ms: { paint: 14, toMain: 0.5, inPage: 9 } },
      { toCore: 1002, fromCore: 1007 },
    );
    assert.deepEqual(Object.keys(record.ms), [
      'toMain',
      'toCore',
      'fromCore',
      'inPage',
      'paint',
    ]);
    assert.deepEqual(record.ms, {
      toMain: 0.5,
      toCore: 2,
      fromCore: 7,
      inPage: 9,
      paint: 14,
    });
  });
});

describe('the page’s trace', () => {
  function traced(on = true) {
    const clock = fakeClock();
    const sent: PageReport[] = [];
    let ids = 0;
    const trace = pageTrace({
      on,
      now: clock.now,
      send: (report) => void sent.push(report),
      sendShow: () => {},
      newId: () => `0000000${++ids}`,
    });
    return { clock, sent, trace };
  }

  test('times a query from its key to its drawn rows', () => {
    const { clock, sent, trace } = traced();
    trace.keyIn(clock.now() + 0);
    clock.to(1.5);
    const run = trace.begin('6ft');
    assert.ok(run);
    assert.equal(run.id, '00000001');
    clock.to(8);
    run.answered();
    assert.equal(sent.length, 0);
    clock.to(12.5);
    run.painted();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].ms, { toMain: 1.5, inPage: 8, paint: 12.5 });
    assert.equal(sent[0].q, '6ft');
    assert.equal(sent[0].error, undefined);
  });

  test('a query asked without a key starts when it is sent', () => {
    const { clock, sent, trace } = traced();
    trace.keyIn(clock.now());
    trace.begin('a')?.dropped();
    // The key went with the first query: the next one has none.
    clock.to(50);
    const run = trace.begin('a');
    run?.painted();
    assert.equal(sent[1].at, sent[0].at + 50);
    assert.equal(sent[1].ms.toMain, 0);
  });

  test('a dropped or failed query is reported once, with what it reached', () => {
    const { clock, sent, trace } = traced();
    const dropped = trace.begin('a');
    clock.to(3);
    dropped?.answered();
    dropped?.dropped();
    dropped?.painted();
    dropped?.failed();
    const failed = trace.begin('ab');
    failed?.failed();
    failed?.failed();
    assert.equal(sent.length, 2);
    assert.deepEqual(Object.keys(sent[0].ms), ['toMain', 'inPage']);
    assert.equal(sent[0].error, undefined);
    assert.equal(sent[1].error, true);
  });

  test('off, it reads no clock and sends nothing', () => {
    const { clock, sent, trace } = traced(false);
    trace.keyIn(5);
    assert.equal(trace.begin('6ft'), null);
    assert.equal(clock.reads, 0);
    assert.deepEqual(sent, []);
  });
});

describe('main’s trace', () => {
  function traced(on = true, kept?: number) {
    const clock = fakeClock(1000);
    const lines: string[] = [];
    const trace = mainTrace({
      on,
      now: clock.now,
      log: (line) => void lines.push(line),
      kept,
    });
    return { clock, lines, trace };
  }

  const report = (id: string, extra: Partial<PageReport> = {}) => ({
    id,
    q: 'safari',
    at: 999,
    ms: { toMain: 0.5, inPage: 6, paint: 9 },
    ...extra,
  });

  test('writes one line, with its own points, when the page reports', () => {
    const { clock, lines, trace } = traced();
    trace.toCore({ requestId: 1, query: 'safari', traceId: 'c1f0a9d2' });
    clock.to(4);
    trace.fromCore({ requestId: 1, items: [] });
    trace.report(report('c1f0a9d2'));
    assert.equal(lines.length, 1);
    const line = parse(lines[0]);
    assert.equal(line.side, 'classic');
    assert.equal(line.at, 999);
    assert.deepEqual(line.ms, {
      toMain: 0.5,
      toCore: 1,
      fromCore: 5,
      inPage: 6,
      paint: 9,
    });
  });

  test('a failed call is still written, with the page’s mark and no answer', () => {
    const { lines, trace } = traced();
    trace.toCore({ requestId: 2, query: 'x', traceId: 'c1f0a9d2' });
    trace.report(report('c1f0a9d2', { ms: { toMain: 1 }, error: true }));
    const line = parse(lines[0]);
    assert.equal(line.error, true);
    assert.deepEqual(Object.keys(line.ms), ['toMain', 'toCore']);
  });

  test('a search without a trace id, or a report main didn’t send on, writes nothing', () => {
    const { lines, trace } = traced();
    trace.toCore({ requestId: 3, query: 'x' });
    trace.toCore({ requestId: 4, query: 'x', traceId: 'NOTANID!' });
    trace.toCore({ requestId: 'five', query: 'x', traceId: 'c1f0a9d5' });
    trace.toCore(null);
    trace.fromCore(undefined);
    trace.report(report('c1f0a9d5'));
    trace.report(report('NOTANID!'));
    trace.report({ id: 'c1f0a9d2' });
    assert.deepEqual(lines, []);
  });

  test('keeps a bounded number of queries the page never reports', () => {
    const { lines, trace } = traced(true, 3);
    for (let i = 0; i < 10; i++) {
      trace.toCore({ requestId: i, query: 'x', traceId: `0000000${i}` });
    }
    // The oldest were let go of; the newest are still written.
    trace.report(report('00000000'));
    trace.report(report('00000006'));
    assert.deepEqual(lines, []);
    trace.report(report('00000009'));
    assert.equal(lines.length, 1);
  });

  test('off, it reads no clock and writes nothing', () => {
    const { clock, lines, trace } = traced(false);
    trace.toCore({ requestId: 1, query: 'x', traceId: 'c1f0a9d2' });
    trace.fromCore({ requestId: 1, items: [] });
    trace.report(report('c1f0a9d2'));
    assert.equal(clock.reads, 0);
    assert.deepEqual(lines, []);
  });
});
