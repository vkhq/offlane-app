import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  type QuickDeps,
  type QuickQueue,
  QuickRuns,
} from '../../main/launcher/features/quickrun';
import { trayMenu } from '../../main/launcher/trayMenu';
import { checkRunRequest, secondaryOf } from '../../shared/launcher/commands';
import { firstSelected } from '../../shared/launcher/finished';
import type { LauncherItem } from '../../shared/launcher/types';
import type { Launch } from '../../shared/launcher/launch';
import {
  jobAnnouncement,
  type QuickJob,
  quickJobActions,
  runningSummary,
} from '../../shared/launcher/quickJobs';
import { Throttle } from '../../shared/throttle';
import type { Options, ToolJob } from '../../shared/tools';

const mute: Launch = {
  kind: 'instant',
  action: 'Mute Video',
  words: { doing: 'Muting', done: 'Muted' },
};
const options = {
  muted: { kind: 'toggle', label: 'Muted', value: true },
} as unknown as Options;

/** QuickRuns over a queue whose jobs end when told to, a clock that moves
 *  when told to, and what it recorded and asked to be cancelled. */
export function runs(more: Partial<QuickDeps> = {}) {
  const events = new EventEmitter();
  const jobs = new Map<string, ToolJob>();
  const cancelled: string[] = [];
  const started: { toolId: string; files: string[]; values: unknown }[] = [];
  const clock = { now: 1_000_000 };
  const state = { open: true };
  const sessions: (string | undefined)[] = [];
  const end = (id: string, change: Partial<ToolJob>) => {
    const job = { ...jobs.get(id)!, ...change };
    jobs.set(id, job);
    events.emit('job-updated', job);
  };
  const queue: QuickQueue = {
    run: (toolId, { files, values }) => {
      started.push({ toolId, files, values });
      return files.map((file) => {
        const job: ToolJob = {
          id: `${jobs.size}`,
          toolId,
          input: path.basename(file),
          status: 'queued',
          progress: null,
          outputs: [],
          createdAt: 0,
        };
        jobs.set(job.id, job);
        events.emit('job-updated', job);
        return job;
      });
    },
    cancel: (id) => {
      cancelled.push(id);
      end(id, { status: 'cancelled' });
    },
    optionsOf: () => options,
    outputsOf: (id) =>
      jobs.get(id)?.status === 'done'
        ? [`/out/${path.parse(jobs.get(id)!.input).name}-muted.mov`]
        : [],
    on: (event: string, listener: (value: never) => void) =>
      events.on(event, listener as (value: unknown) => void),
  };
  const quick = new QuickRuns({
    queue,
    ready: () => true,
    launchOf: (id) => (id === 'mute-video' ? mute : undefined),
    visible: () => state.open,
    changed: () => {},
    notify: () => {},
    now: () => clock.now,
    record: (run) => sessions.push(run.session),
    ...more,
  });
  return { quick, end, cancelled, started, clock, state, sessions };
}

describe('runs under way, in the panel', () => {
  test('⌘. cancels at once in the first minute, and asks twice after', () => {
    const { quick, cancelled, clock } = runs();
    const id = quick.start({ toolId: 'mute-video', paths: ['/a.mov'] });
    clock.now += 59_000;
    assert.equal(quick.act(id, 'cancel').ask, undefined);
    assert.deepEqual(cancelled, ['0']);

    const long = quick.start({ toolId: 'mute-video', paths: ['/b.mov'] });
    clock.now += 61_000;
    const asked = quick.act(long, 'cancel');
    assert.equal(asked.ask, 'Cancel Muting b.mov? It has run 1 min. ⌘. again');
    assert.deepEqual(cancelled, ['0']);
    clock.now += 1000;
    assert.equal(quick.act(long, 'cancel').ask, undefined);
    assert.deepEqual(cancelled, ['0', '1']);
  });

  test('only one under way is cancelled; an id it didn’t give is refused', () => {
    const { quick, end } = runs();
    const id = quick.start({ toolId: 'mute-video', paths: ['/a.mov'] });
    end('0', { status: 'done' });
    assert.throws(() => quick.act(id, 'cancel'), /can’t be done/);
    assert.throws(() => quick.act('forged', 'cancel'), /can’t be done/);
    assert.throws(() => quick.act(id, 'delete-everything'), /can’t be done/);
  });

  test('its title opens its session in History, by ids main made', () => {
    const { quick, sessions } = runs();
    const id = quick.start({ toolId: 'mute-video', paths: ['/a.mov'] });
    assert.equal(quick.list()[0].opens, true);
    const { session } = quick.act(id, 'session');
    assert.deepEqual(session, { toolId: 'mute-video', id: sessions[0] });
    assert.match(session?.id ?? '', /^[0-9a-f-]{36}$/);
    // Not recorded: nothing to open.
    const bare = runs({ record: undefined });
    const other = bare.quick.start({ toolId: 'mute-video', paths: ['/a.mov'] });
    assert.equal(bare.quick.list()[0].opens, undefined);
    assert.throws(() => bare.quick.act(other, 'session'));
  });

  test('nothing pushed to the page names a path', () => {
    const { quick, end } = runs();
    quick.start({ toolId: 'mute-video', paths: ['/Users/me/a.mov'] });
    end('0', { status: 'done' });
    assert.ok(!JSON.stringify(quick.list()).includes('/'));
  });
});

const job = (more: Partial<QuickJob>): QuickJob => ({
  id: 'a',
  toolId: 'mute-video',
  label: 'a.mov',
  title: 'Muting a.mov',
  detail: '',
  state: 'running',
  progress: null,
  made: 0,
  ...more,
});

test('the footer: how many are under way, and how far together', () => {
  assert.equal(runningSummary([]), null);
  assert.equal(runningSummary([job({ state: 'done' })]), null);
  assert.equal(
    runningSummary([
      job({ progress: 30 }),
      job({ id: 'b', progress: 60 }),
      job({ id: 'c', state: 'done' }),
    ]),
    '2 running · 45%',
  );
  assert.equal(
    runningSummary([job({ progress: 30 }), job({ id: 'b' })]),
    '2 running',
  );
});

test('VoiceOver hears a run start and end, not each percent', () => {
  const told = new Map<string, QuickJob['state']>();
  assert.equal(jobAnnouncement(told, [job({})]), 'Started: Muting a.mov');
  assert.equal(jobAnnouncement(told, [job({ progress: 40 })]), null);
  assert.equal(
    jobAnnouncement(told, [job({ state: 'done', title: 'Muted a.mov' })]),
    'Muted a.mov',
  );
  assert.equal(jobAnnouncement(told, []), null);
  assert.equal(told.size, 0);
});

describe('Throttle', () => {
  const clock = () => {
    const timers: { at: number; fn: () => void }[] = [];
    const time = { now: 0 };
    return {
      time,
      timers: {
        now: () => time.now,
        set: (fn: () => void, ms: number) => {
          const timer = { at: time.now + ms, fn };
          timers.push(timer);
          return timer;
        },
        clear: (timer: unknown) => {
          timers.splice(timers.indexOf(timer as (typeof timers)[0]), 1);
        },
      },
      tick: (ms: number) => {
        time.now += ms;
        for (const timer of timers.filter(({ at }) => at <= time.now)) {
          timers.splice(timers.indexOf(timer), 1);
          timer.fn();
        }
      },
    };
  };

  test('at most four a second, the last always coming through', () => {
    const { time, timers, tick } = clock();
    const at: number[] = [];
    const throttle = new Throttle(() => at.push(time.now), 250, timers);
    for (let step = 0; step < 100; step += 1) {
      throttle.call();
      tick(10);
    }
    // Asked every 10 ms for a second: told at once, then each 250 ms.
    assert.deepEqual(at, [0, 250, 500, 750, 1000]);
    tick(1000);
    assert.equal(at.length, 5);
  });

  test('flush calls now; cancel drops what was to come', () => {
    const { timers, tick } = clock();
    let calls = 0;
    const throttle = new Throttle(() => (calls += 1), 250, timers);
    throttle.call();
    throttle.call();
    throttle.cancel();
    tick(500);
    assert.equal(calls, 1);
    throttle.flush();
    assert.equal(calls, 2);
  });
});

test('the menu bar lists the runs under way under Downloads', () => {
  const menu = trayMenu(
    {
      hotkey: null,
      outputs: [],
      downloads: [],
      runs: [{ title: 'Muting a.mov', detail: '40%' }],
      timers: [],
      clipboard: 'off',
    },
    {
      openLauncher: () => {},
      reveal: () => {},
      openDownloads: () => {},
      openSettings: () => {},
      cancelTimer: () => {},
      pauseClipboard: () => {},
      resumeClipboard: () => {},
    },
  );
  const at = menu.findIndex(({ label }) => label?.startsWith('Downloads'));
  assert.deepEqual(
    [menu[at + 1].label, menu[at + 1].sublabel],
    ['Muting a.mov', '40%'],
  );
});

describe('just finished', () => {
  /** Runs one file to its end in an open panel, then hides it. */
  function finish(setup: ReturnType<typeof runs>, file: string, job: string) {
    const id = setup.quick.start({ toolId: 'mute-video', paths: [file] });
    setup.end(job, { status: 'done' });
    setup.quick.list();
    setup.quick.closed();
    return id;
  }

  test('a card, then once the panel hides a row, for ten minutes', () => {
    const setup = runs();
    const { quick, clock } = setup;
    const id = quick.start({ toolId: 'mute-video', paths: ['/a.mov'] });
    setup.end('0', { status: 'done' });
    assert.equal(quick.list().length, 1);
    // Not also a row while its card is there.
    assert.deepEqual(quick.finished(), []);
    quick.closed();
    assert.deepEqual(quick.list(), []);
    const [row] = quick.finished();
    assert.deepEqual(
      [row.id, row.source, row.title, row.fresh, row.actions],
      [
        `run:${id}`,
        'run',
        'Muted a.mov',
        true,
        ['open', 'reveal', 'quick-look', 'hold', 'dismiss'],
      ],
    );
    assert.deepEqual(quick.rowOf(row.id)?.outputs, ['/out/a-muted.mov']);
    assert.deepEqual([...quick.finishedFiles()], ['/out/a-muted.mov']);
    clock.now += 10 * 60_000;
    assert.equal(quick.finished().length, 1);
    clock.now += 1;
    assert.deepEqual(quick.finished(), []);
    assert.equal(quick.rowOf(row.id), null);
    quick.closed();
    assert.equal(quick.offers(row.id), false);
  });

  test('the newest three, newest first; seen ones no longer take the selection', () => {
    const setup = runs();
    const { quick, clock } = setup;
    for (const [at, name] of ['a', 'b', 'c', 'd'].entries()) {
      clock.now += 1000;
      finish(setup, `/${name}.mov`, `${at}`);
    }
    const rows = quick.finished();
    assert.deepEqual(
      rows.map(({ title }) => title),
      ['Muted d.mov', 'Muted c.mov', 'Muted b.mov'],
    );
    assert.ok(rows.every(({ fresh }) => fresh));
    quick.closed();
    assert.ok(quick.finished().every(({ fresh }) => !fresh));
  });

  test('several files are one row, shown in Finder with ↵', () => {
    const setup = runs();
    const { quick } = setup;
    quick.start({ toolId: 'mute-video', paths: ['/a.mov', '/b.mov'] });
    setup.end('0', { status: 'done' });
    setup.end('1', { status: 'done' });
    quick.list();
    quick.closed();
    const [row] = quick.finished();
    assert.equal(row.title, 'Muted 2 files');
    assert.deepEqual(row.actions, ['reveal', 'quick-look', 'hold', 'dismiss']);
    assert.deepEqual(quick.rowOf(row.id)?.outputs, [
      '/out/a-muted.mov',
      '/out/b-muted.mov',
    ]);
  });

  test('only rows handed out this show are known; dismiss puts one away', () => {
    const setup = runs();
    const id = finish(setup, '/a.mov', '0');
    const item = `run:${id}`;
    assert.equal(setup.quick.offers(item), false);
    setup.quick.finished();
    assert.equal(setup.quick.offers(item), true);
    assert.equal(setup.quick.offers(`run:${'0'.repeat(36)}`), false);
    setup.quick.dismiss(item);
    assert.deepEqual(setup.quick.finished(), []);
  });

  test('a hidden panel is handed nothing', () => {
    const setup = runs();
    const id = finish(setup, '/a.mov', '0');
    setup.state.open = false;
    assert.equal(setup.quick.finished().length, 1);
    assert.equal(setup.quick.offers(`run:${id}`), false);
  });

  test('gone when the launcher is turned off or reset', () => {
    const setup = runs();
    finish(setup, '/a.mov', '0');
    setup.quick.forget();
    assert.deepEqual(setup.quick.finished(), []);
    assert.deepEqual(setup.quick.list(), []);
  });

  test('a row’s files are named by their place, checked', () => {
    const known = { has: () => true };
    const run = `run:${'a'.repeat(8)}-${'b'.repeat(4)}-${'c'.repeat(4)}-${'d'.repeat(4)}-${'e'.repeat(12)}`;
    const ask = (more: object) =>
      checkRunRequest({ itemId: run, query: '', ...more }, new Set(), known);
    assert.equal(ask({ action: 'open', index: 2 })?.index, 2);
    assert.equal(ask({ action: 'open', index: -1 }), null);
    assert.equal(ask({ action: 'open', index: 1.5 }), null);
    assert.equal(ask({ action: 'reveal', index: 0 }), null);
    assert.equal(ask({ action: 'trash' }), null);
    assert.equal(
      checkRunRequest(
        { itemId: 'run:../../etc', action: 'open', query: '' },
        new Set(),
        known,
      ),
      null,
    );
  });

  test('the first row selected skips one already seen', () => {
    const run = (fresh: boolean): LauncherItem => ({
      id: 'run:x',
      source: 'run',
      title: 'Muted a.mov',
      actions: ['open'],
      ...(fresh && { fresh: true as const }),
    });
    const app: LauncherItem = {
      id: 'app:x',
      source: 'app',
      title: 'X',
      actions: ['open'],
    };
    assert.equal(firstSelected([run(true), app]), 0);
    assert.equal(firstSelected([run(false), app]), 1);
    assert.equal(firstSelected([run(false)]), 0);
  });
});

describe('failed runs', () => {
  test('part failed: "Muted 4 files, 1 failed"; trying again runs only that one', () => {
    const setup = runs();
    const { quick, end, started } = setup;
    const id = quick.start({
      toolId: 'mute-video',
      paths: ['/v/a.mov', '/v/b.mov', '/v/c.mov', '/v/d.mov', '/v/e.mov'],
    });
    for (const job of ['0', '1', '3', '4']) end(job, { status: 'done' });
    end('2', { status: 'failed', error: 'No video stream.' });
    const [card] = quick.list();
    assert.equal(card.title, 'Muted 4 files, 1 failed');
    assert.equal(card.detail, '1 failed. c.mov: No video stream.');
    assert.equal(card.retry, true);
    assert.deepEqual(quickJobActions(card), ['reveal', 'retry', 'dismiss']);
    // What failed, from main's own record of which job ran on which file.
    const again = quick.retry(id);
    assert.deepEqual(started.at(-1)?.files, ['/v/c.mov']);
    assert.deepEqual(started.at(-1)?.values, started[0].values);
    assert.notEqual(again, id);
    // Not twice; the part that worked stays, with its files.
    assert.throws(() => quick.retry(id), /can’t be done/);
    const kept = quick.list().find((one) => one.id === id);
    assert.equal(kept?.made, 4);
    assert.equal(kept?.retry, undefined);
  });

  test('all failed: Try Again (↵), Change Settings, Dismiss; tried again, it gives way', () => {
    const setup = runs();
    const { quick, end, started } = setup;
    const id = quick.start({
      toolId: 'mute-video',
      paths: ['/v/a.mov', '/v/b.mov'],
    });
    end('0', { status: 'failed', error: 'Broken.' });
    end('1', { status: 'failed', error: 'Broken.' });
    const [card] = quick.list();
    assert.deepEqual(quickJobActions(card), ['retry', 'settings', 'dismiss']);
    assert.deepEqual(quick.settingsOf(id), {
      toolId: 'mute-video',
      paths: ['/v/a.mov', '/v/b.mov'],
      values: { muted: true },
    });
    // Asked of the card: what it opens with, for the caller to run or open.
    assert.deepEqual(quick.act(id, 'retry').settings?.paths, [
      '/v/a.mov',
      '/v/b.mov',
    ]);
    quick.retry(id);
    assert.deepEqual(started.at(-1)?.files, ['/v/a.mov', '/v/b.mov']);
    assert.deepEqual(
      quick.list().map((one) => one.id === id),
      [false],
    );
  });

  test('as rows once the card has gone: ↵ tries again, ⌘↵ changes settings', () => {
    const setup = runs();
    const { quick, end } = setup;
    quick.start({ toolId: 'mute-video', paths: ['/v/a.mov'] });
    end('0', { status: 'failed', error: 'Broken.' });
    quick.list();
    quick.closed();
    const [row] = quick.finished();
    assert.deepEqual(row.actions, ['try-again', 'change-settings', 'dismiss']);
    assert.equal(secondaryOf(row), 'change-settings');
    assert.equal(row.subtitle, 'a.mov: Broken.');
  });

  test('one still running, or one that worked, isn’t tried again', () => {
    const setup = runs();
    const { quick, end } = setup;
    const id = quick.start({ toolId: 'mute-video', paths: ['/v/a.mov'] });
    assert.throws(() => quick.retry(id));
    end('0', { status: 'done' });
    assert.throws(() => quick.retry(id));
    assert.throws(() => quick.retry('forged'));
  });
});
