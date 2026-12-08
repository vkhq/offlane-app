import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MICS_MUTED_SIGN,
  menuName,
  trayMenu,
  type TrayState,
  trayTitle,
  trayToolTip,
} from '../../main/launcher/screen/trayMenu';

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
    ]);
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
    assert.deepEqual(calls, ['launcher', 'downloads', 'settings']);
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
