import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { trayMenu } from '../../main/launcher/screen/trayMenu';
import {
  jobAnnouncement,
  type QuickJob,
  runningSummary,
} from 'offlane-core/shared/launcher/quickJobs';
import { Throttle } from 'offlane-core/shared/throttle';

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
      downloads: [],
      runs: [{ title: 'Muting a.mov', detail: '40%' }],
      timers: [],
      clipboard: 'off',
    },
    {
      openLauncher: () => {},
      openDownloads: () => {},
      openSettings: () => {},
      openBackground: () => {},
      cancelTimer: () => {},
      pauseClipboard: () => {},
      resumeClipboard: () => {},
      closeProject: () => {},
      goToCaptureCards: () => {},
      stopAwake: () => {},
      unmuteMics: () => {},
      workSession: () => {},
      endWorkSession: () => {},
      reading: () => {},
      pauseRules: () => {},
      quit: () => {},
    },
  );
  const at = menu.findIndex(({ label }) => label?.startsWith('Downloads'));
  assert.deepEqual(
    [menu[at + 1].label, menu[at + 1].sublabel],
    ['Muting a.mov', '40%'],
  );
});
