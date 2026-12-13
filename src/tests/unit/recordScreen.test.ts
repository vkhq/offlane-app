// SPDX-License-Identifier: GPL-3.0-or-later
// Recording the screen, as the app shows it: what the core's state becomes
// for the page and the bar, what a page may send, where the bar goes, when
// it shows, what Stop hands on, and the refusals: a Mac too old, a start
// while one is under way, a press from a page that isn't the bar, and what
// doesn't fit.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RECORD_WORDS } from 'offlane-core/shared/capture/recording';
import { catalog } from 'offlane-core/shared';
import type { Effect } from 'offlane-core/shared/launcher/effects';

import {
  type BarWindow,
  RecordingFollower,
} from '../../main/recordScreen/follow';
import { registerRecordScreenIpc } from '../../main/recordScreen/ipc';
import { PAGE_CHANNELS, PAGE_EVENTS } from '../../main/ipc/pages';
import { captureArt } from '../../renderer/launcher/captureArt';
import { commandArt } from '../../renderer/launcher/rowArt';
import {
  APP_TOOLS,
  appToolsMissing,
  withAppTools,
} from '../../renderer/tools/appTools';
import {
  BAR_MARGIN,
  BAR_NOTE_MS,
  barPlace,
  barShows,
  IDLE,
  isRecordAct,
  RECORD_SCREEN_IPC,
  type RecordingView,
  recordingViewOf,
  secondsAt,
  soundChangeOf,
  soundOf,
  startOf,
  stillOnScreen,
  unableOn,
  underWay,
} from '../../shared/recordScreen';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SOUND = {
  systemAudio: true,
  microphone: false,
  camera: false,
  shortcuts: false,
};
const recordingState = (more: Record<string, unknown> = {}) => ({
  state: 'recording',
  id: ID,
  elapsed: 4000,
  at: 1_000_000,
  sound: SOUND,
  ...more,
});

describe('a recording as the pages see it', () => {
  test('recording and paused keep their time, and never the capture’s id', () => {
    const view = recordingViewOf(recordingState({ low: true }));
    assert.deepEqual(view, {
      state: 'recording',
      elapsed: 4000,
      at: 1_000_000,
      low: true,
    });
    assert.ok(!JSON.stringify(view).includes(ID));
    assert.deepEqual(recordingViewOf(recordingState({ state: 'paused' })), {
      state: 'paused',
      elapsed: 4000,
      at: 1_000_000,
      low: false,
    });
  });

  test('starting and saving are only that', () => {
    assert.deepEqual(recordingViewOf({ state: 'starting' }), {
      state: 'starting',
    });
    assert.deepEqual(recordingViewOf({ state: 'saving', extra: 1 }), {
      state: 'saving',
    });
  });

  test('an end says why, unless the person stopped it and it was kept', () => {
    assert.deepEqual(
      recordingViewOf({ state: 'idle', ended: { why: 'asked', capture: ID } }),
      { state: 'idle', kept: true },
    );
    assert.deepEqual(
      recordingViewOf({ state: 'idle', ended: { why: 'disk', capture: ID } }),
      { state: 'idle', note: RECORD_WORDS.ended.disk, kept: true },
    );
    assert.deepEqual(
      recordingViewOf({ state: 'idle', ended: { why: 'screen' } }),
      { state: 'idle', note: RECORD_WORDS.nothing, kept: false },
    );
    // An end the app doesn't know is no end at all.
    assert.deepEqual(
      recordingViewOf({ state: 'idle', ended: { why: 'meteor' } }),
      IDLE,
    );
  });

  test('what doesn’t fit is ignored', () => {
    for (const bad of [
      null,
      'recording',
      [],
      { state: 'recording' },
      recordingState({ elapsed: -1 }),
      recordingState({ at: Number.NaN }),
      recordingState({ elapsed: '4000' }),
      { state: 'unknown' },
    ]) {
      assert.equal(recordingViewOf(bad), null, JSON.stringify(bad));
    }
  });

  test('the time goes on only while recording', () => {
    const running = recordingViewOf(recordingState())!;
    assert.equal(secondsAt(running, 1_000_000 + 2999), 6);
    // A clock set back never counts down.
    assert.equal(secondsAt(running, 0), 4);
    const paused = recordingViewOf(recordingState({ state: 'paused' }))!;
    assert.equal(secondsAt(paused, 9_000_000), 4);
    assert.equal(secondsAt(IDLE, 9_000_000), 0);
  });

  test('a Mac before macOS 15 can’t record, and says so', () => {
    assert.equal(unableOn('14.7.1'), RECORD_WORDS.tooOld);
    assert.equal(unableOn('13.0'), RECORD_WORDS.tooOld);
    assert.equal(unableOn('15.0'), null);
    assert.equal(unableOn('27.0.1'), null);
    // One that can't be read is the core's to refuse.
    assert.equal(unableOn('beta'), null);
  });
});

describe('what a page may send', () => {
  test('a change of sound is only the three choices, each on or off', () => {
    assert.deepEqual(soundChangeOf({ camera: true }), { camera: true });
    assert.deepEqual(soundChangeOf(SOUND), SOUND);
    for (const bad of [
      null,
      [],
      {},
      { camera: 'yes' },
      { camera: true, path: '/etc' },
      { ...SOUND, extra: true },
    ]) {
      assert.throws(() => soundChangeOf(bad), /Invalid request/);
    }
  });

  test('a start names a target and all three choices', () => {
    assert.deepEqual(startOf('window', SOUND), { target: 'window', ...SOUND });
    assert.throws(() => startOf('display', SOUND), /Invalid request/);
    assert.throws(() => startOf('area', { camera: true }), /Invalid request/);
    assert.throws(() => startOf('area', null), /Invalid request/);
  });

  test('the sound the core answered holds all three', () => {
    assert.deepEqual(soundOf(SOUND), SOUND);
    assert.equal(soundOf({ systemAudio: true }), null);
  });

  test('only pause, resume and stop are acts', () => {
    for (const act of ['pause', 'resume', 'stop']) assert.ok(isRecordAct(act));
    for (const act of ['start', 'Stop', null, 1]) assert.ok(!isRecordAct(act));
  });

  test('each channel answers one page, and each event goes to one', () => {
    const { state, setOptions, start, cancel } = RECORD_SCREEN_IPC;
    for (const channel of [state, setOptions, start, cancel]) {
      assert.equal(PAGE_CHANNELS[channel]?.page, 'main', channel);
    }
    // Each act reaches the one method it names.
    for (const act of ['pause', 'resume', 'stop'] as const) {
      assert.deepEqual(PAGE_CHANNELS[RECORD_SCREEN_IPC[act]], {
        page: 'main',
        method: `capture.record.${act}`,
      });
    }
    // The bar is the launcher's page: main asks the core for it.
    assert.deepEqual(PAGE_CHANNELS[RECORD_SCREEN_IPC.barAct], {
      page: 'launcher',
      method: null,
    });
    assert.equal(PAGE_EVENTS[RECORD_SCREEN_IPC.changed], 'main');
    assert.equal(PAGE_EVENTS[RECORD_SCREEN_IPC.barView], 'launcher');
  });
});

describe('the bar', () => {
  test('shows while one is under way, says why one ended, else goes', () => {
    const running = recordingViewOf(recordingState())!;
    assert.equal(barShows(running), 'show');
    assert.equal(barShows({ state: 'saving' }), 'show');
    // The person is picking an area or a window: the bar mustn't cover it.
    assert.equal(barShows({ state: 'starting' }), 'hide');
    assert.equal(barShows({ state: 'idle', kept: true }), 'hide');
    assert.equal(barShows({ state: 'idle', note: 'Gone', kept: true }), 'note');
    assert.ok(underWay(running));
    assert.ok(!underWay({ state: 'starting' }));
  });

  test('goes at the top middle of the display, under the menu bar', () => {
    const area = { x: -1440, y: 25, width: 1440, height: 875 };
    assert.deepEqual(barPlace(area, { width: 320, height: 64 }), {
      x: -880,
      y: 25 + BAR_MARGIN,
      width: 320,
      height: 64,
    });
  });

  test('a place it was moved to is kept only while it is on a display', () => {
    const areas = [
      { x: 0, y: 25, width: 1440, height: 875 },
      { x: 1440, y: 0, width: 1920, height: 1080 },
    ];
    const size = { width: 320, height: 64 };
    assert.ok(stillOnScreen({ x: 1500, y: 900, ...size }, areas));
    // The display it was on was unplugged.
    assert.ok(!stillOnScreen({ x: 3500, y: 200, ...size }, areas));
    assert.ok(!stillOnScreen({ x: 100, y: 950, ...size }, areas));
  });
});

/** A follower on fakes, with what it did written down. */
function follower(
  options: { macos?: string; answers?: Record<string, unknown> } = {},
) {
  const calls: { method: string; params: unknown }[] = [];
  const shown: RecordingView[] = [];
  const told: RecordingView[] = [];
  const carried: Effect[][] = [];
  let hidden = 0;
  let made = 0;
  let timer: (() => void) | null = null;
  const bar: BarWindow = {
    show: (view) => shown.push(view),
    hide: () => {
      hidden += 1;
    },
  };
  const answers: Record<string, unknown> = {
    'capture.record.state': { state: { state: 'idle' } },
    'capture.record.options': { options: SOUND },
    'capture.record.start': { state: recordingState() },
    'capture.record.pause': { state: recordingState({ state: 'paused' }) },
    'capture.record.resume': { state: recordingState() },
    'capture.record.stop': {
      capture: { id: ID, kind: 'recording' },
      effects: [{ kind: 'show' }, 'not an effect'],
    },
    ...options.answers,
  };
  const it = new RecordingFollower({
    call: async (method, params) => {
      calls.push({ method, params });
      const answer = answers[method];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    carryOut: async (effects) => {
      carried.push(effects);
    },
    makeBar: () => {
      made += 1;
      return bar;
    },
    tellPage: (view) => told.push(view),
    macos: options.macos ?? '15.4',
    setTimeout: (fn) => {
      timer = fn;
      return 1;
    },
    clearTimeout: () => {
      timer = null;
    },
  });
  return {
    it,
    calls,
    shown,
    told,
    carried,
    hidden: () => hidden,
    made: () => made,
    fire: () => {
      const fn = timer;
      timer = null;
      fn?.();
    },
    pending: () => timer !== null,
  };
}

describe('following a recording', () => {
  test('a recording started anywhere shows the bar, and the page is told', () => {
    const f = follower();
    f.it.told({ state: 'starting' });
    assert.equal(f.made(), 0);
    f.it.told(recordingState());
    f.it.told(recordingState({ state: 'paused' }));
    assert.equal(f.made(), 1);
    assert.deepEqual(
      f.shown.map(({ state }) => state),
      ['recording', 'paused'],
    );
    assert.deepEqual(
      f.told.map(({ state }) => state),
      ['starting', 'recording', 'paused'],
    );
  });

  test('a recording that ended by itself is said on the bar for a moment', () => {
    const f = follower();
    f.it.told(recordingState());
    f.it.told({ state: 'idle', ended: { why: 'screen', capture: ID } });
    assert.equal(f.shown.at(-1)?.state, 'idle');
    assert.ok(f.pending());
    f.fire();
    assert.equal(f.hidden(), 1);
  });

  test('a new recording before the note goes keeps the bar', () => {
    const f = follower();
    f.it.told({ state: 'idle', ended: { why: 'disk', capture: ID } });
    f.it.told(recordingState());
    assert.ok(!f.pending());
    assert.equal(f.hidden(), 0);
  });

  test('what doesn’t fit changes nothing', () => {
    const f = follower();
    f.it.told(recordingState());
    f.it.told({ state: 'recording', elapsed: 'soon' });
    assert.equal(f.it.current().state, 'recording');
    assert.equal(f.told.length, 1);
  });

  test('Stop keeps it and hands on what the core gave back, effects only', async () => {
    const f = follower();
    f.it.told(recordingState());
    await f.it.act('stop');
    assert.deepEqual(
      f.calls.map(({ method }) => method),
      ['capture.record.stop'],
    );
    assert.deepEqual(f.carried, [[{ kind: 'show' }]]);
  });

  test('a second Stop while saving asks the core once', async () => {
    const f = follower();
    f.it.told(recordingState());
    await Promise.all([f.it.act('stop'), f.it.act('stop')]);
    assert.equal(
      f.calls.filter(({ method }) => method === 'capture.record.stop').length,
      1,
    );
  });

  test('Stop that the core refuses hands nothing on', async () => {
    const f = follower({
      answers: { 'capture.record.stop': new Error(RECORD_WORDS.none) },
    });
    await assert.rejects(f.it.act('stop'), /No recording is under way/);
    assert.deepEqual(f.carried, []);
  });

  test('Pause and Resume go to the core and draw its answer', async () => {
    const f = follower();
    f.it.told(recordingState());
    assert.equal((await f.it.act('pause')).state, 'paused');
    assert.equal((await f.it.act('resume')).state, 'recording');
  });

  test('a Pause that fails is said on the bar, and the bar comes back', () => {
    const f = follower();
    f.it.told(recordingState());
    f.it.failed(RECORD_WORDS.pauses);
    const last = f.shown.at(-1);
    assert.ok(last && 'note' in last && last.note === RECORD_WORDS.pauses);
    f.fire();
    const after = f.shown.at(-1);
    assert.ok(after && !('note' in after && after.note));
  });

  test('a start is refused, unasked, on a Mac too old', async () => {
    const f = follower({ macos: '14.6' });
    await assert.rejects(
      f.it.start({ target: 'area', ...SOUND }),
      /needs macOS 15/,
    );
    assert.equal(f.calls.length, 0);
    assert.equal((await f.it.pageState()).unable, RECORD_WORDS.tooOld);
  });

  test('a start is refused while one is under way', async () => {
    const f = follower();
    f.it.told(recordingState());
    await assert.rejects(
      f.it.start({ target: 'screen', ...SOUND }),
      /under way/,
    );
    assert.ok(!f.calls.some(({ method }) => method === 'capture.record.start'));
  });

  test('Esc while picking leaves nothing started', async () => {
    const f = follower({
      answers: { 'capture.record.start': { state: null } },
    });
    const view = await f.it.start({ target: 'window', ...SOUND });
    assert.equal(view.state, 'idle');
    assert.equal(f.made(), 0);
  });

  test('a refusal from the core is the page’s to say', async () => {
    const f = follower({
      answers: { 'capture.record.start': new Error(RECORD_WORDS.allow) },
    });
    await assert.rejects(
      f.it.start({ target: 'area', ...SOUND }),
      /Allow Offlane in Screen Recording/,
    );
  });

  test('the page is told how it stands and the sound chosen', async () => {
    const f = follower({
      answers: { 'capture.record.state': { state: recordingState() } },
    });
    const state = await f.it.pageState();
    assert.equal(state.recording.state, 'recording');
    assert.deepEqual(state.sound, SOUND);
    assert.equal(state.unable, null);
  });

  test('a core that comes back with nothing under way takes the bar away', async () => {
    const f = follower();
    f.it.told(recordingState());
    await f.it.refresh();
    assert.equal(f.it.current().state, 'idle');
    assert.equal(f.hidden(), 1);
  });

  test('quitting the app takes the bar away and stops nothing', () => {
    const f = follower();
    f.it.told(recordingState());
    f.it.close();
    assert.equal(f.hidden(), 1);
    assert.equal(f.calls.length, 0);
  });

  test('where the person moved the bar is kept', () => {
    const f = follower();
    const place = { x: 10, y: 600, width: 320, height: 64 };
    f.it.movedTo(place);
    assert.deepEqual(f.it.barMoved(), place);
  });
});

describe('the pages’ messages', () => {
  type Handler = (page: { id: number }, ...args: unknown[]) => unknown;
  function register(f: ReturnType<typeof follower>, barPage: number | null) {
    const handlers = new Map<string, Handler>();
    const logged: string[] = [];
    registerRecordScreenIpc({
      handleFrom: (channel, fn) => handlers.set(channel, fn),
      onFromLauncher: (channel, fn) => handlers.set(channel, fn),
      mainPage: () => 1,
      barPage: () => barPage,
      follower: f.it,
      log: (line) => logged.push(line),
    });
    return { handlers, logged };
  }

  test('only the main window’s page may record', async () => {
    const f = follower();
    const { handlers } = register(f, 2);
    const start = handlers.get(RECORD_SCREEN_IPC.start)!;
    await assert.rejects(
      async () => start({ id: 7 }, 'area', SOUND),
      /Forbidden/,
    );
    await assert.rejects(
      async () => start({ id: 1 }, 'area', { camera: 'on' }),
      /Invalid request/,
    );
    assert.equal(f.calls.length, 0);
    await start({ id: 1 }, 'area', SOUND);
    assert.deepEqual(f.calls.at(-1), {
      method: 'capture.record.start',
      params: { target: 'area', ...SOUND },
    });
  });

  test('an act from the page reaches only its own method', async () => {
    const f = follower();
    f.it.told(recordingState());
    const { handlers } = register(f, 2);
    await assert.rejects(
      async () => handlers.get(RECORD_SCREEN_IPC.pause)!({ id: 9 }),
      /Forbidden/,
    );
    await handlers.get(RECORD_SCREEN_IPC.pause)!({ id: 1 });
    assert.deepEqual(
      f.calls.map(({ method }) => method),
      ['capture.record.pause'],
    );
  });

  test('a press counts only from the bar’s own window', async () => {
    const f = follower();
    f.it.told(recordingState());
    const { handlers } = register(f, 2);
    // The launcher's panel is the same page, in another window.
    const press = handlers.get(RECORD_SCREEN_IPC.barAct)!;
    press({ id: 3 }, 'stop');
    press({ id: 2 }, 'explode');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.calls.length, 0);
    press({ id: 2 }, 'pause');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      f.calls.map(({ method }) => method),
      ['capture.record.pause'],
    );
  });

  test('a press the core refuses is said on the bar and logged', async () => {
    const f = follower({
      answers: { 'capture.record.pause': new Error(RECORD_WORDS.pauses) },
    });
    f.it.told(recordingState());
    const { handlers, logged } = register(f, 2);
    handlers.get(RECORD_SCREEN_IPC.barAct)!({ id: 2 }, 'pause');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(logged.length, 1);
    const last = f.shown.at(-1);
    assert.ok(last && 'note' in last && last.note === RECORD_WORDS.pauses);
    assert.ok(BAR_NOTE_MS > 0);
  });
});

describe('Record Screen among the video tools', () => {
  test('is listed with the video tools until the catalogue has its own', () => {
    const listed = withAppTools(catalog);
    const entry = listed.find(
      ({ manifest }) => manifest.id === 'record-screen',
    );
    assert.equal(entry?.group, 'video');
    const own = { group: 'video', manifest: { ...APP_TOOLS[0].manifest } };
    assert.deepEqual(appToolsMissing([...catalog, own]), []);
    assert.equal(
      withAppTools([...catalog, own]).filter(
        ({ manifest }) => manifest.id === 'record-screen',
      ).length,
      1,
    );
  });

  test('every recording and capture command has its picture', () => {
    for (const id of Object.keys(captureArt) as (keyof typeof captureArt)[]) {
      assert.equal(commandArt[id], captureArt[id], id);
    }
  });
});
