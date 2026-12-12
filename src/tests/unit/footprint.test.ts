// SPDX-License-Identifier: GPL-3.0-or-later
// What the footprint bench decides: its options, which process is which
// (from its arguments and the app's window log), what footprint said, the
// median over the rounds, the budget, what shows on screen, and when Esc
// may be posted. Also the window log's own lines, written by main.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  appPaths,
  appPids,
  CLOSE_WINDOWS,
  helperName,
  isAppCommand,
  mayPostEsc,
  median,
  nameProcesses,
  OPEN_LAUNCHER,
  type Options,
  parseArgs,
  parseFootprint,
  parseKeys,
  parsePs,
  parseScreenWindows,
  report,
  resultFile,
  results,
  type Sample,
  sampleOf,
  sawIndex,
  screenState,
  stateShows,
  USAGE,
  windowsFromLog,
} from '../../../scripts/footprint/measure';
import {
  logWindowLife,
  parseWindowLine,
  WINDOW_LOG_PREFIX,
  windowLine,
} from '../../main/windowLog';
import { PANEL_WIDTH } from '../../shared/launcher/size';

const APP = '/Applications/Offlane.app';
const EXE = `${APP}/Contents/MacOS/Offlane`;
const HELPER = `${APP}/Contents/Frameworks/Offlane Helper.app/Contents/MacOS/Offlane Helper`;
const RENDERER = `${APP}/Contents/Frameworks/Offlane Helper (Renderer).app/Contents/MacOS/Offlane Helper (Renderer)`;
const GPU = `${APP}/Contents/Frameworks/Offlane Helper (GPU).app/Contents/MacOS/Offlane Helper (GPU)`;

const parsed = (argv: string[]) => parseArgs(argv, '/work') as Options;
const refused = (argv: string[]) => {
  const answer = parseArgs(argv, '/work');
  assert.ok('error' in answer, JSON.stringify(answer));
  return answer.error;
};

describe('the bench’s options', () => {
  test('by default: the installed app, three rounds, no budget, no file', () => {
    assert.deepEqual(parsed([]), {
      app: APP,
      rounds: 3,
      budget: null,
      out: null,
      sudo: false,
    });
  });

  test('each option is read, paths against the folder it runs in', () => {
    assert.deepEqual(
      parsed([
        '--app',
        'out/Offlane.app',
        '--rounds',
        '5',
        '--budget',
        '550',
        '--out',
        'bench/footprint.json',
        '--sudo',
      ]),
      {
        app: '/work/out/Offlane.app',
        rounds: 5,
        budget: 550,
        out: '/work/bench/footprint.json',
        sudo: true,
      },
    );
  });

  test('anything else is refused, and --help gives the usage', () => {
    assert.equal(refused(['--help']), USAGE);
    assert.match(refused(['--rounds', '0']), /1 to 20/);
    assert.match(refused(['--rounds', 'three']), /1 to 20/);
    assert.match(refused(['--budget', '-5']), /whole number/);
    assert.match(refused(['--budget', '5.5']), /whole number/);
    assert.match(refused(['--app']), /needs a value/);
    assert.match(refused(['--wait', '1']), /isn't known/);
  });

  test('the program inside the app, and the app around the program', () => {
    assert.deepEqual(appPaths(APP), { executable: EXE, bundle: APP });
    assert.deepEqual(appPaths(EXE), { executable: EXE, bundle: APP });
  });
});

describe('the window log', () => {
  test('a line is read back as it was written', () => {
    const event = {
      event: 'opened',
      kind: 'launcher',
      id: 3,
      pid: 4321,
    } as const;
    const line = windowLine(event);
    assert.ok(line.startsWith(WINDOW_LOG_PREFIX));
    assert.deepEqual(parseWindowLine(line), event);
    // As the log has it, after anything printed before it on the line.
    assert.deepEqual(parseWindowLine(`12:00:01 ${line}`), event);
  });

  test('anything not quite a window line is no event', () => {
    for (const line of [
      'launcher-trace {"side":"classic"}',
      `${WINDOW_LOG_PREFIX}not json`,
      `${WINDOW_LOG_PREFIX}{"event":"moved","kind":"main","id":1,"pid":2}`,
      `${WINDOW_LOG_PREFIX}{"event":"opened","kind":"tray","id":1,"pid":2}`,
      `${WINDOW_LOG_PREFIX}{"event":"opened","kind":"main","id":1,"pid":0}`,
      `${WINDOW_LOG_PREFIX}{"event":"opened","kind":"main","id":"1","pid":2}`,
      `${WINDOW_LOG_PREFIX}null`,
    ]) {
      assert.equal(parseWindowLine(line), null, line);
    }
  });

  /** A window and its page, as far as the log needs them. */
  function fakeWindow(id: number) {
    const page: Record<string, () => void> = {};
    let closed: (() => void) | null = null;
    let pid = 0;
    let destroyed = false;
    const window = {
      webContents: {
        id,
        on: (name: string, listener: () => void) => {
          page[name] = listener;
        },
        isDestroyed: () => destroyed,
        getOSProcessId: () => pid,
      },
      once: (name: string, listener: () => void) => {
        if (name === 'closed') closed = listener;
      },
    };
    return {
      window: window as unknown as Parameters<typeof logWindowLife>[0],
      load: (process: number) => {
        pid = process;
        page['did-finish-load']?.();
      },
      close: () => {
        destroyed = true;
        closed?.();
      },
    };
  }

  test('a line as the page first loads, none for a reload in the same process, one as it closes', () => {
    const lines: string[] = [];
    const fake = fakeWindow(7);
    logWindowLife(fake.window, 'pad', (line) => lines.push(line));
    assert.deepEqual(lines, []);
    fake.load(500);
    fake.load(500);
    fake.load(501);
    fake.close();
    assert.deepEqual(lines.map(parseWindowLine), [
      { event: 'opened', kind: 'pad', id: 7, pid: 500 },
      { event: 'opened', kind: 'pad', id: 7, pid: 501 },
      { event: 'closed', kind: 'pad', id: 7, pid: 501 },
    ]);
  });

  test('a window closed before its page loaded writes nothing', () => {
    const lines: string[] = [];
    const fake = fakeWindow(8);
    logWindowLife(fake.window, 'main', (line) => lines.push(line));
    fake.load(0);
    fake.close();
    assert.deepEqual(lines, []);
  });

  test('each open window’s page process, from the log', () => {
    const line = (
      event: 'opened' | 'closed',
      kind: 'main' | 'launcher' | 'pill',
      id: number,
      pid: number,
    ) => windowLine({ event, kind, id, pid });
    const windows = windowsFromLog([
      'something else',
      line('opened', 'launcher', 1, 100),
      line('opened', 'main', 2, 200),
      line('closed', 'main', 2, 200),
      line('opened', 'main', 3, 300),
      line('opened', 'pill', 4, 400),
      // Its page's process ended and a new one took over.
      line('opened', 'pill', 4, 401),
      // A late line for the old process doesn't close the new one.
      line('closed', 'pill', 4, 400),
    ]);
    assert.deepEqual(
      [...windows].sort(([a], [b]) => a - b),
      [
        [100, 'launcher'],
        [300, 'main'],
        [401, 'pill'],
      ],
    );
  });
});

describe('naming the processes', () => {
  const ps = `
      1     0 /sbin/launchd
    900     1 ${EXE} --core
    901   900 ${HELPER} --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en-GB
    902   900 ${HELPER} --type=utility --utility-sub-type=node.mojom.NodeService --max-old-space-size=128
    903   900 ${HELPER} --type=utility --utility-sub-type=node.mojom.NodeService
   1000     1 ${EXE}
   1001  1000 ${GPU} --type=gpu-process --gpu-preferences=AAAA
   1002  1000 ${HELPER} --type=utility --utility-sub-type=network.mojom.NetworkService
   1003  1000 ${RENDERER} --type=renderer --lang=en-GB
   1004  1000 ${RENDERER} --type=renderer --lang=en-GB
   1005  1000 ${RENDERER} --type=renderer --lang=en-GB
   1006  1005 /usr/bin/some-child
   2000     1 /Applications/Other.app/Contents/MacOS/Other --type=renderer
   3000     1 /Users/me/dev/out/Offlane.app/Contents/MacOS/Offlane
   3001  3000 ${RENDERER} --type=renderer
`;
  const windows = new Map([
    [1003, 'launcher' as const],
    [1004, 'main' as const],
  ]);

  test('ps’s lines are read, and lines that aren’t a process are skipped', () => {
    const procs = parsePs(ps);
    assert.equal(procs.length, 15);
    assert.deepEqual(procs[1], { pid: 900, ppid: 1, command: `${EXE} --core` });
    assert.deepEqual(parsePs('  PID  PPID COMMAND\n\n'), []);
  });

  test('the app is the program alone: not its core, a helper or another copy', () => {
    assert.ok(isAppCommand(EXE, EXE));
    assert.ok(isAppCommand(`${EXE} --remote-debugging-port=9339`, EXE));
    assert.ok(!isAppCommand(`${EXE} --core`, EXE));
    assert.ok(!isAppCommand(`${EXE} --type=renderer`, EXE));
    assert.ok(!isAppCommand(`${EXE}2`, EXE));
    assert.ok(!isAppCommand(HELPER, EXE));
    assert.deepEqual(appPids(parsePs(ps), EXE), [1000]);
  });

  test('every Offlane process of this app, each named', () => {
    const named = nameProcesses(parsePs(ps), EXE, windows);
    assert.deepEqual(named.map(({ pid, name }) => `${pid} ${name}`).sort(), [
      '1000 main',
      '1001 gpu',
      '1002 network',
      '1003 renderer: launcher',
      '1004 renderer: main',
      '1005 renderer: no window',
      '1006 other',
      '900 core',
      '901 core network',
      '902 file index',
      '903 core worker',
    ]);
  });

  test('a core started by the app is still the core', () => {
    const named = nameProcesses(
      parsePs(
        `1000 1 ${EXE}\n900 1000 ${EXE} --core\n902 900 ${HELPER} --type=utility --max-old-space-size=128`,
      ),
      EXE,
      new Map(),
    );
    assert.deepEqual(named.map(({ pid, name }) => `${pid} ${name}`).sort(), [
      '1000 main',
      '900 core',
      '902 file index',
    ]);
  });

  test('the file index by Activity Monitor’s name too, and a page under the core', () => {
    const none = new Map();
    assert.equal(
      helperName(`${HELPER} --type=utility Offlane File Index`, true, none, 5),
      'file index',
    );
    assert.equal(
      helperName(`${RENDERER} --type=renderer`, true, none, 5),
      'core renderer',
    );
    assert.equal(
      helperName(
        `${HELPER} --type=utility --utility-sub-type=storage.mojom.StorageService`,
        false,
        none,
        5,
      ),
      'utility',
    );
  });

  test('with no Offlane running, nothing is named', () => {
    assert.deepEqual(
      nameProcesses(
        parsePs('1 0 /sbin/launchd\n2000 1 /usr/bin/top'),
        EXE,
        windows,
      ),
      [],
    );
  });
});

describe('what footprint says', () => {
  const text = `======================================================================
Offlane [1000]: 64-bit    Footprint: 92 MB (16384 bytes per page)
======================================================================

  Dirty      Clean  Reclaimable    Regions    Category
    ---        ---          ---        ---    ---
  phys_footprint: 99 MB
======================================================================
Offlane Helper (GPU) [1001]: 64-bit    Footprint: 1.5 GB (16384 bytes per page)
======================================================================
Offlane Helper [902]: 64-bit    Footprint: 512 KB (16384 bytes per page)
======================================================================
Summary Footprint: 1500 MB
`;

  test('each process’s footprint in MB, and the total of them all', () => {
    const { byPid, shared } = parseFootprint(text);
    assert.deepEqual(
      [...byPid],
      [
        [1000, 92],
        [1001, 1536],
        [902, 0.5],
      ],
    );
    assert.equal(shared, 1500);
  });

  test('nothing readable is nothing', () => {
    const { byPid, shared } = parseFootprint('footprint: no such process\n');
    assert.equal(byPid.size, 0);
    assert.equal(shared, null);
  });

  test('a sample adds a name’s processes up, and leaves out one that had ended', () => {
    const sample = sampleOf(
      [
        { pid: 1, name: 'main' },
        { pid: 2, name: 'renderer: no window' },
        { pid: 3, name: 'renderer: no window' },
        { pid: 4, name: 'gpu' },
      ],
      {
        byPid: new Map([
          [1, 90],
          [2, 10],
          [3, 15],
        ]),
        shared: null,
      },
    );
    assert.deepEqual(sample, {
      byName: { main: 90, 'renderer: no window': 25 },
      total: 115,
      shared: null,
    });
  });
});

describe('the results', () => {
  const sample = (
    byName: Record<string, number>,
    shared: number | null = null,
  ): Sample => ({
    byName,
    total: Object.values(byName).reduce((a, b) => a + b, 0),
    shared,
  });

  test('the median: the middle one, or the mean of the two middle ones', () => {
    assert.equal(median([]), null);
    assert.equal(median([5]), 5);
    assert.equal(median([9, 1, 5]), 5);
    assert.equal(median([4, 1, 3, 2]), 2.5);
  });

  test('each name’s median over the rounds, main and the core first, then the total', () => {
    const lines = results(
      {
        S1: [
          sample({ gpu: 100, main: 90, core: 60 }, 230),
          sample({ gpu: 140, main: 92, core: 70 }),
          sample({ gpu: 120, main: 91, core: 65, 'file index': 20 }, 250),
        ],
      },
      null,
    );
    assert.deepEqual(
      lines.map(({ what, value }) => [what, value]),
      [
        ['S1 resting: main', 91],
        ['S1 resting: core', 65],
        ['S1 resting: file index', 20],
        ['S1 resting: gpu', 120],
        ['S1 resting: total', 296],
        ['S1 resting: total, shared pages once', 240],
      ],
    );
    assert.ok(lines.every((line) => line.unit === 'MB' && line.ok));
  });

  test('with no budget, nothing fails', () => {
    const lines = results({ S1: [sample({ main: 5000 })] }, null);
    assert.ok(lines.every((line) => line.ok && line.budget === null));
  });

  test('a budget judges the resting total alone, and exactly the budget passes', () => {
    const within = results(
      {
        S1: [sample({ main: 300, gpu: 200 })],
        S3: [sample({ main: 900 })],
      },
      500,
    );
    const total = within.find((line) => line.what === 'S1 resting: total')!;
    assert.deepEqual(total, {
      what: 'S1 resting: total',
      value: 500,
      budget: 500,
      unit: 'MB',
      ok: true,
    });
    assert.ok(within.every((line) => line.ok));
    assert.equal(
      within.find((line) => line.what === 'S3 window open: total')!.budget,
      null,
    );

    const over = results({ S1: [sample({ main: 500.5 })] }, 500);
    assert.equal(over.find((l) => l.what === 'S1 resting: total')!.ok, false);
    assert.match(report(over, true), /budget 500 MB\) OVER/);
  });

  test('the moments come in the order a round reaches them', () => {
    const lines = results(
      {
        S4: [sample({ main: 4 })],
        S1: [sample({ main: 1 })],
        'S2+60': [sample({ main: 3 })],
      },
      null,
    );
    assert.deepEqual(
      lines.filter((l) => l.what.endsWith(': total')).map((l) => l.what),
      [
        'S1 resting: total',
        'S2 after a show, +60 s: total',
        'S4 closed again: total',
      ],
    );
  });

  test('without a file index, the table says so', () => {
    const samples = { S1: [sample({ main: 1 })] };
    assert.equal(sawIndex(samples), false);
    assert.match(report(results(samples, null), false), /No file index/);
    const indexed = { S3: [sample({ main: 1, 'file index': 18 })] };
    assert.equal(sawIndex(indexed), true);
    assert.doesNotMatch(report(results(indexed, null), true), /No file index/);
  });

  test('the file has the core soak’s shape', () => {
    const lines = results({ S1: [sample({ main: 1 })] }, 2);
    const file = resultFile(
      '1.5.9',
      3,
      new Date(Date.UTC(2026, 11, 12)),
      lines,
    );
    assert.deepEqual(file, {
      name: 'footprint',
      version: '1.5.9',
      rounds: 3,
      when: '2026-12-12T00:00:00.000Z',
      lines,
      ok: true,
    });
    for (const line of file.lines) {
      assert.deepEqual(Object.keys(line), [
        'what',
        'value',
        'budget',
        'unit',
        'ok',
      ]);
    }
  });
});

describe('what shows on screen', () => {
  const panel = { pid: 10, layer: 101, width: PANEL_WIDTH, height: 474 };
  const main = { pid: 10, layer: 0, width: 1220, height: 800 };

  test('the listing is read, and anything not a window is left out', () => {
    assert.deepEqual(
      parseScreenWindows(
        JSON.stringify([
          main,
          { pid: 10 },
          null,
          'x',
          { ...panel, layer: '1' },
        ]),
      ),
      [main],
    );
    assert.deepEqual(parseScreenWindows('not json'), []);
    assert.deepEqual(parseScreenWindows('{}'), []);
  });

  test('the main window and the panel, by their place and size', () => {
    assert.deepEqual(screenState([], 10), { mainWindow: false, panel: false });
    assert.deepEqual(screenState([main, panel], 10), {
      mainWindow: true,
      panel: true,
    });
    // Another app's windows, the pill and a small window don't count.
    assert.deepEqual(
      screenState(
        [
          { ...main, pid: 11 },
          { ...panel, pid: 11 },
          { pid: 10, layer: 101, width: 240, height: 44 },
          { pid: 10, layer: 0, width: 600, height: 400 },
        ],
        10,
      ),
      { mainWindow: false, panel: false },
    );
  });

  test('each state is measured only when it shows what it should', () => {
    const none = { mainWindow: false, panel: false };
    const window = { mainWindow: true, panel: false };
    const launcher = { mainWindow: false, panel: true };
    for (const moment of ['S1', 'S2+5', 'S2+60', 'S4'] as const) {
      assert.ok(stateShows(moment, none), moment);
      assert.ok(!stateShows(moment, window), moment);
      assert.ok(!stateShows(moment, launcher), moment);
    }
    assert.ok(stateShows('S3', window));
    assert.ok(!stateShows('S3', none));
    assert.ok(!stateShows('S3', { mainWindow: true, panel: true }));
  });
});

describe('Esc', () => {
  test('posted only while the panel shows and Offlane has the keys', () => {
    const at = { offlane: 10, front: 10, focused: 10, panel: true };
    assert.ok(mayPostEsc(at));
    // The panel takes the keys without bringing the app forward.
    assert.ok(mayPostEsc({ ...at, front: 20 }));
    assert.ok(mayPostEsc({ ...at, focused: null }));
  });

  test('never while another app has the keys', () => {
    const at = { offlane: 10, front: 20, focused: 20, panel: true };
    assert.ok(!mayPostEsc(at));
    assert.ok(!mayPostEsc({ ...at, front: null, focused: null }));
  });

  test('never while the panel is hidden, even with Offlane in front', () => {
    assert.ok(
      !mayPostEsc({ offlane: 10, front: 10, focused: 10, panel: false }),
    );
  });

  test('never for no process', () => {
    assert.ok(!mayPostEsc({ offlane: 0, front: 0, focused: 0, panel: true }));
  });

  test('who has the keys is read, and anything else isn’t', () => {
    assert.deepEqual(parseKeys('{"front":10,"focused":null}'), {
      front: 10,
      focused: null,
    });
    assert.deepEqual(parseKeys('{"front":-1,"focused":"10"}'), {
      front: null,
      focused: null,
    });
    assert.equal(parseKeys('execution error'), null);
    assert.equal(parseKeys('null'), null);
  });
});

describe('the menu scripts', () => {
  // Kept in a variable, the process is looked up again by its name, which
  // the core shares.
  test('name the process by its pid where they press', () => {
    for (const script of [OPEN_LAUNCHER, CLOSE_WINDOWS]) {
      assert.match(script, /of \(first process whose unix id is offlanePid\)/);
      assert.doesNotMatch(script, /set \w+ to first process/);
    }
  });
});
