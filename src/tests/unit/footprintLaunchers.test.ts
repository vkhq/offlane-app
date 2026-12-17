// SPDX-License-Identifier: GPL-3.0-or-later
// What the launchers' bench decides: the trace lines of the app, the core
// and the native launcher as their logs hold them, lined up by trace id;
// the measures taken from them; CPU from ps and top; the table; the keys it
// may post; and that the launcher-kind file is put back as it was, even
// when the run fails.
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  parsePsTimes,
  parseTopIdlew,
  psSeconds,
  useBetween,
} from '../../../scripts/footprint/cpu';
import {
  DEFAULT_HOTKEY,
  hotkeyInSettings,
  hotkeyKey,
  hotkeyWords,
  isKeyList,
  KEY,
  keysOf,
  POST_HOTKEY,
  POST_KEYS,
} from '../../../scripts/footprint/keys';
import {
  cellText,
  coreLogEntries,
  escapeBackMedian,
  firstReady,
  type KindResult,
  launchersFile,
  lineUp,
  logTime,
  markdownTable,
  nativeTraceLines,
  parseTraceLine,
  parseUnifiedLog,
  perKey,
  queryMedian,
  scrollDrops,
  showMedian,
  tableRows,
  traceLinesOf,
  untaken,
  viewMedian,
  within,
} from '../../../scripts/footprint/latency';
import {
  appPaths,
  Deadline,
  kindsOf,
  launcherPids,
  nameProcesses,
  OutOfTime,
  type Options,
  quitRunning,
  QUIT_WAIT,
  parseArgs,
  parsePs,
  gaugesOnText,
  showWayOf,
  Undos,
  withGaugesOn,
  withLauncherKind,
  withSetting,
} from '../../../scripts/footprint/measure';

const APP = '/Applications/Offlane.app';
const { executable: EXE, launcher: NATIVE } = appPaths(APP);

// What the app wrote on its output with OFFLANE_TRACE=launcher, as it
// writes it: its window lines and its trace lines, among others.
const APP_LOG = `[core] connected to the core at /Users/runner/Library/Application Support/Offlane/run/core.sock
offlane-window opened id=3 kind=launcher pid=4410
launcher-trace {"side":"classic","id":"e1e2e3e4","show":"menu","first":true,"at":1765965072000,"ms":{"hotkey":0,"shown":31.2,"asked":33,"answer":61.5,"paint":88.4}}
launcher-trace {"side":"classic","id":"a0b1c2d3","show":"menu","first":false,"at":1765965075000,"ms":{"hotkey":0,"shown":6.1,"asked":7,"answer":15.2,"paint":21.9}}
launcher-trace {"side":"classic","id":"a0b1c2d4","show":"menu","first":false,"at":1765965078000,"ms":{"hotkey":0,"shown":5.8,"asked":6.4,"answer":14.1,"paint":19.9}}
launcher-trace {"side":"classic","id":"3f9a0c21","q":"s","at":1765965080000.5,"ms":{"toMain":0.6,"toCore":1.1,"fromCore":3.9,"inPage":4.8,"paint":41.7}}
launcher-trace {"side":"classic","id":"3f9a0c22","q":"sa","at":1765965080700.5,"ms":{"toMain":0.5,"toCore":0.9,"fromCore":3.1,"inPage":3.9,"paint":22.3}}
launcher-trace {"side":"classic","id":"3f9a0c23","q":"s","at":1765965082000.5,"ms":{"toMain":0.6,"toCore":1.2,"fromCore":4.4,"inPage":5.1,"paint":45.7}}
launcher-trace {"side":"classic","id":"3f9a0c24","q":"sa","at":1765965082700.5,"ms":{"toMain":0.4,"toCore":0.8,"fromCore":2.9,"inPage":3.6,"paint":20.3}}
launcher-trace {"side":"classic","id":"3f9a0c25","q":"saf","at":1765965083000.1,"ms":{"toMain":0.4,"paint":30},"error":true}
launcher-trace {"side":"classic","id":"f1f2f3f4","view":"actions","at":1765965090000,"ms":{"paint":18.4}}
launcher-trace {"side":"classic","id":"f1f2f3f5","view":"main","at":1765965091000,"ms":{"paint":12}}
launcher-trace {"side":"classic","id":"f1f2f3f6","scroll":true,"at":1765965095000,"ms":{"scroll":990,"interval":16.7},"frames":58,"dropped":2}
[launcher] The icons couldn’t be read: timeout
`;

// The core's lines in core.log for the same queries.
const CORE_LOG = `2026-12-17T10:31:10.001Z info  core 1.51.0 starting (pid 4380)
2026-12-17T10:31:11.204Z info  A hello from pid 4410 was turned away for now.
2026-12-17T10:31:11.500Z info  Getting the launcher ready is taking a while; going on.
2026-12-17T10:31:11.950Z info  The launcher is ready (pid 4410).
2026-12-17T10:31:20.002Z info  launcher-trace {"side":"core","id":"3f9a0c21","q":"s","at":1765965080001.6,"ms":{"apps":0.4,"commands":0.2,"calc":0.1,"order":0.3,"sent":1.4}}
2026-12-17T10:31:20.702Z info  launcher-trace {"side":"core","id":"3f9a0c22","q":"sa","at":1765965080701.4,"ms":{"apps":0.3,"commands":0.2,"calc":0.1,"order":0.2,"sent":1.1}}
2026-12-17T10:31:21.003Z error Getting the launcher ready failed: no screen
`;

/** One entry as `log stream --style ndjson` writes it. */
const entry = (
  time: string,
  category: string,
  message: string,
  subsystem = 'app.offlane.launcher',
) =>
  JSON.stringify({
    traceID: 81_604_378_628,
    eventMessage: message,
    eventType: 'logEvent',
    source: null,
    formatString: '%{public}s',
    activityIdentifier: 0,
    subsystem,
    category,
    threadID: 1_210_427,
    senderImageUUID: '6C1D3A57-34F7-3C35-9C6F-0E8C0A2A3B10',
    processImagePath: NATIVE,
    senderImagePath: NATIVE,
    timestamp: time,
    machTimestamp: 1_243_520_301_927,
    messageType: 'Default',
    processImageUUID: '6C1D3A57-34F7-3C35-9C6F-0E8C0A2A3B10',
    processID: 4502,
    senderProgramCounter: 104_212,
    parentActivityIdentifier: 0,
    timezoneName: '',
  });

const NATIVE_LOG = [
  'Filtering the log data using "subsystem == "app.offlane.launcher""',
  entry('2026-12-17 10:41:10.120000+0000', 'core', 'Connected to the core.'),
  entry('2026-12-17 10:41:10.355000+0000', 'panel', 'Launcher ready.'),
  entry(
    '2026-12-17 10:41:20.031000+0000',
    'trace',
    'launcher-trace {"side":"native","id":"9c0d1e2f","q":"s","at":1765965680000.2,"ms":{"toSocket":2.1,"fromSocket":16.8,"laidOut":187.4}}',
  ),
  entry(
    '2026-12-17 10:41:20.731000+0000',
    'trace',
    'launcher-trace {"side":"native","id":"9c0d1e30","q":"sa","at":1765965680700.1,"ms":{"toSocket":1.4,"fromSocket":13.9,"laidOut":24.2}}',
  ),
  entry(
    '2026-12-17 10:41:21.000000+0000',
    'trace',
    'launcher-trace {"side":"native","id":"9c0d1e31","q":"safari","at":1765965681000,"ms":{"toSocket":135.2,"fromSocket":149.8,"laidOut":157.4}}',
  ),
  // Another subsystem's line with the same prefix isn't the launcher's.
  entry(
    '2026-12-17 10:41:21.100000+0000',
    'trace',
    'launcher-trace {"side":"native","id":"00000000","q":"x","at":1,"ms":{}}',
    'com.example.other',
  ),
  '{"broken json',
].join('\n');

describe('the trace lines of each side', () => {
  test('the app’s lines are read from its output, the others left', () => {
    const lines = traceLinesOf(APP_LOG);
    assert.equal(lines.length, 11);
    assert.deepEqual(lines[0], {
      side: 'classic',
      id: 'e1e2e3e4',
      show: 'menu',
      first: true,
      at: 1765965072000,
      ms: { hotkey: 0, shown: 31.2, asked: 33, answer: 61.5, paint: 88.4 },
    });
    assert.equal(lines[3].q, 's');
    assert.equal(lines[10].scroll, true);
    assert.equal(lines[10].dropped, 2);
  });

  test('the core’s are read from core.log, after its time and level', () => {
    const lines = traceLinesOf(CORE_LOG);
    assert.deepEqual(
      lines.map(({ side, id }) => `${side} ${id}`),
      ['core 3f9a0c21', 'core 3f9a0c22'],
    );
  });

  test('native’s are read from the unified log, its own subsystem and category only', () => {
    const entries = parseUnifiedLog(NATIVE_LOG);
    assert.equal(entries.length, 6);
    assert.equal(entries[1].time, Date.UTC(2026, 11, 17, 10, 41, 10, 355));
    const lines = nativeTraceLines(entries);
    assert.deepEqual(
      lines.map(({ id, q, ms }) => [id, q, ms.laidOut]),
      [
        ['9c0d1e2f', 's', 187.4],
        ['9c0d1e30', 'sa', 24.2],
        ['9c0d1e31', 'safari', 157.4],
      ],
    );
  });

  test('a line that isn’t a trace line’s gives nothing', () => {
    for (const bad of [
      'launcher-trace not json',
      'launcher-trace {"side":"other","id":"3f9a0c21","at":1,"ms":{}}',
      'launcher-trace {"side":"core","id":"XYZ","at":1,"ms":{}}',
      'launcher-trace {"side":"core","id":"3f9a0c21","at":"1","ms":{}}',
      'nothing here',
    ]) {
      assert.equal(parseTraceLine(bad), null, bad);
    }
  });

  test('a time from log, with its zone, in epoch ms', () => {
    assert.equal(
      logTime('2026-12-17 11:41:10.355000+0100'),
      Date.UTC(2026, 11, 17, 10, 41, 10, 355),
    );
    assert.equal(logTime('yesterday'), null);
  });

  test('the sides of one query line up by its trace id', () => {
    const lined = lineUp([
      ...traceLinesOf(APP_LOG),
      ...traceLinesOf(CORE_LOG),
      ...nativeTraceLines(parseUnifiedLog(NATIVE_LOG)),
    ]);
    const query = lined.get('3f9a0c21');
    assert.equal(query?.classic?.ms.paint, 41.7);
    assert.equal(query?.core?.ms.sent, 1.4);
    assert.equal(query?.native, undefined);
    assert.equal(lined.get('9c0d1e31')?.native?.ms.laidOut, 157.4);
    assert.equal(lined.get('9c0d1e31')?.classic, undefined);
  });
});

describe('the measures taken from the lines', () => {
  const classic = traceLinesOf(APP_LOG);
  const native = nativeTraceLines(parseUnifiedLog(NATIVE_LOG));

  test('a query’s time to rows drawn, by each launcher’s last point', () => {
    assert.equal(queryMedian(classic, 'classic', 's'), 43.7);
    assert.equal(queryMedian(classic, 'classic', 'sa'), 21.3);
    assert.equal(queryMedian(native, 'native', 's'), 187.4);
    // A query that failed isn't a time.
    assert.deepEqual(queryMedian(classic, 'classic', 'saf'), {
      notTaken: 'no classic trace line for “saf”',
    });
    // Nor is one side's line the other's.
    assert.deepEqual(queryMedian(classic, 'native', 's'), {
      notTaken: 'no native trace line for “s”',
    });
  });

  test('Esc back to the search: only a change that followed an Esc', () => {
    const lines = [
      ...classic,
      ...traceLinesOf(
        'launcher-trace {"side":"classic","id":"f1f2f3f6","view":"main","at":1765965092000,"ms":{"paint":30}}',
      ),
    ];
    // The change at …91000 came after an Esc the bench posted; the one at
    // …92000 after another key (↵ on a row, say), so it isn't counted.
    const escapes = [{ from: 1765965090900, to: 1765965091050 }];
    assert.equal(escapeBackMedian(lines, 'classic', escapes), 12);
    assert.deepEqual(escapeBackMedian(lines, 'classic', []), {
      notTaken: 'no classic trace line for Esc back to the search',
    });
    // A change to another view after an Esc isn't one back to the search.
    assert.deepEqual(
      escapeBackMedian(lines, 'classic', [
        { from: 1765965089900, to: 1765965090050 },
      ]),
      { notTaken: 'no classic trace line for Esc back to the search' },
    );
  });

  test('only the lines within a stretch of the bench', () => {
    const early = within(classic, { from: 1765965080000, to: 1765965081000 });
    assert.equal(queryMedian(early, 'classic', 's'), 41.7);
  });

  test('a show, cold and warm, to its first frame', () => {
    assert.equal(showMedian(classic, 'classic', true), 88.4);
    assert.equal(showMedian(classic, 'classic', false), 20.9);
    assert.deepEqual(showMedian(native, 'native', true), {
      notTaken: 'no native trace line for a first show',
    });
  });

  test('a view’s first frame, and a scroll’s frames dropped', () => {
    assert.equal(viewMedian(classic, 'classic', 'actions'), 18.4);
    assert.equal(viewMedian(classic, 'classic', 'main'), 12);
    assert.deepEqual(viewMedian(classic, 'classic', 'grid'), {
      notTaken: 'no classic trace line for the grid view',
    });
    const scroll = scrollDrops(classic, 'classic');
    assert.ok(Math.abs((scroll.dropped as number) - (2 / 60) * 100) < 1e-9);
    assert.equal(scroll.hz, 60);
    assert.deepEqual(scrollDrops(native, 'native'), {
      dropped: { notTaken: 'no native trace line for a scroll' },
      hz: null,
    });
  });

  test('a long query, per key', () => {
    assert.deepEqual(perKey(native, 'native', 'sa'), [187.4, 24.2]);
  });

  test('the first line saying the launcher is ready', () => {
    const core = coreLogEntries(CORE_LOG);
    assert.equal(core.length, 7);
    assert.equal(
      firstReady(core.filter((e) => /launcher/i.test(e.message))),
      Date.parse('2026-12-17T10:31:11.950Z'),
    );
    assert.equal(
      firstReady(parseUnifiedLog(NATIVE_LOG)),
      Date.UTC(2026, 11, 17, 10, 41, 10, 355),
    );
    assert.equal(
      firstReady([{ time: 1, message: 'Getting ready failed' }]),
      null,
    );
  });

  test('a line saying the launcher couldn’t be got ready isn’t its ready line', () => {
    // As the core writes them when a screen joins before the launcher is.
    const core = coreLogEntries(
      [
        '2026-12-17T10:31:11.100Z info  The launcher’s screen couldn’t be got ready: Error: The launcher isn’t ready',
        "2026-12-17T10:31:11.200Z info  The launcher's screen couldn't be got ready: Error: The launcher isn't ready",
        '2026-12-17T10:31:11.300Z info  The launcher can’t be ready yet.',
        '2026-12-17T10:31:11.950Z info  The launcher is ready (pid 4410).',
      ].join('\n'),
    );
    assert.equal(firstReady(core), Date.parse('2026-12-17T10:31:11.950Z'));
  });
});

describe('CPU', () => {
  test('ps’s time column, in seconds', () => {
    assert.equal(psSeconds('0:01.23'), 1.23);
    assert.equal(psSeconds('12:34.56'), 754.56);
    assert.equal(psSeconds('1:02:03.45'), 3723.45);
    assert.equal(psSeconds('2-01:02:03'), 176_523);
    assert.equal(psSeconds('soon'), null);
    const times = parsePsTimes(' 4410   0:03.12\n 4502   0:00.41\ngarbage\n');
    assert.deepEqual(
      [...times],
      [
        [4410, 3.12],
        [4502, 0.41],
      ],
    );
  });

  test('top’s idle wakeups, from its table only', () => {
    const top = `Processes: 512 total, 3 running, 509 sleeping, 2468 threads
2026/12/17 10:41:12
Load Avg: 1.87, 2.10, 2.15
CPU usage: 5.26% user, 10.52% sys, 84.21% idle
SharedLibs: 512M resident, 98M data, 64M linkedit.
MemRegions: 158623 total, 5236M resident, 210M private, 2087M shared.
PhysMem: 15G used (2066M wired, 1046M compressor), 1084M unused.
VM: 238T vsize, 4683M framework vsize, 0(0) swapins, 0(0) swapouts.
Networks: packets: 3141/2M in, 2718/1M out.
Disks: 512094/9G read, 316624/6G written.

PID    IDLEW
4502   1203
4410   48K+
4380*  7
1      notanumber
`;
    assert.deepEqual(
      [...parseTopIdlew(top)],
      [
        [4502, 1203],
        [4410, 48_000],
        [4380, 7],
      ],
    );
  });

  test('use between two readings, per name and in all', () => {
    const named = [
      { pid: 1, name: 'main' },
      { pid: 2, name: 'native launcher' },
      { pid: 3, name: 'core' },
      // Started between the readings: left out.
      { pid: 4, name: 'core worker' },
    ];
    const use = useBetween(
      named,
      {
        start: new Map([
          [1, 10],
          [2, 1],
          [3, 5],
        ]),
        end: new Map([
          [1, 10.6],
          [2, 1.03],
          [3, 5.3],
          [4, 1],
        ]),
      },
      {
        start: new Map([[2, 100]]),
        end: new Map([[2, 130]]),
      },
      60,
    );
    assert.ok(Math.abs(use.byName['native launcher'].percent - 0.05) < 1e-9);
    assert.ok(
      Math.abs((use.byName['native launcher'].wakeups ?? 0) - 0.5) < 1e-9,
    );
    assert.equal(use.byName.main.wakeups, null);
    assert.equal(use.byName['core worker'], undefined);
    assert.ok(Math.abs(use.total.seconds - 0.93) < 1e-9);
    assert.ok(Math.abs(use.total.percent - 1.55) < 1e-9);
  });
});

describe('the table', () => {
  const classic: KindResult = {
    ...untaken('unused'),
    memory: {
      S1: { launcher: 61.2, all: 212.4 },
      'S2+5': { launcher: 70.1, all: 230 },
      'S2+60': { launcher: 64, all: 219.8 },
      Q50: { launcher: 75.5, all: 240.2 },
    },
    show: { cold: 88.4, warm: 20.9 },
    firstLetter: {
      s: { first: 43.7, later: 21.3 },
      z: { first: 40, later: 22 },
    },
    typingCpu: 1.2,
  };
  const native: KindResult = {
    ...untaken('native 0.9.2 writes no such line'),
    memory: {
      S1: { launcher: 25.5, all: 140 },
      'S2+5': { launcher: 41, all: 151 },
      'S2+60': { launcher: 30, all: 142 },
      Q50: { launcher: 32, all: 145 },
    },
    show: { cold: 120, warm: 35 },
    firstLetter: {
      s: { first: 187.4, later: 24.2 },
      z: { first: 30, later: 25 },
    },
    typingCpu: 1.0,
    burst: {
      safari: { 5: 157.4, 80: 26 },
      'weather tokyo': { 5: 85.8, 80: 24 },
    },
  };
  const rows = tableRows(classic, native);
  const row = (what: string) => {
    const found = rows.find((r) => r.what === what);
    assert.ok(found, what);
    return found;
  };

  test('each budget is judged on the native launcher', () => {
    assert.equal(
      row('Memory, S1 rest (hidden, 60 s settled): launcher process').ok,
      true,
    );
    assert.equal(
      row('Memory, S2 + 5 s after one show: launcher process').ok,
      false,
    );
    assert.equal(
      row('Memory, S2 + 5 s after one show: all of Offlane').ok,
      false,
    );
    assert.equal(
      row('Show, to first frame: cold (first after start)').ok,
      true,
    );
    assert.equal(row('Show, to first frame: warm').ok, false);
    // 187.4 is more than 1.5× the later key's 24.2.
    assert.equal(row('First letter “s” from the empty query').ok, false);
    // 30 is within 1.5× 25 and no slower than Classic’s 40.
    assert.equal(row('First letter “z” from the empty query').ok, true);
    assert.equal(
      row('CPU time while typing 20 queries: all of Offlane').ok,
      true,
    );
    // 157.4 against a single key's 24.2.
    assert.equal(row('Burst “safari”, keys 5 ms apart: last key').ok, false);
    assert.equal(row('Burst “safari”, keys 80 ms apart: last key').ok, true);
    // Nothing to judge where native wasn't taken.
    assert.equal(row('⌘K actions, to first frame').ok, null);
  });

  test('at rest, gauges off and on alike: the launcher and all of Offlane', () => {
    const resting: KindResult = {
      ...native,
      rest: {
        gaugesOff: {
          launcherCpu: 0.05,
          launcherWakeups: 0.4,
          allCpu: 0.3,
          allWakeups: 6,
        },
        // Drawn by the launcher's process: it is seen there, and in all.
        gaugesOn: {
          launcherCpu: 0.4,
          launcherWakeups: 2.5,
          allCpu: 1.1,
          allWakeups: 9,
        },
      },
    };
    const rested = tableRows(classic, resting);
    const at = (what: string) => rested.find((r) => r.what === what);
    for (const gauges of ['off', 'on']) {
      for (const what of [
        `CPU at rest, 60 s, gauges ${gauges}: launcher process`,
        `Idle wakeups at rest, gauges ${gauges}: launcher process`,
        `CPU at rest, 60 s, gauges ${gauges}: all of Offlane`,
        `Idle wakeups at rest, gauges ${gauges}: all of Offlane`,
      ]) {
        assert.ok(at(what), what);
      }
    }
    assert.equal(
      at('CPU at rest, 60 s, gauges off: launcher process')?.ok,
      true,
    );
    assert.equal(
      at('CPU at rest, 60 s, gauges on: launcher process')?.ok,
      false,
    );
    assert.equal(
      at('Idle wakeups at rest, gauges on: launcher process')?.ok,
      false,
    );
    assert.equal(
      at('CPU at rest, 60 s, gauges on: all of Offlane')?.native,
      1.1,
    );
    // Classic's gauges weren't taken here, and say so.
    assert.deepEqual(
      at('CPU at rest, 60 s, gauges on: all of Offlane')?.classic,
      {
        notTaken: 'unused',
      },
    );
  });

  test('a measure not taken says why, never a 0', () => {
    const scroll = row('Scrolling 500 file rows: frames dropped');
    assert.equal(
      cellText(scroll.native, scroll.unit),
      'not taken: native 0.9.2 writes no such line',
    );
    assert.equal(cellText(null, 'ms'), 'not run');
    assert.equal(cellText(12.34, 'ms'), '12.3 ms');
  });

  test('Markdown: one row a measure, Classic, Native and the budget', () => {
    const table = markdownTable(rows);
    const lines = table.split('\n');
    assert.equal(
      lines[0],
      '| Measure | What | Classic | Native | Budget (native) |',
    );
    assert.equal(lines.length, rows.length + 2);
    assert.ok(
      lines.includes(
        '| Show | Show, to first frame: warm | 20.9 ms | 35.0 ms ❌ | < 30 ms |',
      ),
    );
    assert.ok(
      lines.includes(
        '| Memory | Memory, S1 rest (hidden, 60 s settled): launcher process | 61.2 MB | 25.5 MB ✅ | < 40 MB |',
      ),
    );
    // A pipe in a reason can't break the table.
    const piped = markdownTable(tableRows(null, untaken('a | b')).slice(1, 2));
    assert.match(piped, /not taken: a \\\| b/);
    // Nor can a backslash before a pipe undo the pipe's escape.
    const slashed = markdownTable(
      tableRows(null, untaken('a \\| b \\ c')).slice(1, 2),
    );
    assert.match(slashed, /not taken: a \\\\\\\| b \\\\ c \|/);
  });

  test('one launcher alone leaves the other’s column not run', () => {
    const alone = tableRows(classic, null);
    assert.ok(alone.every((r) => r.native === null && r.ok === null));
    const file = launchersFile('1.12.0', new Date(0), { classic }, alone);
    assert.deepEqual(file.launchers, ['classic']);
    assert.equal(file.when, '1970-01-01T00:00:00.000Z');
  });
});

describe('the launchers chosen', () => {
  test('--launcher takes classic, native or both, and nothing else', () => {
    const parsed = parseArgs(['--launcher', 'both'], '/work') as Options;
    assert.equal(parsed.launcher, 'both');
    assert.deepEqual(kindsOf('both'), ['classic', 'native']);
    assert.deepEqual(kindsOf('native'), ['native']);
    assert.match(
      (parseArgs(['--launcher', 'electron'], '/work') as { error: string })
        .error,
      /classic, native or both/,
    );
    assert.match(
      (
        parseArgs(['--launcher', 'native', '--resting'], '/work') as {
          error: string;
        }
      ).error,
      /different things/,
    );
  });

  test('the native launcher’s process is Offlane’s, by its whole path', () => {
    const procs = parsePs(
      [
        `  4410     1 ${EXE}`,
        `  4502     1 ${NATIVE}`,
        `  4503     1 ${NATIVE}-copy`,
        `  4600  4502 /usr/libexec/helper`,
        `  4700     1 /Applications/Other.app/Contents/MacOS/Offlane Launcher`,
      ].join('\n'),
    );
    assert.deepEqual(launcherPids(procs, NATIVE), [4502]);
    assert.deepEqual(nameProcesses(procs, EXE, new Map(), NATIVE), [
      { pid: 4410, name: 'main' },
      { pid: 4502, name: 'native launcher' },
      { pid: 4600, name: 'other' },
    ]);
    // Without the native launcher's program, it isn't looked for.
    assert.deepEqual(nameProcesses(procs, EXE, new Map()), [
      { pid: 4410, name: 'main' },
    ]);
  });
});

describe('the keys posted', () => {
  test('the bench’s text as key codes, and nothing it can’t type', () => {
    assert.deepEqual(keysOf('sa z'), [
      { code: 1 },
      { code: 0 },
      { code: 49 },
      { code: 6 },
    ]);
    assert.throws(() => keysOf('Safari'), /doesn’t type “S”/);
    assert.throws(() => keysOf('a;b'), /doesn’t type “;”/);
  });

  test('only known keys and modifiers may be posted', () => {
    assert.ok(isKeyList([KEY.actions, KEY.escape, ...keysOf('weather tokyo')]));
    assert.ok(!isKeyList([{ code: 999 }]));
    assert.ok(!isKeyList([{ code: 0, flags: 0x10000 }]));
    assert.ok(isKeyList([{ code: 49, flags: 0x80000 | 0x100000 }]));
    assert.ok(!isKeyList('a'));
    assert.ok(!isKeyList(Array.from({ length: 201 }, () => KEY.escape)));
  });
});

describe('the launcher-kind file', () => {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'kind-')));
  after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'launcher-kind');

  test('says the kind while the run lasts, and is put back after a failing run', async () => {
    writeFileSync(file, 'classic\n', { mode: 0o640 });
    let during = '';
    await assert.rejects(
      withLauncherKind(file, 'native', async () => {
        during = readFileSync(file, 'utf8');
        assert.equal(lstatSync(file).mode & 0o777, 0o600);
        throw new Error('the app didn’t start');
      }),
      /the app didn’t start/,
    );
    assert.equal(during, 'native');
    assert.equal(readFileSync(file, 'utf8'), 'classic\n');
    assert.equal(lstatSync(file).mode & 0o777, 0o640);
  });

  test('is removed again when there was none, after a good run too', async () => {
    rmSync(file, { force: true });
    const answer = await withLauncherKind(file, 'classic', async () => {
      assert.equal(readFileSync(file, 'utf8'), 'classic');
      return 7;
    });
    assert.equal(answer, 7);
    assert.equal(existsSync(file), false);
  });

  test('a link is left alone and nothing runs', async () => {
    const target = path.join(folder, 'elsewhere');
    writeFileSync(target, 'keep');
    symlinkSync(target, file);
    let ran = false;
    await assert.rejects(
      withLauncherKind(file, 'native', async () => {
        ran = true;
      }),
      /isn’t a plain file/,
    );
    assert.equal(ran, false);
    assert.equal(readFileSync(target, 'utf8'), 'keep');
    assert.ok(lstatSync(file).isSymbolicLink());
    rmSync(file);
  });

  test('a folder in its place is left alone and nothing runs', async () => {
    mkdirSync(file);
    let ran = false;
    await assert.rejects(
      withLauncherKind(file, 'native', async () => {
        ran = true;
      }),
      /isn’t a plain file/,
    );
    assert.equal(ran, false);
    assert.ok(lstatSync(file).isDirectory());
    rmSync(file, { recursive: true });
  });
});

describe('the hotkey posted to show a launcher', () => {
  test('an accelerator as a key with its modifiers', () => {
    assert.deepEqual(hotkeyKey(DEFAULT_HOTKEY), { code: 49, flags: 0x80000 });
    assert.deepEqual(hotkeyKey('Command+Shift+K'), {
      code: 40,
      flags: 0x100000 | 0x20000,
    });
    assert.equal(hotkeyWords(hotkeyKey('Alt+Space')!), '⌥Space');
    assert.equal(hotkeyWords(hotkeyKey('Control+Option+K')!), '⌃⌥K');
    // A key alone, an unknown modifier or key, can't be pressed.
    for (const bad of ['Space', 'Hyper+Space', 'Alt+F13', 'Alt+;', '']) {
      assert.equal(hotkeyKey(bad), null, bad);
    }
  });

  test('read from launcher.json as the core keeps it, else the default', () => {
    assert.equal(
      hotkeyInSettings('{"v":1,"settings":{"hotkey":"Command+Space"}}'),
      'Command+Space',
    );
    assert.equal(hotkeyInSettings('{"v":1,"settings":{}}'), DEFAULT_HOTKEY);
    assert.equal(hotkeyInSettings(null), DEFAULT_HOTKEY);
    assert.equal(hotkeyInSettings('not json'), DEFAULT_HOTKEY);
  });

  test('the table says how each launcher was shown', () => {
    const shown = tableRows(
      {
        ...untaken('x'),
        shownBy:
          '⌥Space posted to the session, with the app frontmost (GitHub’s Mac)',
      },
      untaken(
        'needs GitHub’s Mac (the hotkey is posted system-wide only there)',
      ),
    )[0];
    assert.equal(shown.what, 'Shown by');
    assert.equal(
      cellText(shown.classic, shown.unit),
      '⌥Space posted to the session, with the app frontmost (GitHub’s Mac)',
    );
    assert.equal(
      cellText(shown.native, shown.unit),
      'not shown: needs GitHub’s Mac (the hotkey is posted system-wide only there)',
    );
  });
});

describe('how the panel is shown, and where', () => {
  test('the hotkey goes to the session only on GitHub’s Mac', () => {
    assert.deepEqual(showWayOf({ GITHUB_ACTIONS: 'true' }), { way: 'session' });
    for (const env of [{}, { GITHUB_ACTIONS: 'false' }, { CI: 'true' }]) {
      assert.deepEqual(showWayOf(env), {
        notTaken:
          'needs GitHub’s Mac (the hotkey is posted system-wide only there)',
      });
    }
  });

  test('the hotkey is posted to the session with the launcher in front', () => {
    // The launcher's own process is brought forward, and no key is posted
    // unless it came.
    assert.match(POST_HOTKEY, /runningApplicationWithProcessIdentifier\(pid\)/);
    assert.match(POST_HOTKEY, /activateWithOptions\(2\)/);
    assert.match(POST_HOTKEY, /if \(front\(\) !== pid\) \{\s*throw new Error/);
    // 1 is kCGSessionEventTap: the session, where a registered hot key
    // fires; never the HID tap, and never by pid.
    assert.match(POST_HOTKEY, /\$\.CGEventPost\(1, event\)/);
    assert.doesNotMatch(POST_HOTKEY, /CGEventPost\(0|CGEventPostToPid/);
    // Every other key goes to the launcher's process alone.
    assert.match(POST_KEYS, /CGEventPostToPid/);
    assert.doesNotMatch(POST_KEYS, /CGEventPost\(/);
  });
});

describe('the time the bench has', () => {
  /** A clock that moves only as the bench waits. */
  const fakeClock = () => {
    const clock = { now: 1000, waited: [] as number[] };
    return {
      clock,
      deadline: (ms: number) =>
        new Deadline({
          end: clock.now + ms,
          what: 'the native launcher’s 16 minutes',
          now: () => clock.now,
          sleep: async (wait) => {
            clock.waited.push(wait);
            clock.now += wait;
          },
        }),
    };
  };

  test('a wait inside the time waits', async () => {
    const { clock, deadline } = fakeClock();
    const time = deadline(10_000);
    await time.wait(4000);
    await time.wait(6000);
    assert.deepEqual(clock.waited, [4000, 6000]);
    assert.equal(time.left(), 0);
  });

  test('a wait past the deadline fails at once, saying why', async () => {
    const { clock, deadline } = fakeClock();
    const time = deadline(10_000);
    await time.wait(9000);
    await assert.rejects(time.wait(2000), (error: unknown) => {
      assert.ok(error instanceof OutOfTime);
      assert.equal(
        (error as Error).message,
        'the native launcher’s 16 minutes ran out of time',
      );
      return true;
    });
    // Nothing was waited for it.
    assert.deepEqual(clock.waited, [9000]);
    assert.doesNotThrow(() => time.check());
    clock.now += 1000;
    assert.throws(() => time.check(), OutOfTime);
  });

  test('a program may run at most what is left, and a second at least', () => {
    const { clock, deadline } = fakeClock();
    const time = deadline(60_000);
    assert.equal(time.limit(30_000), 30_000);
    clock.now += 50_000;
    assert.equal(time.limit(30_000), 10_000);
    clock.now += 20_000;
    assert.equal(time.left(), 0);
    assert.equal(time.limit(30_000), 1000);
  });
});

describe('what the bench puts back', () => {
  test('undos run once, newest first, each whatever the others do', () => {
    const undos = new Undos();
    const done: string[] = [];
    undos.add(() => void done.push('first'));
    undos.add(() => {
      throw new Error('broken');
    });
    const drop = undos.add(() => void done.push('dropped'));
    undos.add(() => void done.push('last'));
    drop();
    undos.runAll();
    undos.runAll();
    assert.deepEqual(done, ['last', 'first']);
  });

  test('the native launcher’s trace default is put back after a failing run, and at a stop', async () => {
    // A stand-in for `defaults` on app.offlane.launcher OfflaneTrace.
    let stored: string | null = 'custom';
    const setting = {
      read: () => stored,
      write: (value: string | null) => {
        stored = value;
      },
    };
    const undos = new Undos();
    await assert.rejects(
      withSetting(setting, null, undos, async () => {
        assert.equal(stored, null);
        setting.write('launcher');
        throw new Error('the app didn’t start');
      }),
      /didn’t start/,
    );
    assert.equal(stored, 'custom');
    // Nothing is left to undo once it was put back.
    stored = 'later';
    undos.runAll();
    assert.equal(stored, 'later');

    // Stopped part-way (^C), the stop puts it back.
    stored = null;
    let stop: () => void = () => {};
    const running = withSetting(setting, 'launcher', undos, async () => {
      await new Promise<void>((resolve) => {
        stop = resolve;
      });
    });
    assert.equal(stored, 'launcher');
    undos.runAll();
    assert.equal(stored, null);
    stop();
    await running;
  });
});

describe('the menu bar gauges, on for a stretch', () => {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'gauges-')));
  after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'launcher.json');
  const SETTINGS =
    '{"v":1,"frecency":{"app:safari":[3,1765965072000]},"settings":{"hotkey":"Alt+Space","menuBarGauges":[]}}\n';

  test('set as the core stores them, everything else kept', () => {
    assert.deepEqual(JSON.parse(gaugesOnText(SETTINGS)), {
      v: 1,
      frecency: { 'app:safari': [3, 1765965072000] },
      settings: {
        hotkey: 'Alt+Space',
        menuBarGauges: ['cpu', 'memory', 'network'],
      },
    });
    assert.deepEqual(JSON.parse(gaugesOnText(null)), {
      v: 1,
      settings: { menuBarGauges: ['cpu', 'memory', 'network'] },
    });
    assert.throws(() => gaugesOnText('{"v":2}'), /layout/);
    assert.throws(() => gaugesOnText('[1]'), /layout/);
    assert.throws(() => gaugesOnText('{oops'), /can’t be read/);
  });

  test('put back after a failing run, once the core is stopped', async () => {
    writeFileSync(file, SETTINGS, { mode: 0o600 });
    const steps: string[] = [];
    await assert.rejects(
      withGaugesOn(
        file,
        new Undos(),
        {
          stopped: async () => {
            // The file still says on while the core is being stopped.
            steps.push(`stopped ${readFileSync(file, 'utf8').includes('cpu')}`);
          },
          stoppedNow: () => {},
        },
        async () => {
          steps.push('run');
          throw new Error('no CPU time read');
        },
      ),
      /no CPU time read/,
    );
    assert.deepEqual(steps, ['run', 'stopped true']);
    assert.equal(readFileSync(file, 'utf8'), SETTINGS);
    assert.equal(lstatSync(file).mode & 0o777, 0o600);
  });

  test('removed again when there was none', async () => {
    rmSync(file, { force: true });
    await withGaugesOn(
      file,
      new Undos(),
      { stopped: async () => {}, stoppedNow: () => {} },
      async () => {
        assert.match(readFileSync(file, 'utf8'), /menuBarGauges/);
      },
    );
    assert.equal(existsSync(file), false);
  });

  test('a file of another layout is left as it was', async () => {
    writeFileSync(file, '{"v":2}');
    let ran = false;
    await assert.rejects(
      withGaugesOn(
        file,
        new Undos(),
        { stopped: async () => {}, stoppedNow: () => {} },
        async () => {
          ran = true;
        },
      ),
      /layout/,
    );
    assert.equal(ran, false);
    assert.equal(readFileSync(file, 'utf8'), '{"v":2}');
  });

  test('a stop part-way stops the core, then puts the file back', async () => {
    writeFileSync(file, SETTINGS);
    const undos = new Undos();
    const steps: string[] = [];
    let finish: () => void = () => {};
    const running = withGaugesOn(
      file,
      undos,
      {
        stopped: async () => {},
        stoppedNow: () => {
          steps.push(
            `core stopped ${readFileSync(file, 'utf8').includes('cpu')}`,
          );
        },
      },
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    undos.runAll();
    assert.deepEqual(steps, ['core stopped true']);
    assert.equal(readFileSync(file, 'utf8'), SETTINGS);
    finish();
    await running;
  });
});

describe('an Offlane already running when the bench starts', () => {
  /** A Mac whose Offlane goes `quitAfter` ms after it is asked to quit
   *  (never, for null), and at once when killed. */
  const fakeMac = (quitAfter: number | null, killable = true) => {
    const mac = {
      now: 0,
      pids: [41, 42],
      asked: null as number | null,
      killed: [] as number[],
    };
    return {
      mac,
      running: {
        pids: async () => {
          if (
            mac.asked !== null &&
            quitAfter !== null &&
            mac.now >= mac.asked + quitAfter
          ) {
            mac.pids = [];
          }
          return [...mac.pids];
        },
        quit: async () => {
          mac.asked = mac.now;
        },
        kill: (pids: readonly number[]) => {
          mac.killed.push(...pids);
          if (killable) mac.pids = [];
        },
        wait: async (ms: number) => {
          mac.now += ms;
        },
        now: () => mac.now,
      },
    };
  };
  const onGitHub = { GITHUB_ACTIONS: 'true' };

  test('on a person’s Mac the bench refuses and touches nothing', async () => {
    const { mac, running } = fakeMac(0);
    assert.equal(
      await quitRunning({}, running),
      'Offlane is running. Quit it first (⌘⌥Q).',
    );
    assert.equal(mac.asked, null);
    assert.deepEqual(mac.killed, []);
    assert.deepEqual(mac.pids, [41, 42]);
  });

  test('on GitHub’s Mac it is asked to quit, and waited for', async () => {
    const { mac, running } = fakeMac(3000);
    assert.equal(await quitRunning(onGitHub, running), null);
    assert.equal(mac.asked, 0);
    assert.deepEqual(mac.killed, []);
    assert.ok(mac.now >= 3000 && mac.now < QUIT_WAIT.asked);
  });

  test('on GitHub’s Mac it is killed if still there after 30 s', async () => {
    const { mac, running } = fakeMac(null);
    assert.equal(await quitRunning(onGitHub, running), null);
    assert.deepEqual(mac.killed, [41, 42]);
    assert.ok(mac.now >= QUIT_WAIT.asked);
  });

  test('one that outlives being killed is said, not run beside', async () => {
    const { running } = fakeMac(null, false);
    assert.equal(
      await quitRunning(onGitHub, running),
      'Offlane kept running after it was quit and then killed.',
    );
  });

  test('none running: nothing is asked, anywhere', async () => {
    for (const env of [{}, onGitHub]) {
      const { mac, running } = fakeMac(0);
      mac.pids = [];
      assert.equal(await quitRunning(env, running), null);
      assert.equal(mac.asked, null);
    }
  });
});
