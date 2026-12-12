// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkShowReport,
  showTrace,
  SHOW_POINTS,
} from '../../../main/launcher/showTrace';
import { pageTrace } from '../../../renderer/launcher/trace';
import {
  type PageReport,
  type ShowReport,
  TRACE_PREFIX,
} from '../../../shared/launcher/trace';

const START = 1_765_450_000_000;

/** A clock read by hand: each reading gives the time set last. */
function fakeClock() {
  let time = START;
  let reads = 0;
  return {
    now: () => {
      reads++;
      return time;
    },
    to: (ms: number) => {
      time = START + ms;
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

function traced(on = true) {
  const clock = fakeClock();
  const lines: string[] = [];
  let ids = 0;
  const trace = showTrace({
    on,
    now: clock.now,
    log: (line) => void lines.push(line),
    newId: () => `a000000${++ids}`,
  });
  return { clock, lines, trace };
}

/** The page's report of a show, its times in ms from START. */
const report = (answer: number, paint: number): ShowReport => ({
  answer: START + answer,
  paint: START + paint,
});

describe('main’s show trace', () => {
  test('times a hotkey’s show to its drawn rows, in order', () => {
    const { clock, lines, trace } = traced();
    trace.press('hotkey', () => {
      clock.to(2);
      trace.shown();
    });
    clock.to(30.04);
    trace.asked();
    // Only the first search after the show is the one asked for it.
    clock.to(40);
    trace.asked();
    assert.deepEqual(lines, []);
    trace.report(report(55, 61.26));
    assert.equal(lines.length, 1);
    const line = parse(lines[0]);
    assert.deepEqual(line, {
      side: 'classic',
      id: 'a0000001',
      show: 'hotkey',
      first: true,
      at: START,
      ms: { hotkey: 0, asked: 30, shown: 2, answer: 55, paint: 61.3 },
    });
    // The points are written in the order a show passes them.
    assert.deepEqual(Object.keys(line.ms), [...SHOW_POINTS]);
  });

  test('only the first show since the app started is marked first', () => {
    const { lines, trace } = traced();
    trace.press('menu', () => trace.shown());
    trace.report(report(5, 6));
    trace.press('hotkey', () => trace.shown());
    trace.report(report(5, 6));
    const [first, later] = lines.map(parse);
    assert.equal(first.first, true);
    assert.equal(first.show, 'menu');
    assert.equal(later.first, false);
    assert.equal(later.show, 'hotkey');
  });

  test('a show nothing pressed for starts at the show, with no hotkey point', () => {
    const { clock, lines, trace } = traced();
    clock.to(100);
    trace.shown();
    trace.report(report(110, 120));
    const line = parse(lines[0]);
    assert.equal(line.show, 'other');
    assert.equal(line.at, START + 100);
    assert.deepEqual(line.ms, { shown: 0, answer: 10, paint: 20 });
  });

  test('a press that hides the panel times nothing, and isn’t taken for a later show', () => {
    const { clock, lines, trace } = traced();
    let acted = 0;
    trace.press('hotkey', () => acted++);
    assert.equal(acted, 1);
    clock.to(500);
    trace.shown();
    trace.report(report(510, 520));
    const line = parse(lines[0]);
    assert.equal(line.show, 'other');
    assert.equal(line.ms.hotkey, undefined);
  });

  test('a press whose action throws lets go of the press', () => {
    const { lines, trace } = traced();
    assert.throws(() =>
      trace.press('hotkey', () => {
        throw new Error('no panel');
      }),
    );
    trace.shown();
    trace.report(report(5, 6));
    assert.equal(parse(lines[0]).show, 'other');
  });

  test('a newer show writes the older one’s line with the points it reached', () => {
    const { clock, lines, trace } = traced();
    trace.press('hotkey', () => trace.shown());
    clock.to(200);
    trace.press('hotkey', () => trace.shown());
    assert.equal(lines.length, 1);
    assert.deepEqual(parse(lines[0]).ms, { hotkey: 0, shown: 0 });
    trace.report(report(210, 230));
    assert.equal(lines.length, 2);
    assert.equal(parse(lines[1]).first, false);
  });

  test('a report with no show waiting, twice, or that isn’t one, writes nothing', () => {
    const { lines, trace } = traced();
    trace.report(report(5, 6));
    trace.asked();
    assert.deepEqual(lines, []);
    trace.shown();
    for (const bad of [
      null,
      'launcher-trace {"side":"core"}',
      { answer: 'soon', paint: START + 6 },
      { answer: START + 5 },
      { answer: Number.NaN, paint: START + 6 },
      // Drawn before its answer came.
      report(6, 5),
      // Before the show began.
      report(-5, 6),
      // Over a minute after it.
      report(5, 60_001),
    ]) {
      trace.report(bad);
    }
    assert.deepEqual(lines, []);
    trace.report(report(5, 6));
    trace.report(report(5, 6));
    assert.equal(lines.length, 1);
  });

  test('off, it reads no clock and writes nothing, but a press still acts', () => {
    const { clock, lines, trace } = traced(false);
    let acted = 0;
    trace.press('hotkey', () => {
      acted++;
      trace.shown();
    });
    trace.asked();
    trace.report(report(5, 6));
    assert.equal(acted, 1);
    assert.equal(clock.reads, 0);
    assert.deepEqual(lines, []);
  });
});

describe('checking the page’s show report', () => {
  test('keeps only the two times', () => {
    assert.deepEqual(
      checkShowReport({ ...report(5, 6), extra: 'x' }, START),
      report(5, 6),
    );
  });
});

describe('the page’s show trace', () => {
  function page(on = true) {
    const clock = fakeClock();
    const sent: PageReport[] = [];
    const shows: ShowReport[] = [];
    let ids = 0;
    const trace = pageTrace({
      on,
      now: clock.now,
      send: (report) => void sent.push(report),
      sendShow: (report) => void shows.push(report),
      newId: () => `0000000${++ids}`,
    });
    return { clock, sent, shows, trace };
  }

  test('reports the first rows drawn for a query asked after the show', () => {
    const { clock, shows, trace } = page();
    trace.shown();
    clock.to(3);
    const run = trace.begin('');
    assert.ok(run);
    clock.to(20);
    run.answered();
    clock.to(26);
    run.painted();
    assert.deepEqual(shows, [report(20, 26)]);
  });

  test('rows of a query asked before the show aren’t the show’s', () => {
    const { shows, trace } = page();
    const before = trace.begin('');
    trace.shown();
    before?.answered();
    before?.painted();
    assert.deepEqual(shows, []);
    const after = trace.begin('');
    after?.answered();
    after?.painted();
    assert.equal(shows.length, 1);
  });

  test('a dropped query is passed over for the next one drawn, and a show is reported once', () => {
    const { clock, shows, trace } = page();
    trace.shown();
    const older = trace.begin('');
    const newer = trace.begin('');
    older?.answered();
    older?.dropped();
    older?.painted();
    clock.to(9);
    newer?.answered();
    clock.to(12);
    newer?.painted();
    assert.deepEqual(shows, [report(9, 12)]);
    const later = trace.begin('a');
    later?.answered();
    later?.painted();
    assert.equal(shows.length, 1);
  });

  test('a query asked for an older show isn’t taken for a newer one', () => {
    const { shows, trace } = page();
    trace.shown();
    const old = trace.begin('');
    trace.shown();
    old?.answered();
    old?.painted();
    assert.deepEqual(shows, []);
  });

  test('off, it reads no clock and sends nothing', () => {
    const { clock, sent, shows, trace } = page(false);
    trace.shown();
    assert.equal(trace.begin(''), null);
    assert.equal(clock.reads, 0);
    assert.deepEqual(sent, []);
    assert.deepEqual(shows, []);
  });
});
