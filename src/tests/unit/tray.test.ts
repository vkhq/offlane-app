import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MICS_MUTED_SIGN,
  menuName,
  trayMenu,
  type TrayState,
  trayText,
  trayTitle,
  trayToolTip,
} from '../../main/launcher/screen/trayMenu';
import type { RulesMenu } from '../../shared/rules/sentence';

const MINUTE = 60_000;
/** A session with 25 minutes of work left, ending at `until`. */
const session = (over: Record<string, unknown> = {}) => ({
  goal: 'Write the report',
  list: 'Distractions',
  onBreak: false,
  until: 10 * MINUTE,
  endsAt: 10 * MINUTE,
  left: 25 * MINUTE,
  ...over,
});

const calls: string[] = [];
const actions = {
  openLauncher: () => void calls.push('launcher'),
  openDownloads: () => void calls.push('downloads'),
  openSettings: () => void calls.push('settings'),
  openBackground: () => void calls.push('background'),
  cancelTimer: (id: string) => void calls.push(`cancel ${id}`),
  pauseClipboard: () => void calls.push('pause clipboard'),
  resumeClipboard: () => void calls.push('resume clipboard'),
  stopAwake: () => void calls.push('stop awake'),
  unmuteMics: () => void calls.push('unmute mics'),
  workSession: (command: string) => void calls.push(`session ${command}`),
  endWorkSession: (early: boolean) =>
    void calls.push(early ? 'end session early' : 'end session'),
  reading: (command: string) => void calls.push(`reading ${command}`),
  pauseRules: (paused: boolean) =>
    void calls.push(paused ? 'pause rules' : 'resume rules'),
  closeProject: (id: string) => void calls.push(`close project ${id}`),
  goToCaptureCards: () => void calls.push('go to capture cards'),
  quit: () => void calls.push('quit'),
};
const menu = (state: Partial<TrayState> = {}) =>
  trayMenu(
    {
      hotkey: 'Alt+Space',
      downloads: [],
      timers: [],
      clipboard: 'off',
      ...state,
    },
    actions,
  );
const labels = (state?: Partial<TrayState>) =>
  menu(state).map(({ label, type }) => label ?? type);

describe('trayMenu', () => {
  test('says what the core does in the background, each line opening Settings › Background', () => {
    const items = menu({
      background: {
        jobs: 2,
        jobsLine: 'Background: 2 Jobs',
        downloads: ['Whisper Small: 40%'],
      },
    });
    const at = items.findIndex(({ label }) => label === 'Background: 2 Jobs');
    assert.ok(at > 0);
    assert.equal(items[at - 1].label, 'Downloads: None Running');
    assert.equal(items[at + 1].label, 'Whisper Small: 40%');
    calls.length = 0;
    items[at].click?.({} as never, undefined, {} as never);
    items[at + 1].click?.({} as never, undefined, {} as never);
    assert.deepEqual(calls, ['background', 'background']);
    // With nothing in the background, nothing is said.
    assert.deepEqual(
      labels({ background: { jobs: 0, jobsLine: null, downloads: [] } }),
      labels(),
    );
  });

  test('lists everything, with nothing running, and no outputs', () => {
    assert.deepEqual(labels(), [
      'Open Launcher',
      'separator',
      'Downloads: None Running',
      'separator',
      'Launcher Settings…',
      'separator',
      'Quit Offlane',
    ]);
  });

  test('Quit Offlane is the last item, after a separator, whatever else is listed', () => {
    for (const state of [
      {},
      { timers: [{ id: 'a', name: 'Tea', ends: '15:42' }] },
      { clipboard: 'on' as const, awake: 'Staying Awake' },
      { micsMuted: true as const, workSession: session() },
    ]) {
      const items = menu(state);
      const last = items[items.length - 1];
      assert.equal(last.label, 'Quit Offlane');
      // No shortcut: it ends all of Offlane.
      assert.equal(last.accelerator, undefined);
      assert.equal(items[items.length - 2].type, 'separator');
      calls.length = 0;
      last.click?.({} as never, undefined, {} as never);
      assert.deepEqual(calls, ['quit']);
    }
  });

  test('shows the hotkey only if it was given', () => {
    assert.equal(menu()[0].accelerator, 'Alt+Space');
    assert.equal(menu()[0].registerAccelerator, false);
    assert.equal(menu({ hotkey: null })[0].accelerator, undefined);
  });

  test('counts downloads under way, not waiting, paused or done', () => {
    const downloads = (
      [
        'queued',
        'probing',
        'downloading',
        'processing',
        'paused',
        'completed',
        'failed',
        'canceled',
      ] as const
    ).map((status) => ({ status }));
    assert.ok(labels({ downloads }).includes('Downloads: 3 Running'));
  });

  test('each item does its own thing', () => {
    calls.length = 0;
    for (const { click } of menu()) {
      (click as (() => void) | undefined)?.();
    }
    assert.deepEqual(calls, ['launcher', 'downloads', 'settings', 'quit']);
  });
});

test('running timers, each with a way to cancel it', () => {
  calls.length = 0;
  const timers = [{ id: 'a', name: 'Tea & Cake', ends: '15:42' }];
  const all = menu({ timers });
  const row = all.find(({ label }) => label === 'Tea && Cake, ends at 15:42');
  assert.ok(row);
  const [cancel] = row.submenu as { label: string; click: () => void }[];
  assert.equal(cancel.label, 'Cancel Timer');
  cancel.click();
  assert.deepEqual(calls, ['cancel a']);
  assert.ok(!labels().includes('Timers'));
});

test('says how the Mac is kept awake, with a way to stop', () => {
  calls.length = 0;
  const all = menu({ awake: 'Staying Awake Until 15:42' });
  const at = all.findIndex(
    ({ label }) => label === 'Staying Awake Until 15:42',
  );
  // Above Downloads, in a part of its own, as the timers are.
  assert.ok(at > 0);
  assert.equal(all[at - 1].type, 'separator');
  assert.equal(all[at + 1].type, 'separator');
  assert.equal(all[at + 2].label, 'Downloads: None Running');
  const [stop] = all[at].submenu as { label: string; click: () => void }[];
  assert.equal(stop.label, 'Stop Staying Awake');
  stop.click();
  assert.deepEqual(calls, ['stop awake']);
  // An app's name is the person's to choose: shown as any name is.
  assert.ok(
    labels({ awake: 'Staying Awake While A & B Runs' }).includes(
      'Staying Awake While A && B Runs',
    ),
  );
  assert.ok(!labels().some((label) => label?.includes('Awake')));
});

test('says the microphones are muted, with a way to unmute them', () => {
  calls.length = 0;
  const all = menu({ micsMuted: true });
  const at = all.findIndex(({ label }) => label === 'Microphones Muted');
  // Above Downloads, in a part of its own, said first and then offered.
  assert.ok(at > 0);
  assert.equal(all[at].type, 'header');
  assert.equal(all[at - 1].type, 'separator');
  const unmute = all[at + 1] as { label: string; click: () => void };
  assert.equal(unmute.label, 'Unmute All Microphones');
  assert.equal(all[at + 2].type, 'separator');
  assert.equal(all[at + 3].label, 'Downloads: None Running');
  unmute.click();
  assert.deepEqual(calls, ['unmute mics']);
  assert.ok(!labels().some((label) => label?.includes('Microphones')));
});

describe('folder rules in the menu', () => {
  const withRules = (rules: RulesMenu | null) =>
    trayMenu(
      { hotkey: null, downloads: [], timers: [], clipboard: 'off' },
      actions,
      rules,
    );

  test('a rule at work, by its folder, with Pause All Rules', () => {
    calls.length = 0;
    const all = withRules({
      paused: false,
      lines: ['Downloads: Running on 2 files'],
    });
    const at = all.findIndex(({ label }) => label === 'Folder Rules');
    assert.ok(at > 0);
    assert.equal(all[at].type, 'header');
    assert.equal(all[at + 1].label, 'Downloads: Running on 2 files');
    assert.equal(all[at + 1].enabled, false);
    const pause = all[at + 2] as { label: string; click: () => void };
    assert.equal(pause.label, 'Pause All Rules');
    assert.equal(all[at + 3].type, 'separator');
    assert.equal(all[at + 4].label, 'Downloads: None Running');
    pause.click();
    assert.deepEqual(calls, ['pause rules']);
  });

  test('paused, the way to carry on', () => {
    calls.length = 0;
    const all = withRules({ paused: true, lines: [] });
    const resume = all.find(({ label }) => label === 'Resume All Rules') as {
      click: () => void;
    };
    resume.click();
    assert.deepEqual(calls, ['resume rules']);
  });

  test('nothing while no rule is at work', () => {
    assert.ok(!withRules(null).some(({ label }) => label?.includes('Rules')));
  });
});

describe('a work session in the menu', () => {
  test('its goal, what is left, a break and the end, above the rest', () => {
    calls.length = 0;
    const all = menu({ workSession: session() });
    const at = all.findIndex(({ label }) => label === 'Work Session');
    assert.ok(at > 0);
    assert.equal(all[at].type, 'header');
    assert.equal(all[at - 1].type, 'separator');
    assert.equal(all[at + 1].label, 'Write the report');
    assert.equal(
      all[at + 1].sublabel,
      '25 min left, keeping away Distractions',
    );
    assert.equal(all[at + 2].label, 'Take a Break');
    // Work is left, so ending it asks first, which the dots say.
    assert.equal(all[at + 3].label, 'End Work Session…');
    assert.equal(all[at + 4].type, 'separator');
    assert.equal(all[at + 5].label, 'Downloads: None Running');
    for (const item of all.slice(at + 1, at + 4)) {
      (item.click as () => void)();
    }
    assert.deepEqual(calls, [
      'session view',
      'session break',
      'end session early',
    ]);
  });

  test('on a break, the way back to work', () => {
    calls.length = 0;
    const all = menu({ workSession: session({ onBreak: true }) });
    const at = all.findIndex(({ label }) => label === 'Write the report');
    assert.equal(all[at].sublabel, 'On a break');
    assert.equal(all[at + 1].label, 'End Break');
    (all[at + 1].click as () => void)();
    assert.deepEqual(calls, ['session resume']);
  });

  test('with no work left, it ends without asking', () => {
    calls.length = 0;
    const all = menu({ workSession: session({ left: 0, list: '' }) });
    const end = all.find(({ label }) => label === 'End Work Session');
    assert.ok(end);
    (end.click as () => void)();
    assert.deepEqual(calls, ['end session']);
  });

  test('a goal is the person’s own words, shown as any name is', () => {
    const goal = `Tea & ${'x'.repeat(80)}`;
    const shown = labels({ workSession: session({ goal }) });
    assert.ok(shown.includes(menuName(goal)));
    assert.ok(menuName(goal).startsWith('Tea && '));
  });

  test('nothing while none runs', () => {
    assert.ok(!labels().includes('Work Session'));
    assert.ok(!labels().some((label) => label?.includes('Break')));
  });
});

/** What is read aloud, as the core says it, at the usual speed. */
const reading = (over: Record<string, unknown> = {}) => ({
  title: 'The quarterly report is in',
  paused: false,
  speed: 1,
  speedText: '1×',
  ...over,
});

describe('reading aloud in the menu', () => {
  test('its first words and speed, then Pause, the speeds and Stop', () => {
    calls.length = 0;
    const all = menu({ reading: reading() });
    const at = all.findIndex(({ label }) => label === 'Reading Aloud');
    assert.ok(at > 0);
    assert.equal(all[at].type, 'header');
    assert.equal(all[at - 1].type, 'separator');
    // What is read is said, not run.
    assert.equal(all[at + 1].label, 'The quarterly report is in');
    assert.equal(all[at + 1].sublabel, '1×');
    assert.equal(all[at + 1].enabled, false);
    assert.deepEqual(
      all.slice(at + 2, at + 6).map(({ label }) => label),
      ['Pause Reading', 'Read Faster', 'Read Slower', 'Stop Reading'],
    );
    assert.equal(all[at + 6].type, 'separator');
    for (const item of all.slice(at + 2, at + 6)) {
      (item.click as () => void)();
    }
    assert.deepEqual(calls, [
      'reading pause',
      'reading faster',
      'reading slower',
      'reading stop',
    ]);
  });

  test('paused, it says so and offers Resume', () => {
    const all = menu({
      reading: reading({ paused: true, speed: 1.5, speedText: '1.5×' }),
    });
    const at = all.findIndex(({ label }) => label === 'Reading Aloud');
    assert.equal(all[at + 1].sublabel, 'Paused · 1.5×');
    assert.equal(all[at + 2].label, 'Resume Reading');
  });

  test('at the fastest or slowest, that way is greyed', () => {
    const fastest = menu({ reading: reading({ speed: 2, speedText: '2×' }) });
    const slowest = menu({
      reading: reading({ speed: 0.75, speedText: '0.75×' }),
    });
    const item = (all: typeof fastest, label: string) =>
      all.find((one) => one.label === label);
    assert.equal(item(fastest, 'Read Faster')?.enabled, false);
    assert.notEqual(item(fastest, 'Read Slower')?.enabled, false);
    assert.equal(item(slowest, 'Read Slower')?.enabled, false);
    assert.notEqual(item(slowest, 'Read Faster')?.enabled, false);
  });

  test('its words are shown as any name is', () => {
    const title = `Fish & ${'chips '.repeat(20)}`;
    assert.ok(
      labels({ reading: reading({ title }) }).includes(menuName(title)),
    );
  });

  test('nothing while nothing is read', () => {
    assert.ok(!labels().includes('Reading Aloud'));
    assert.ok(!labels().some((label) => label?.includes('Reading')));
  });
});

describe('trayText', () => {
  const now = 0;
  test('the session’s countdown, then the next timer’s', () => {
    const none = { said: null, session: null, timerEnds: null };
    assert.equal(trayText(none, now), '');
    assert.equal(trayText({ ...none, timerEnds: 5 * MINUTE }, now), '5:00');
    assert.equal(trayText({ ...none, session: session() }, now), '10:00');
    assert.equal(
      trayText({ ...none, session: session(), timerEnds: 5 * MINUTE }, now),
      '10:00  5:00',
    );
  });

  test('a break says so, and counts down to its end', () => {
    const onBreak = session({ onBreak: true, until: 4 * MINUTE + 1000 });
    assert.equal(
      trayText({ said: null, session: onBreak, timerEnds: null }, now),
      'Break 4:01',
    );
  });

  test('a note said there for a while comes first, alone', () => {
    assert.equal(
      trayText({ said: 'Copied', session: session(), timerEnds: MINUTE }, now),
      'Copied',
    );
  });

  test('a session past its end shows nought until the core ends it', () => {
    assert.equal(
      trayText(
        { said: null, session: session(), timerEnds: null },
        11 * MINUTE,
      ),
      '0:00',
    );
  });
});

describe('trayTitle', () => {
  const RED = '\u001b[31m';
  const PLAIN = '\u001b[0m';

  test('nothing, or what is said, clear of the icon', () => {
    assert.equal(trayTitle('', false), '');
    assert.equal(trayTitle('4:59', false), ' 4:59');
  });

  test('the red sign while the microphones are muted, before the time left', () => {
    const sign = `${RED}${MICS_MUTED_SIGN}${PLAIN}`;
    assert.equal(trayTitle('', true), ` ${sign}`);
    assert.equal(trayTitle('4:59', true), ` ${sign} 4:59`);
    // The colour ends with the sign: the time left is drawn as ever.
    assert.ok(trayTitle('4:59', true).endsWith(`${PLAIN} 4:59`));
  });

  test('what the pointer and VoiceOver are told', () => {
    assert.equal(trayToolTip('Offlane', false), 'Offlane');
    assert.equal(trayToolTip('Offlane', true), 'Offlane: Microphones Muted');
    // The countdown is a session's, which VoiceOver can't see.
    assert.equal(
      trayToolTip('Offlane', false, session(), 0),
      'Offlane: Work Session, 10 min left',
    );
    assert.equal(
      trayToolTip('Offlane', true, session({ onBreak: true }), 0),
      'Offlane: Microphones Muted, On a Break, 10 min left',
    );
  });
});

test('pauses clipboard history while it records, and resumes it', () => {
  calls.length = 0;
  const pause = menu({ clipboard: 'on' }).find(
    ({ label }) => label === 'Pause Clipboard History for 5 Minutes',
  );
  pause?.click?.(undefined as never, undefined, undefined as never);
  const resume = menu({ clipboard: 'paused' }).find(
    ({ label }) => label === 'Resume Clipboard History',
  );
  resume?.click?.(undefined as never, undefined, undefined as never);
  assert.deepEqual(calls, ['pause clipboard', 'resume clipboard']);
  assert.ok(!labels().some((label) => label?.includes('Clipboard')));
});

describe('menuName', () => {
  test('a long name loses its middle, and keeps its ending', () => {
    const name = menuName(`${'a'.repeat(60)}.mp4`);
    assert.equal(name.length, 40);
    assert.match(name, /^a+…a+\.mp4$/);
    assert.equal(menuName('short.mp4'), 'short.mp4');
  });

  test('an & is shown as one', () => {
    assert.equal(menuName('A & B.mp4'), 'A && B.mp4');
  });
});

describe('Go to Capture Cards in the menu', () => {
  const state: TrayState = {
    hotkey: null,
    downloads: [],
    timers: [],
    clipboard: 'off',
  };

  test('is there only while capture cards are on screen', () => {
    assert.ok(
      !trayMenu(state, actions).some(
        ({ label }) => label === 'Go to Capture Cards',
      ),
    );
    const all = trayMenu(state, actions, null, true);
    const at = all.findIndex(({ label }) => label === 'Go to Capture Cards');
    assert.ok(at > 0);
    assert.match(all[at - 1].label ?? '', /^Open Launcher/);
    calls.length = 0;
    all[at].click?.({} as never, undefined, {} as never);
    assert.deepEqual(calls, ['go to capture cards']);
  });
});
