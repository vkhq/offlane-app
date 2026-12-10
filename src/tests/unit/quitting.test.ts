// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  commandQ,
  downloadsRunning,
  quitAnswerHere,
  quitAnswerOf,
  quitChosen,
  QuitFlow,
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

/** A quit flow over a fake core: what it asked, and what it did, in order. */
function setUp(answers: unknown[], choose: boolean | (() => Promise<boolean>)) {
  const steps: string[] = [];
  const asked: QuitWords[] = [];
  const flow = new QuitFlow({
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

test('⌘Q closes the windows, never quits, and does nothing in the launcher', () => {
  assert.equal(commandQ({ inLauncher: false }), 'close-windows');
  assert.equal(commandQ({ inLauncher: true }), 'nothing');
  for (const inLauncher of [false, true]) {
    assert.notEqual(commandQ({ inLauncher }) as string, 'quit');
  }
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
