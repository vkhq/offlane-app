// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  commandQ,
  downloadsRunning,
  quitAnswerHere,
  quitAnswerOf,
  quitChosen,
  QuitFlow,
  type QuitFlowDeps,
  quitQuestion,
  QUIT_WITHIN_MS,
  quitWithinMs,
  type QuitWords,
  tasksRunning,
  waitAtMost,
  willStopWords,
} from '../../main/quitting';

describe('what Quit Offlane asks', () => {
  test('“Quit Offlane?”, saying what will stop, with Cancel first and the default', () => {
    const words = quitQuestion(2, 1);
    assert.equal(words.message, 'Quit Offlane?');
    assert.equal(words.detail, '2 jobs and 1 download will stop.');
    assert.deepEqual(words.buttons, ['Cancel', 'Quit']);
    assert.equal(words.defaultId, 0);
    assert.equal(words.cancelId, 0);
    // Only Quit quits: Cancel, Esc and closing the dialog don't.
    assert.equal(quitChosen(1), true);
    assert.equal(quitChosen(0), false);
  });

  test('names only what there is', () => {
    assert.equal(willStopWords(1, 0), '1 job will stop.');
    assert.equal(willStopWords(0, 3), '3 downloads will stop.');
    assert.equal(willStopWords(1, 2), '1 job and 2 downloads will stop.');
    assert.equal(willStopWords(0, 0), 'Work under way will stop.');
  });

  test('the core’s answer is read safely, refusals only when they can be read', () => {
    assert.deepEqual(quitAnswerOf({ stopped: true }), { stopped: true });
    assert.deepEqual(quitAnswerOf({ stopped: false, jobs: 2, downloads: 1 }), {
      stopped: false,
      jobs: 2,
      downloads: 1,
    });
    assert.deepEqual(
      quitAnswerOf({ stopped: false, jobs: -1, downloads: 'two' }),
      { stopped: false, jobs: 0, downloads: 0 },
    );
    for (const odd of [null, undefined, 'no', [false], {}]) {
      assert.deepEqual(quitAnswerOf(odd), { stopped: true });
    }
  });

  test('with the core in this process, the app answers as the core would', () => {
    const toolJobs = [
      { status: 'running' },
      { status: 'queued' },
      { status: 'done' },
    ];
    const downloads = [
      { status: 'downloading' },
      { status: 'paused' },
      { status: 'completed' },
    ];
    assert.equal(tasksRunning(toolJobs), 2);
    assert.equal(downloadsRunning(downloads), 1);
    assert.deepEqual(quitAnswerHere(toolJobs, downloads, false), {
      stopped: false,
      jobs: 2,
      downloads: 1,
    });
    assert.deepEqual(quitAnswerHere(toolJobs, downloads, true), {
      stopped: true,
    });
    assert.deepEqual(
      quitAnswerHere([{ status: 'failed' }], [{ status: 'error' }], false),
      { stopped: true },
    );
  });
});

/** What a flow is given beyond what a test is about: a core and a launcher
 *  that go when told, and windows that may close. */
const willing: Pick<
  QuitFlowDeps,
  'holdStarts' | 'coreGone' | 'reopenLauncher' | 'readyForUpdate'
> = {
  holdStarts: () => {},
  coreGone: async () => true,
  reopenLauncher: async () => {},
  readyForUpdate: async () => true,
};

/** A quit flow over a fake core: what it asked, and what it did, in order. */
function setUp(answers: unknown[], choose: boolean | (() => Promise<boolean>)) {
  const steps: string[] = [];
  const asked: QuitWords[] = [];
  const flow = new QuitFlow({
    ...willing,
    ask: async (force) => {
      steps.push(force ? 'ask with force' : 'ask');
      return answers.shift();
    },
    confirm: async (words) => {
      steps.push('confirm');
      asked.push(words);
      return typeof choose === 'function' ? choose() : choose;
    },
    leave: async () => void steps.push('leave'),
    quitLauncher: async () => void steps.push('quit launcher'),
    quitApp: () => void steps.push('quit app'),
    log: (line) => void steps.push(`log ${line}`),
  });
  return { flow, steps, asked };
}

describe('Quit Offlane', () => {
  test('with nothing under way, quits at once, without asking', async () => {
    const { flow, steps } = setUp([{ stopped: true }], true);
    assert.equal(await flow.quit(), true);
    assert.deepEqual(steps, ['ask', 'leave', 'quit launcher', 'quit app']);
    assert.equal(flow.leaving, true);
  });

  test('with work under way, asks; Quit quits with force', async () => {
    const { flow, steps, asked } = setUp(
      [{ stopped: false, jobs: 2, downloads: 1 }, { stopped: true }],
      true,
    );
    assert.equal(await flow.quit(), true);
    assert.deepEqual(steps, [
      'ask',
      'confirm',
      'ask with force',
      'leave',
      'quit launcher',
      'quit app',
    ]);
    assert.equal(asked[0].detail, '2 jobs and 1 download will stop.');
  });

  test('with work under way, Cancel leaves everything running', async () => {
    const { flow, steps } = setUp(
      [{ stopped: false, jobs: 1, downloads: 0 }],
      false,
    );
    assert.equal(await flow.quit(), false);
    assert.deepEqual(steps, ['ask', 'confirm']);
    assert.equal(flow.leaving, false);
  });

  test('one question at a time, however often it is chosen', async () => {
    let answer: (quit: boolean) => void = () => {};
    const { flow, steps } = setUp(
      [{ stopped: false, jobs: 1, downloads: 0 }, { stopped: true }],
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    const first = flow.quit();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(await flow.quit(), false);
    answer(true);
    assert.equal(await first, true);
    assert.deepEqual(
      steps.filter((step) => step === 'confirm'),
      ['confirm'],
    );
    assert.deepEqual(
      steps.filter((step) => step === 'quit app'),
      ['quit app'],
    );
  });

  test('a native launcher that won’t quit doesn’t keep the app', async () => {
    const steps: string[] = [];
    const flow = new QuitFlow({
      ...willing,
      ask: async () => ({ stopped: true }),
      confirm: async () => true,
      leave: async () => {
        throw new Error('gone');
      },
      quitLauncher: async () => {
        throw new Error('stuck');
      },
      quitApp: () => void steps.push('quit app'),
      log: (line) => void steps.push(line),
    });
    assert.equal(await flow.quit(), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(steps.includes('quit app'));
    assert.ok(steps.some((line) => line.includes('stuck')));
  });

  test('a core that can’t be asked rejects, and nothing is quit by the flow', async () => {
    const steps: string[] = [];
    const flow = new QuitFlow({
      ...willing,
      ask: async () => {
        throw new Error('away');
      },
      confirm: async () => true,
      leave: async () => void steps.push('leave'),
      quitLauncher: async () => void steps.push('quit launcher'),
      quitApp: () => void steps.push('quit app'),
      log: () => {},
    });
    await assert.rejects(flow.quit(), /away/);
    assert.deepEqual(steps, []);
    // It can be chosen again.
    await assert.rejects(flow.quit(), /away/);
  });
});

describe('the core quitting (core:quitting)', () => {
  test('the app goes without asking, and the native launcher with it', async () => {
    const { flow, steps } = setUp([], true);
    flow.coreQuitting();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(steps, ['leave', 'quit launcher', 'quit app']);
    // Told again, or quit from a menu after, nothing happens twice.
    flow.coreQuitting();
    assert.equal(await flow.quit(), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(steps, ['leave', 'quit launcher', 'quit app']);
  });

  test('while the question is up, the app goes, and the answer changes nothing', async () => {
    let answer: (quit: boolean) => void = () => {};
    const { flow, steps } = setUp(
      [{ stopped: false, jobs: 1, downloads: 0 }],
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    const asking = flow.quit();
    await new Promise((resolve) => setImmediate(resolve));
    flow.coreQuitting();
    await new Promise((resolve) => setImmediate(resolve));
    answer(false);
    assert.equal(await asking, true);
    assert.deepEqual(steps, [
      'ask',
      'confirm',
      'leave',
      'quit launcher',
      'quit app',
    ]);
  });

  test('told as the core answers the app’s own Quit, the app goes once', async () => {
    const steps: string[] = [];
    let flow: QuitFlow;
    flow = new QuitFlow({
      ...willing,
      // The topic comes before the answer is taken in.
      ask: async () => {
        flow.coreQuitting();
        return { stopped: true };
      },
      confirm: async () => true,
      leave: async () => void steps.push('leave'),
      quitLauncher: async () => void steps.push('quit launcher'),
      quitApp: () => void steps.push('quit app'),
      log: () => {},
    });
    assert.equal(await flow.quit(), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(steps, ['leave', 'quit launcher', 'quit app']);
  });
});

describe('Quit Offlane, chosen in a menu', () => {
  test('a core that can’t be asked: the launcher and the app quit, and the log says why', async () => {
    const steps: string[] = [];
    let held = false;
    const flow = new QuitFlow({
      ...willing,
      holdStarts: (on) => void (held = on),
      ask: async () => {
        throw new Error('away');
      },
      confirm: async () => assert.fail('asked the person'),
      leave: async () => void steps.push('leave'),
      quitLauncher: async () => void steps.push('quit launcher'),
      quitApp: () => void steps.push('quit app'),
      log: (line) => void steps.push(line),
    });
    await flow.choose();
    assert.match(steps[0], /quits without it.*away/);
    assert.deepEqual(steps.slice(1), ['leave', 'quit launcher', 'quit app']);
    // The app may take a moment to go, and starts no core in it.
    assert.equal(held, true);
  });

  test('chosen as the app starts, the start waits until it is decided', async () => {
    let answer: (answer: unknown) => void = () => {};
    const make = (choose: boolean) =>
      new QuitFlow({
        ...willing,
        ask: (force) =>
          force
            ? Promise.resolve({ stopped: true })
            : new Promise((resolve) => (answer = resolve)),
        confirm: async () => choose,
        leave: async () => {},
        quitLauncher: async () => {},
        quitApp: () => {},
        log: () => {},
      });
    for (const quits of [true, false]) {
      const flow = make(quits);
      // With none chosen, the start isn't held up.
      assert.equal(await flow.decided(), false);
      void flow.choose();
      let decided: boolean | null = null;
      const waiting = flow.decided().then((leaving) => (decided = leaving));
      // Chosen again meanwhile, it is still the one quit.
      void flow.choose();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(decided, null);
      answer({ stopped: false, jobs: 1, downloads: 0 });
      await waiting;
      assert.equal(decided, quits);
    }
  });
});

describe('the app starting', () => {
  test('Quit, chosen as the core couldn’t be reached, is Quit Offlane', async () => {
    const { flow, steps } = setUp([{ stopped: true }], true);
    assert.equal(await flow.startWith(async () => false), false);
    assert.deepEqual(steps, ['ask', 'leave', 'quit launcher', 'quit app']);
  });

  test('on Cancel there, it goes on starting, rather than stay with nothing in it', async () => {
    const { flow, steps } = setUp(
      [{ stopped: false, jobs: 1, downloads: 0 }],
      false,
    );
    const starts = [false, true];
    assert.equal(await flow.startWith(async () => starts.shift()!), true);
    assert.deepEqual(starts, []);
    assert.deepEqual(steps, ['ask', 'confirm']);
  });

  test('one that starts asks nothing, and one being quit starts no more', async () => {
    const { flow, steps } = setUp([{ stopped: true }], true);
    assert.equal(await flow.startWith(async () => true), true);
    assert.deepEqual(steps, []);
    const starting = flow.startWith(async () => {
      void flow.choose();
      return true;
    });
    assert.equal(await starting, false);
    assert.equal(steps.at(-1), 'quit app');
  });
});

/** A quit for an update over fakes, each of which `over` may change: what
 *  was done, in order. */
function update(over: Partial<QuitFlowDeps> = {}, answers?: unknown[]) {
  const steps: string[] = [];
  const left = answers ?? [{ stopped: true }];
  const flow = new QuitFlow({
    holdStarts: (on) => void steps.push(on ? 'hold starts' : 'let start'),
    ask: async (force) => {
      steps.push(force ? 'ask with force' : 'ask');
      return left.shift();
    },
    confirm: async () => {
      steps.push('confirm');
      return true;
    },
    leave: async () => void steps.push('leave'),
    quitLauncher: async () => void steps.push('quit launcher'),
    quitApp: () => void steps.push('quit app'),
    coreGone: async () => {
      steps.push('wait for core');
      return true;
    },
    reopenLauncher: async () => void steps.push('reopen launcher'),
    readyForUpdate: async () => {
      steps.push('windows may close');
      return true;
    },
    log: () => {},
    ...over,
  });
  return { flow, steps, install: () => void steps.push('install') };
}

describe('a quit for an update', () => {
  const inOrder = [
    'quit launcher',
    'wait for core',
    'windows may close',
    'install',
  ];

  test('the core, the launcher, the core’s process, the windows, then the install', async () => {
    const { flow, steps, install } = update();
    assert.deepEqual(await flow.quitForUpdate(install), { installing: true });
    assert.deepEqual(steps, ['hold starts', 'ask', ...inOrder]);
    assert.equal(flow.leaving, true);
    // Asked again, it isn't installed twice.
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'quitting',
    });
    assert.equal(steps.filter((step) => step === 'install').length, 1);
  });

  test('with work under way the person is asked, as by Quit Offlane', async () => {
    const { flow, steps, install } = update({}, [
      { stopped: false, jobs: 1, downloads: 0 },
      { stopped: true },
    ]);
    assert.deepEqual(await flow.quitForUpdate(install), { installing: true });
    assert.deepEqual(steps, [
      'hold starts',
      'ask',
      'confirm',
      'ask with force',
      ...inOrder,
    ]);
  });

  test('Cancel leaves everything as it was, and it can be asked for again', async () => {
    const answers = [
      { stopped: false, jobs: 1, downloads: 0 },
      { stopped: true },
    ];
    const { flow, steps, install } = update(
      { confirm: async () => false },
      answers,
    );
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'cancelled',
    });
    // Nothing but the question: no force, no launcher, no window.
    assert.deepEqual(steps, ['hold starts', 'ask', 'let start']);
    assert.equal(flow.leaving, false);
    assert.deepEqual(await flow.quitForUpdate(install), { installing: true });
  });

  test('a core that can’t be asked: nothing is changed or installed', async () => {
    const { flow, steps, install } = update({
      ask: async () => {
        throw new Error('away');
      },
    });
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'core-unreachable',
    });
    assert.deepEqual(steps, ['hold starts', 'let start']);
  });

  test('a core that doesn’t go in time: nothing is installed, and Offlane comes back', async () => {
    const { flow, steps, install } = update({ coreGone: async () => false });
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'still-running',
    });
    assert.deepEqual(steps, [
      'hold starts',
      'ask',
      'quit launcher',
      'reopen launcher',
      'let start',
    ]);
    assert.equal(flow.leaving, false);
  });

  test('a native launcher that won’t quit: nothing is installed', async () => {
    const { flow, steps, install } = update({
      quitLauncher: async () => {
        throw new Error('stuck');
      },
    });
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'still-running',
    });
    assert.ok(!steps.includes('install'));
  });

  test('the app quitting anyway, at logout say, isn’t given to the installer', async () => {
    const { flow, steps, install } = update({
      readyForUpdate: async () => false,
    });
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'quitting',
    });
    assert.ok(!steps.includes('install'));
  });

  test('an install that fails quits the app, rather than leave it empty', async () => {
    const { flow, steps } = update();
    assert.deepEqual(
      await flow.quitForUpdate(() => {
        throw new Error('no update');
      }),
      { installing: false, why: 'install-failed' },
    );
    assert.equal(steps.at(-1), 'quit app');
  });

  // The core tells the app it is quitting while the app is still at it.
  for (const moment of ['ask', 'quitLauncher', 'coreGone'] as const) {
    test(`core:quitting during ${moment} doesn’t quit the app first`, async () => {
      let flow: QuitFlow | null = null;
      const answers = {
        ask: { stopped: true },
        quitLauncher: undefined,
        coreGone: true,
      };
      const made = update({
        [moment]: async () => {
          flow?.coreQuitting();
          await new Promise((resolve) => setImmediate(resolve));
          return answers[moment];
        },
      });
      flow = made.flow;
      assert.deepEqual(await flow.quitForUpdate(made.install), {
        installing: true,
      });
      assert.equal(made.steps.filter((step) => step === 'install').length, 1);
      assert.ok(!made.steps.includes('quit app'));
      assert.ok(!made.steps.includes('leave'));
    });
  }

  test('core:quitting while the question is up: there is nothing left to ask, and it is installed', async () => {
    const { flow, steps, install } = update(
      { confirm: () => new Promise<boolean>(() => {}) },
      [{ stopped: false, jobs: 1, downloads: 0 }],
    );
    const quitting = flow.quitForUpdate(install);
    await new Promise((resolve) => setImmediate(resolve));
    flow.coreQuitting();
    assert.deepEqual(await quitting, { installing: true });
    assert.deepEqual(steps, ['hold starts', 'ask', ...inOrder]);
  });

  test('Quit Offlane chosen meanwhile is done if nothing is installed', async () => {
    for (const gone of [false, true]) {
      let flow: QuitFlow | null = null;
      const made = update(
        {
          coreGone: async () => {
            void flow?.choose();
            return gone;
          },
        },
        [{ stopped: true }, { stopped: true }],
      );
      flow = made.flow;
      await flow.quitForUpdate(made.install);
      await flow.decided();
      assert.equal(made.steps.includes('install'), gone);
      assert.equal(made.steps.includes('quit app'), !gone);
    }
  });

  test('one quit at a time: neither gets in the other’s way', async () => {
    let answer: (quit: boolean) => void = () => {};
    const { flow, install } = update(
      { confirm: () => new Promise<boolean>((resolve) => (answer = resolve)) },
      [{ stopped: false, jobs: 1, downloads: 0 }],
    );
    const first = flow.quitForUpdate(install);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(await flow.quit(), false);
    assert.deepEqual(await flow.quitForUpdate(install), {
      installing: false,
      why: 'asking',
    });
    answer(false);
    assert.deepEqual(await first, { installing: false, why: 'cancelled' });
  });
});

test('⌘Q closes the windows, never quits, and does nothing in the launcher', () => {
  assert.equal(commandQ({ inLauncher: false }), 'close-windows');
  assert.equal(commandQ({ inLauncher: true }), 'nothing');
  for (const inLauncher of [false, true]) {
    assert.notEqual(commandQ({ inLauncher }) as string, 'quit');
  }
});

test('the app’s own menu is set before the core is reached, so its Quit Offlane is never Electron’s', () => {
  // Electron's default menu has a Quit Offlane too, which ends only the app.
  const main = readFileSync(
    path.resolve(__dirname, '../../main/index.ts'),
    'utf8',
  );
  const ready = main.slice(main.indexOf('app.whenReady().then('));
  const menu = ready.indexOf('updateAppMenu();');
  assert.ok(menu > 0 && menu < ready.indexOf('await '));
});

describe('how long a quit may take', () => {
  test('five seconds over the socket, whatever the core does', () => {
    assert.equal(QUIT_WITHIN_MS, 5000);
    assert.equal(quitWithinMs(true, 8000), 5000);
    // In this process, the core's shutdown has the time it asks for.
    assert.equal(quitWithinMs(false, 8000), 8000);
  });

  test('a wait on the core gives up when it is late', async () => {
    const never = new Promise<void>(() => {});
    assert.equal(await waitAtMost(never, 20), 'late');
    assert.equal(await waitAtMost(Promise.resolve(), 1000), 'done');
    // A failure is the wait over too, not a quit held up.
    assert.equal(
      await waitAtMost(Promise.reject(new Error('gone')), 1000),
      'done',
    );
  });
});
