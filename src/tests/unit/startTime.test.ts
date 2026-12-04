// SPDX-License-Identifier: GPL-3.0-or-later
// What the start-time script decides: its options, the environment each
// way of starting gets, which page is the main window, when it painted,
// whether the times are within what is allowed, and which process it may
// stop as the core.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  allWithin,
  appArgs,
  BUDGETS,
  coreBefore,
  coresIn,
  envFor,
  executableOf,
  isCoreCommand,
  judge,
  mainWindowOf,
  type Options,
  paintedAt,
  parseArgs,
  report,
  startToPaint,
  summarise,
  treeMemoryMb,
  USAGE,
} from '../../../scripts/start-time/measure';

const where = { cwd: '/work', arch: 'arm64' };
const parsed = (argv: string[]) => parseArgs(argv, where) as Options;
const refused = (argv: string[]) => {
  const answer = parseArgs(argv, where);
  assert.ok('error' in answer, JSON.stringify(answer));
  return answer.error;
};

describe('the script’s options', () => {
  test('by default: the packaged app in this checkout, every mode, five rounds', () => {
    const options = parsed([]);
    assert.equal(options.app, '/work/out/Offlane-darwin-arm64/Offlane.app');
    assert.deepEqual(options.modes, ['inproc', 'cold', 'warm']);
    assert.equal(options.rounds, 5);
    assert.equal(options.warmUp, 1);
    assert.equal(options.port, 9339);
  });

  test('each can be chosen', () => {
    const options = parsed([
      '--app',
      'elsewhere/Offlane.app',
      '--rounds',
      '3',
      '--warm-up',
      '0',
      '--port',
      '9400',
    ]);
    assert.equal(options.app, '/work/elsewhere/Offlane.app');
    assert.equal(options.rounds, 3);
    assert.equal(options.warmUp, 0);
    assert.equal(options.port, 9400);
  });

  test('modes keep their order, and inproc is always timed', () => {
    assert.deepEqual(parsed(['--modes', 'warm']).modes, ['inproc', 'warm']);
    assert.deepEqual(parsed(['--modes', 'warm,cold']).modes, [
      'inproc',
      'cold',
      'warm',
    ]);
  });

  test('what is out of range, unknown or missing is refused', () => {
    for (const argv of [
      ['--rounds', '0'],
      ['--rounds', '51'],
      ['--rounds', '2.5'],
      ['--rounds', '-1'],
      ['--warm-up', '11'],
      ['--port', '80'],
      ['--port', '70000'],
      ['--modes', 'warm,fast'],
      ['--modes', ''],
      ['--rounds'],
      ['--rounds', '--port'],
      ['--fast', '1'],
      ['--user-data', '/tmp'],
    ]) {
      refused(argv);
    }
  });

  test('--help gives how to use it', () => {
    assert.equal(refused(['--help']), USAGE);
  });
});

describe('how the app is started', () => {
  test('an app bundle’s own program, or the program named', () => {
    assert.equal(
      executableOf('/x/Offlane.app'),
      '/x/Offlane.app/Contents/MacOS/Offlane',
    );
    assert.equal(
      executableOf('/x/Offlane.app/'),
      '/x/Offlane.app/Contents/MacOS/Offlane',
    );
    assert.equal(executableOf('/x/Offlane'), '/x/Offlane');
  });

  test('inproc keeps the core in the app; the others reach it over its socket', () => {
    const base = {
      HOME: '/Users/me',
      OFFLANE_CORE: 'socket',
      OFFLANE_CORE_DIR: '../core',
      EMPTY: undefined,
    };
    assert.deepEqual(envFor('inproc', base), {
      HOME: '/Users/me',
      OFFLANE_CORE: 'inproc',
    });
    for (const mode of ['warm', 'cold'] as const) {
      assert.deepEqual(envFor(mode, base), { HOME: '/Users/me' });
    }
  });

  test('only warm starts with a core running', () => {
    assert.equal(coreBefore('warm'), 'running');
    assert.equal(coreBefore('cold'), 'stopped');
    // In the app, a running core would be a second owner of its data.
    assert.equal(coreBefore('inproc'), 'stopped');
  });

  test('the debugging port is the only argument', () => {
    assert.deepEqual(appArgs(9339), ['--remote-debugging-port=9339']);
  });
});

describe('the main window, and when it painted', () => {
  const page = (
    url: string,
    socket = 'ws://127.0.0.1:9339/devtools/page/A',
  ) => ({
    type: 'page',
    url,
    webSocketDebuggerUrl: socket,
  });

  test('the main window’s page, not the launcher’s', () => {
    const found = mainWindowOf(
      [
        page('app://bundle/launcher_window/index.html'),
        page('app://bundle/main_window/index.html'),
      ],
      9339,
    );
    assert.equal(found?.url, 'app://bundle/main_window/index.html');
  });

  test('nothing that isn’t a page of this computer’s port', () => {
    assert.equal(mainWindowOf(null, 9339), null);
    assert.equal(mainWindowOf({}, 9339), null);
    assert.equal(
      mainWindowOf(
        [
          { ...page('app://bundle/main_window/'), type: 'worker' },
          page('app://bundle/main_window/', 'ws://example.com:9339/x'),
          page('app://bundle/main_window/', 'ws://127.0.0.1:9400/x'),
          page('app://bundle/launcher_window/'),
          { type: 'page', url: 'app://bundle/main_window/' },
          null,
        ],
        9339,
      ),
      null,
    );
  });

  test('a paint is the page’s time origin plus its own time', () => {
    assert.equal(paintedAt({ origin: 1000.5, paint: 120 }), 1120.5);
    for (const wrong of [
      null,
      1,
      {},
      { origin: '1', paint: 1 },
      { origin: 1, paint: -1 },
      { origin: 0, paint: 1 },
      { origin: Infinity, paint: 1 },
      { origin: 1, paint: NaN },
    ]) {
      assert.equal(paintedAt(wrong), null, JSON.stringify(wrong));
    }
  });

  test('a paint before the start, or a minute after, isn’t this start’s', () => {
    assert.equal(startToPaint(1000, 1450), 450);
    assert.equal(startToPaint(1000, 999), null);
    assert.equal(startToPaint(1000, 1000 + 60_001), null);
  });
});

describe('the times, and what is allowed', () => {
  test('middle, best and worst', () => {
    assert.deepEqual(summarise([5, 1, 3]), {
      count: 3,
      median: 3,
      best: 1,
      worst: 5,
    });
    assert.equal(summarise([4, 1, 3, 2])?.median, 2.5);
    assert.equal(summarise([]), null);
  });

  test('10 % more with the core running, 25 % when the app starts it', () => {
    assert.deepEqual(BUDGETS, { warm: 0.1, cold: 0.25 });
    const base = summarise([1000])!;
    const verdicts = judge({
      inproc: base,
      warm: summarise([1100])!,
      cold: summarise([1250])!,
    });
    assert.deepEqual(
      verdicts.map(({ mode, ok }) => [mode, ok]),
      [
        ['warm', true],
        ['cold', true],
      ],
    );
    assert.ok(allWithin({ inproc: base, warm: summarise([1100])! }));
  });

  test('more than that is too slow', () => {
    const base = summarise([1000])!;
    const verdicts = judge({
      inproc: base,
      warm: summarise([1101])!,
      cold: summarise([1251])!,
    });
    assert.deepEqual(
      verdicts.map(({ ok }) => ok),
      [false, false],
    );
    assert.equal(allWithin({ inproc: base, cold: summarise([1251])! }), false);
    // One too slow is enough.
    assert.equal(
      allWithin({
        inproc: base,
        warm: summarise([900])!,
        cold: summarise([1300])!,
      }),
      false,
    );
  });

  test('nothing is judged, or passed, without the core in the app timed', () => {
    assert.deepEqual(judge({ warm: summarise([10])! }), []);
    assert.deepEqual(judge({ inproc: null, warm: summarise([10])! }), []);
    assert.equal(allWithin({ warm: summarise([10])! }), false);
    // Nor with only inproc: there is nothing to compare.
    assert.equal(allWithin({ inproc: summarise([10])! }), false);
  });

  test('the report says each mode’s times, failures and verdict', () => {
    const text = report(
      {
        inproc: summarise([1000, 1010])!,
        cold: summarise([1400])!,
        warm: null,
      },
      { warm: 2 },
      251.4,
    );
    assert.match(text, /Core in the app\s+1005 ms\s+1000 ms\s+1010 ms/);
    assert.match(text, /Core already running\s+no times, 2 failed/);
    assert.match(text, /Core started by the app\s+\+39\.3 %.*TOO SLOW/);
    assert.match(text, /251 MB/);
  });
});

describe('which process is the core', () => {
  const app = '/Applications/Offlane.app/Contents/MacOS/Offlane';

  test('this app’s program, started with --core', () => {
    assert.ok(isCoreCommand(`${app} --core\n`, app));
    assert.ok(isCoreCommand(`${app} --core --login`, app));
  });

  test('never another program, or this one without --core', () => {
    // Nothing that only mentions --core, or is another program.
    assert.equal(isCoreCommand('/bin/zsh -l', app), false);
    assert.equal(isCoreCommand(`${app}`, app), false);
    assert.equal(isCoreCommand(`${app} --background`, app), false);
    assert.equal(isCoreCommand(`${app} --core-ish`, app), false);
    // Another copy of the app, or a program whose name only begins alike.
    assert.equal(
      isCoreCommand('/tmp/Offlane.app/Contents/MacOS/Offlane --core', app),
      false,
    );
    assert.equal(isCoreCommand(`${app}Helper --core`, app), false);
    assert.equal(isCoreCommand(`/usr/bin/env ${app} --core`, app), false);
  });
});

describe('the cores running', () => {
  const app = '/Applications/Offlane.app/Contents/MacOS/Offlane';

  test('only this app’s, among every process', () => {
    const ps = [
      `  410 ${app} --core`,
      `  411 ${app} --remote-debugging-port=9339`,
      `  412 /Applications/Offlane.app/Contents/Frameworks/Offlane Helper.app/Contents/MacOS/Offlane Helper --type=gpu-process`,
      '  413 /tmp/Offlane.app/Contents/MacOS/Offlane --core',
      '  414 /bin/zsh -c echo --core',
      'not a line',
      `    0 ${app} --core`,
    ].join('\n');
    assert.deepEqual(coresIn(ps, app), [410]);
    assert.deepEqual(coresIn('', app), []);
  });
});

describe('the core’s memory', () => {
  const ps = [
    '    1     0   1000',
    '  500     1 204800',
    '  501   500  51200',
    '  502   501  10240',
    '  600     1  99999',
    'garbage',
  ].join('\n');

  test('its process and every one under it', () => {
    assert.equal(treeMemoryMb(ps, 500), 260);
    assert.equal(treeMemoryMb(ps, 502), 10);
  });

  test('none for a process that isn’t listed', () => {
    assert.equal(treeMemoryMb(ps, 7), null);
    assert.equal(treeMemoryMb('', 500), null);
  });
});
