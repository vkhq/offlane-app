// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Tweaks: how the pane groups the core's tweaks and what each
// row says, and the page's requests, checked before the core is asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  BUTTON_MAPPER,
  CLIPBOARD_EXPIRY,
  COMBO_KEY,
  DISK_IMAGE_INSTALLER,
  HOLD_TO_QUIT,
  TIDY_LINKS,
  TWEAK_SPECS,
  TYPED_EXPANSIONS,
} from 'offlane-core/shared/tweaks/catalog';
import { MAX_OFF_IN } from 'offlane-core/shared/launcher/expansions';
import { needSettingsUrl } from 'offlane-core/shared/tweaks/permissions';
import type {
  TweakGroup,
  TweakRow,
  TweakSpec,
} from 'offlane-core/shared/tweaks/types';

import {
  type AppRun,
  chooseApp,
  listTweaks,
  NO_BUNDLE_ID,
  NO_CHANGE,
  NO_TWEAKS,
  openNeedSettings,
  PLUTIL,
  registerTweaksIpc,
  setTweak,
} from '../../main/tweaks';
import { channelOf, PAGE_EVENTS } from '../../main/ipc/pages';
import {
  appListNote,
  BAD_COMMAND,
  BAD_SHORTCUT,
  hotkeyWords,
  isAppList,
  joinWords,
  listItems,
  macosWords,
  needsWords,
  optionChange,
  optionNote,
  optionProblem,
  optionValue,
  settingsNeed,
  shownOptions,
  switchChange,
  tweakSections,
  tweakStatus,
  TWEAKS_IPC,
  withItem,
  withoutItem,
} from '../../shared/tweaks';

/** A tweak as the core lists it: off, with all it needs, by default. */
function rowOf(spec: TweakSpec, more: Partial<TweakRow> = {}): TweakRow {
  return {
    ...spec,
    on: false,
    running: false,
    missing: [],
    values: {},
    ...more,
  };
}

/** A core that answers from a table, noting what it was asked. */
function fakeCore(answers: Record<string, unknown>) {
  const asked: { method: string; params: unknown }[] = [];
  const call = async (method: string, params?: unknown) => {
    asked.push({ method, params });
    if (!Object.hasOwn(answers, method)) throw new Error('No method');
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer(params) : answer;
  };
  return { call, asked };
}

describe('how Settings › Tweaks groups the tweaks', () => {
  test('groups come in their fixed order, each in the core’s order', () => {
    const rows = TWEAK_SPECS.map((spec) => rowOf(spec));
    const sections = tweakSections(rows);
    assert.deepEqual(
      sections.map((section) => section.title),
      [
        'Everyday',
        'Clipboard',
        'Keyboard',
        'Mouse',
        'Windows',
        'Displays',
        'Finder',
      ],
    );
    // Every tweak is shown once.
    assert.equal(
      sections.reduce((count, section) => count + section.rows.length, 0),
      rows.length,
    );
    const keyboard = sections.find((section) => section.group === 'keyboard');
    assert.deepEqual(
      keyboard?.rows.map((row) => row.id),
      rows.filter((row) => row.group === 'keyboard').map((row) => row.id),
    );
  });

  test('an empty list has no groups', () => {
    assert.deepEqual(tweakSections([]), []);
  });

  test('a tweak of a group this app doesn’t know is still shown', () => {
    const odd = rowOf({
      ...TIDY_LINKS,
      id: 'from-a-newer-core',
      group: 'gadgets' as TweakGroup,
    });
    const sections = tweakSections([odd]);
    assert.deepEqual(
      sections.map((section) => section.group),
      ['everyday'],
    );
    assert.equal(sections[0].rows[0].id, 'from-a-newer-core');
  });
});

describe('what a tweak’s row says', () => {
  test('what it needs, and whether macOS allows each', () => {
    assert.equal(needsWords(rowOf(TIDY_LINKS)), null);
    assert.equal(
      needsWords(rowOf(HOLD_TO_QUIT, { missing: ['input-monitoring'] })),
      'Needs Input Monitoring (not allowed) and Accessibility (allowed).',
    );
    assert.equal(
      needsWords(rowOf(HOLD_TO_QUIT)),
      'Needs Input Monitoring (allowed) and Accessibility (allowed).',
    );
  });

  test('the oldest macOS it runs on, where it has one', () => {
    assert.equal(macosWords(rowOf(TIDY_LINKS)), null);
    assert.equal(
      macosWords(rowOf({ ...TIDY_LINKS, minMacOS: '14.4' })),
      'Needs macOS 14.4 or later.',
    );
  });

  test('off, or on and running, the switch says it all', () => {
    assert.equal(tweakStatus(rowOf(HOLD_TO_QUIT)), null);
    assert.equal(
      tweakStatus(rowOf(HOLD_TO_QUIT, { on: true, running: true })),
      null,
    );
    // Off and missing a permission: nothing is asked of macOS yet.
    const off = rowOf(HOLD_TO_QUIT, { missing: ['accessibility'] });
    assert.equal(tweakStatus(off), null);
    assert.equal(settingsNeed(off), null);
  });

  test('on but missing a permission, it says what it waits for', () => {
    const waiting = rowOf(HOLD_TO_QUIT, {
      on: true,
      missing: ['input-monitoring', 'accessibility'],
    });
    assert.deepEqual(tweakStatus(waiting), {
      text: 'Turned on, and waiting for Input Monitoring and Accessibility to be allowed in System Settings.',
      wrong: true,
    });
    // Open System Settings goes to the first it is missing.
    assert.equal(settingsNeed(waiting), 'input-monitoring');
  });

  test('a tweak that stopped working, or can’t run here, says why', () => {
    const stopped = rowOf(HOLD_TO_QUIT, {
      error: 'It stopped working, so it was turned off.',
    });
    assert.deepEqual(tweakStatus(stopped), {
      text: 'It stopped working, so it was turned off.',
      wrong: true,
    });
    const old = rowOf(
      { ...TIDY_LINKS, minMacOS: '15.0' },
      { error: 'Needs macOS 15.0 or later.' },
    );
    assert.equal(tweakStatus(old)?.text, 'Needs macOS 15.0 or later.');
  });

  test('names are joined as a sentence says them', () => {
    assert.equal(joinWords([]), '');
    assert.equal(joinWords(['A']), 'A');
    assert.equal(joinWords(['A', 'B']), 'A and B');
    assert.equal(joinWords(['A', 'B', 'C']), 'A, B and C');
  });
});

describe('a tweak’s settings in the pane', () => {
  test('only settings it has a control for are shown', () => {
    const row = rowOf({
      ...TIDY_LINKS,
      options: [
        { id: 'a', label: 'A', kind: 'dropdown', value: 'x', options: [] },
        { id: 'b', label: 'B', kind: 'checkbox', value: false },
        { id: 'c', label: 'C', kind: 'tags', value: '' },
        { id: 'd', label: 'D', kind: 'text', value: '' },
        { id: 'e', label: 'E', kind: 'text', value: '', secret: true },
        { id: 'f', label: 'F', kind: 'hotkey', value: '' },
        { id: 'g', label: 'G', kind: 'icon', value: '', from: 'a' },
      ],
    });
    assert.deepEqual(
      shownOptions(row).map((field) => field.id),
      ['a', 'b', 'c', 'd', 'f'],
    );
    assert.deepEqual(shownOptions(rowOf(TIDY_LINKS)), []);
  });

  test('a setting shows the core’s value, or what it starts as', () => {
    const [after, onLock] = shownOptions(rowOf(CLIPBOARD_EXPIRY));
    const kept = rowOf(CLIPBOARD_EXPIRY, {
      values: { after: '15', onLock: true },
    });
    assert.equal(optionValue(kept, after), '15');
    assert.equal(optionValue(kept, onLock), true);
    const fresh = rowOf(CLIPBOARD_EXPIRY);
    assert.equal(optionValue(fresh, after), '5');
    assert.equal(optionValue(fresh, onLock), false);
    // A value of the wrong kind isn't shown as if it were one.
    const odd = rowOf(CLIPBOARD_EXPIRY, {
      values: { after: true, onLock: 'x' },
    });
    assert.equal(optionValue(odd, after), '5');
    assert.equal(optionValue(odd, onLock), false);
  });

  test('changing a setting leaves the tweak on or off as it is', () => {
    const on = rowOf(COMBO_KEY, { on: true, running: true });
    assert.deepEqual(optionChange(on, 'shift', true), {
      id: 'combo-key',
      on: true,
      options: { shift: true },
    });
    assert.deepEqual(optionChange(rowOf(COMBO_KEY), 'alone', 'escape'), {
      id: 'combo-key',
      on: false,
      options: { alone: 'escape' },
    });
    assert.deepEqual(switchChange(rowOf(COMBO_KEY), true), {
      id: 'combo-key',
      on: true,
    });
  });
});

describe('Typed Expansions’ settings in the pane', () => {
  const row = rowOf(TYPED_EXPANSIONS, { on: true });
  const field = (id: string) => shownOptions(row).find((one) => one.id === id)!;

  test('all its settings are shown, and Off In is a list of apps', () => {
    assert.deepEqual(
      shownOptions(row).map((one) => one.id),
      ['when', 'letters', 'offIn', 'inTerminals'],
    );
    assert.equal(isAppList(row, field('offIn')), true);
    assert.equal(isAppList(row, field('when')), false);
    // A list of another tweak's, even of the same name, is typed as text.
    const other = rowOf({
      ...TIDY_LINKS,
      options: [{ id: 'offIn', label: 'Off In', kind: 'tags', value: '' }],
    });
    assert.equal(isAppList(other, shownOptions(other)[0]), false);
  });

  test('it starts expanding after a delimiter, following capitals, nowhere off', () => {
    assert.equal(optionValue(row, field('when')), 'delimiter');
    assert.equal(optionValue(row, field('letters')), 'adapt');
    assert.equal(optionValue(row, field('offIn')), '');
    assert.equal(optionValue(row, field('inTerminals')), false);
  });

  test('apps are added once, at the end, and taken off by bundle id', () => {
    assert.deepEqual(listItems(' a.b , c.d,,a.b '), ['a.b', 'c.d']);
    assert.deepEqual(listItems(''), []);
    assert.equal(withItem('', 'com.apple.Notes'), 'com.apple.Notes');
    assert.equal(
      withItem('com.apple.Notes', 'com.apple.mail'),
      'com.apple.Notes,com.apple.mail',
    );
    assert.equal(
      withItem('com.apple.Notes', 'com.apple.Notes'),
      'com.apple.Notes',
    );
    assert.equal(
      withoutItem('com.apple.Notes,com.apple.mail', 'com.apple.Notes'),
      'com.apple.mail',
    );
    assert.equal(
      withoutItem('com.apple.Notes', 'com.apple.Safari'),
      'com.apple.Notes',
    );
  });

  test('the list says where keywords are kept as typed', () => {
    assert.match(appListNote(''), /expanded in every app/);
    assert.equal(
      appListNote('com.apple.Notes,com.apple.mail'),
      `Keywords are kept as typed in com.apple.Notes and com.apple.mail. Up to ${MAX_OFF_IN} apps.`,
    );
  });

  test('settings the core would refuse are said so before it is asked', () => {
    assert.equal(optionProblem(row, 'offIn', 'com.apple.Notes'), null);
    assert.equal(optionProblem(row, 'when', 'now'), null);
    assert.match(
      optionProblem(row, 'offIn', 'com.apple.Notes,not an app')!,
      /bundle id/,
    );
    const many = Array.from({ length: MAX_OFF_IN + 1 }, (_, i) => `a.b${i}`);
    assert.match(optionProblem(row, 'offIn', many.join(','))!, /at most/);
    assert.equal(optionProblem(row, 'offIn', many.slice(1).join(',')), null);
    // The settings kept already are checked with the one changed.
    const kept = rowOf(TYPED_EXPANSIONS, { values: { offIn: 'bad id' } });
    assert.notEqual(optionProblem(kept, 'when', 'now'), null);
    // Another tweak's settings are left to the core.
    assert.equal(optionProblem(rowOf(COMBO_KEY), 'alone', 'x y'), null);
  });
});

describe('Button Mapper’s settings in the pane', () => {
  const ids = (row: TweakRow) => shownOptions(row).map((one) => one.id);
  const field = (row: TweakRow, id: string) =>
    shownOptions(row).find((one) => one.id === id)!;

  test('each button’s choice is shown, and nothing more while it does a fixed task', () => {
    assert.deepEqual(ids(rowOf(BUTTON_MAPPER)), [
      'middle',
      'back',
      'forward',
      'button6',
      'button7',
    ]);
    const fresh = rowOf(BUTTON_MAPPER);
    assert.equal(optionValue(fresh, field(fresh, 'middle')), 'none');
    assert.equal(optionValue(fresh, field(fresh, 'back')), 'back');
    assert.equal(optionValue(fresh, field(fresh, 'forward')), 'forward');
  });

  test('a button’s shortcut shows only while it presses one, and its command only while it runs one', () => {
    const row = rowOf(BUTTON_MAPPER, {
      values: {
        middle: 'shortcut',
        middleCommand: 'kept',
        back: 'command',
        button6: 'mission-control',
      },
    });
    assert.deepEqual(ids(row), [
      'middle',
      'middleShortcut',
      'back',
      'backCommand',
      'forward',
      'button6',
      'button7',
    ]);
    assert.equal(field(row, 'middleShortcut').kind, 'hotkey');
    assert.equal(field(row, 'backCommand').kind, 'text');
    // Another tweak's setting of the same name is shown as it is.
    const other = rowOf({
      ...TIDY_LINKS,
      options: [
        { id: 'middleShortcut', label: 'S', kind: 'hotkey', value: '' },
      ],
    });
    assert.deepEqual(ids(other), ['middleShortcut']);
  });

  test('a shortcut the core couldn’t press is refused before it is asked', () => {
    const row = rowOf(BUTTON_MAPPER, { values: { middle: 'shortcut' } });
    assert.equal(optionProblem(row, 'middleShortcut', 'Command+Shift+K'), null);
    assert.equal(optionProblem(row, 'middleShortcut', ''), null);
    assert.equal(optionProblem(row, 'middleShortcut', 'K'), BAD_SHORTCUT);
    assert.equal(optionProblem(row, 'middleShortcut', 'Hyper+K'), BAD_SHORTCUT);
    assert.equal(optionProblem(row, 'middleShortcut', true), BAD_SHORTCUT);
    // Choosing what a button does is left to the core's own check.
    assert.equal(optionProblem(row, 'middle', 'mission-control'), null);
  });

  test('a command is a deep link or an item’s id, and nothing else', () => {
    const row = rowOf(BUTTON_MAPPER, { values: { back: 'command' } });
    assert.equal(optionProblem(row, 'backCommand', 'clipboard-history'), null);
    assert.equal(optionProblem(row, 'backCommand', ''), null);
    assert.equal(optionProblem(row, 'backCommand', '/bin/rm -rf'), BAD_COMMAND);
    assert.equal(optionProblem(row, 'backCommand', 'two words'), BAD_COMMAND);
    assert.equal(
      optionProblem(row, 'backCommand', 'x'.repeat(2000)),
      BAD_COMMAND,
    );
  });

  test('a button waiting for its shortcut or command says it is left to the app', () => {
    const waiting = rowOf(BUTTON_MAPPER, {
      values: { middle: 'shortcut', back: 'command' },
    });
    assert.match(
      optionNote(waiting, field(waiting, 'middleShortcut'))!,
      /Until then, the Middle Button is left to the app/,
    );
    assert.match(
      optionNote(waiting, field(waiting, 'backCommand'))!,
      /Until then, the Back Button is left to the app/,
    );
    const set = rowOf(BUTTON_MAPPER, {
      values: {
        middle: 'shortcut',
        middleShortcut: 'Control+Up',
        back: 'command',
        backCommand: 'clipboard-history',
      },
    });
    assert.doesNotMatch(
      optionNote(set, field(set, 'middleShortcut'))!,
      /Until then/,
    );
    assert.doesNotMatch(
      optionNote(set, field(set, 'backCommand'))!,
      /Until then/,
    );
    // A choice of what a button does says only what the core says of it.
    assert.equal(optionNote(set, field(set, 'middle')), undefined);
  });

  test('a shortcut is written as macOS writes it, or not at all', () => {
    assert.equal(hotkeyWords('Control+Up'), '⌃↑');
    assert.equal(hotkeyWords('Command+Shift+K'), '⇧⌘K');
    assert.equal(hotkeyWords(''), null);
  });

  test('a list of apps still says which are in it', () => {
    const row = rowOf(TYPED_EXPANSIONS, {
      values: { offIn: 'com.apple.Notes' },
    });
    const offIn = shownOptions(row).find((one) => one.id === 'offIn')!;
    assert.equal(optionNote(row, offIn), appListNote('com.apple.Notes'));
  });
});

describe('Settings › Tweaks’ requests', () => {
  test('the list is the core’s, without rows the pane can’t draw', async () => {
    const good = rowOf(DISK_IMAGE_INSTALLER);
    const { call, asked } = fakeCore({
      'tweaks.list': {
        tweaks: [good, null, { id: 7 }, { ...good, options: 'x' }],
      },
    });
    assert.deepEqual(await listTweaks(call), [good]);
    assert.deepEqual(asked, [{ method: 'tweaks.list', params: undefined }]);
  });

  test('no list from the core is said so', async () => {
    for (const answer of [null, undefined, [], {}, { tweaks: 'x' }]) {
      const { call } = fakeCore({ 'tweaks.list': answer });
      await assert.rejects(listTweaks(call), { message: NO_TWEAKS });
    }
  });

  test('a change is passed on as checked, answering the tweak', async () => {
    const { call, asked } = fakeCore({
      'tweaks.set': (params: { on: boolean }) =>
        rowOf(HOLD_TO_QUIT, { on: params.on, missing: ['accessibility'] }),
    });
    const row = await setTweak(call, { id: 'hold-to-quit', on: true });
    assert.equal(row.on, true);
    assert.deepEqual(row.missing, ['accessibility']);
    await setTweak(call, {
      id: 'hold-to-quit',
      on: false,
      options: { apps: 'Terminal' },
    });
    assert.deepEqual(asked, [
      { method: 'tweaks.set', params: { id: 'hold-to-quit', on: true } },
      {
        method: 'tweaks.set',
        params: {
          id: 'hold-to-quit',
          on: false,
          options: { apps: 'Terminal' },
        },
      },
    ]);
  });

  test('a change the page shouldn’t send is refused before the core is asked', async () => {
    const { call, asked } = fakeCore({ 'tweaks.set': rowOf(HOLD_TO_QUIT) });
    for (const bad of [
      null,
      undefined,
      'hold-to-quit',
      [],
      {},
      { id: 'hold-to-quit' },
      { id: 'hold-to-quit', on: 'yes' },
      { id: 'Hold To Quit', on: true },
      { id: '../tweaks', on: true },
      { id: 'x'.repeat(65), on: true },
      { id: 'hold-to-quit', on: true, path: '/Users/someone' },
      { id: 'hold-to-quit', on: true, options: [] },
      { id: 'hold-to-quit', on: true, options: { apps: 7 } },
      { id: 'hold-to-quit', on: true, options: { apps: 'x'.repeat(4001) } },
    ]) {
      await assert.rejects(setTweak(call, bad));
    }
    assert.deepEqual(asked, []);
  });

  test('the core’s refusal reaches the page in its words', async () => {
    const { call } = fakeCore({
      'tweaks.set': new Error('Needs macOS 15.0 or later.'),
    });
    await assert.rejects(setTweak(call, { id: 'tidy-links', on: true }), {
      message: 'Needs macOS 15.0 or later.',
    });
  });

  test('an answer to a change that isn’t a tweak is said so', async () => {
    const { call } = fakeCore({ 'tweaks.set': null });
    await assert.rejects(setTweak(call, { id: 'tidy-links', on: true }), {
      message: NO_CHANGE,
    });
  });

  test('System Settings opens only where a permission is allowed', async () => {
    const opened: string[] = [];
    const open = async (url: string) => void opened.push(url);
    await openNeedSettings(open, 'input-monitoring');
    assert.deepEqual(opened, [needSettingsUrl('input-monitoring')]);
    for (const bad of [
      null,
      7,
      'everything',
      'https://example.com/',
      'x-apple.systempreferences:com.apple.preference.security',
      ['accessibility'],
    ]) {
      await assert.rejects(openNeedSettings(open, bad), {
        message: 'Invalid request',
      });
    }
    assert.equal(opened.length, 1);
  });

  /** A dialog that gives `path`, and a plutil that answers `read`. */
  function appDeps(path: string | null, read: AppRun | Error) {
    const ran: { file: string; args: string[] }[] = [];
    return {
      ran,
      chooseApp: async () => path,
      run: async (file: string, args: string[]) => {
        ran.push({ file, args });
        if (read instanceof Error) throw read;
        return read;
      },
    };
  }
  const page = {} as never;

  test('a chosen app gives its bundle id and name, never its path', async () => {
    const deps = appDeps('/Applications/Notes.app', {
      code: 0,
      stdout: 'com.apple.Notes\n',
    });
    assert.deepEqual(await chooseApp(deps, page), {
      bundleId: 'com.apple.Notes',
      name: 'Notes',
    });
    assert.deepEqual(deps.ran, [
      {
        file: PLUTIL,
        args: [
          '-extract',
          'CFBundleIdentifier',
          'raw',
          '-o',
          '-',
          '/Applications/Notes.app/Contents/Info.plist',
        ],
      },
    ]);
    // A bundle chosen with a slash at its end is the same app.
    const slash = appDeps('/Applications/Mail.app/', {
      code: 0,
      stdout: 'com.apple.mail',
    });
    assert.deepEqual(await chooseApp(slash, page), {
      bundleId: 'com.apple.mail',
      name: 'Mail',
    });
  });

  test('no app chosen is nothing, and nothing is read', async () => {
    const deps = appDeps(null, { code: 0, stdout: 'com.apple.Notes' });
    assert.equal(await chooseApp(deps, page), null);
    assert.deepEqual(deps.ran, []);
  });

  test('anything but an app with a bundle id is refused', async () => {
    const notApp = appDeps('/Users/me/notes.txt', { code: 0, stdout: 'a.b' });
    await assert.rejects(chooseApp(notApp, page), { message: NO_BUNDLE_ID });
    assert.deepEqual(notApp.ran, []);
    for (const read of [
      { code: 1, stdout: '' },
      { code: null, stdout: 'com.apple.Notes' },
      { code: 0, stdout: '' },
      { code: 0, stdout: 'not a bundle id' },
      { code: 0, stdout: '-starts.wrong' },
    ]) {
      const deps = appDeps('/Applications/Odd.app', read);
      await assert.rejects(chooseApp(deps, page), { message: NO_BUNDLE_ID });
    }
    const broken = appDeps('/Applications/Odd.app', new Error('spawn'));
    await assert.rejects(chooseApp(broken, page), { message: 'spawn' });
  });

  /** The handlers as registered, with pages to ask from. */
  function setUp(call: (method: string, params?: unknown) => Promise<unknown>) {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    const opened: string[] = [];
    registerTweaksIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      call,
      openExternal: async (url) => void opened.push(url),
      chooseApp: async () => '/Applications/Notes.app',
      run: async () => ({ code: 0, stdout: 'com.apple.Notes' }),
    });
    const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
    return {
      opened,
      main: from('app://bundle/main_window/'),
      elsewhere: from('https://example.com/'),
      list: handlers.get(TWEAKS_IPC.list)!,
      set: handlers.get(TWEAKS_IPC.set)!,
      openSettings: handlers.get(TWEAKS_IPC.openSettings)!,
      chooseAppFor: handlers.get(TWEAKS_IPC.chooseApp)!,
    };
  }

  test('only the main window’s page is answered', async () => {
    const row = rowOf(TIDY_LINKS);
    const { call, asked } = fakeCore({
      'tweaks.list': { tweaks: [row] },
      'tweaks.set': { ...row, on: true },
    });
    const { opened, main, elsewhere, list, set, openSettings, chooseAppFor } =
      setUp(call);
    const forbidden = { ok: false, error: { message: 'Forbidden' } };
    assert.deepEqual(await list(elsewhere), forbidden);
    assert.deepEqual(
      await set(elsewhere, { id: 'tidy-links', on: true }),
      forbidden,
    );
    assert.deepEqual(await openSettings(elsewhere, 'camera'), forbidden);
    assert.deepEqual(await chooseAppFor(elsewhere), forbidden);
    assert.deepEqual(asked, []);
    assert.deepEqual(opened, []);

    assert.deepEqual(await list(main), { ok: true, value: [row] });
    assert.deepEqual(await set(main, { id: 'tidy-links', on: true }), {
      ok: true,
      value: { ...row, on: true },
    });
    assert.deepEqual(await openSettings(main, 'camera'), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(opened, [needSettingsUrl('camera')]);
    assert.deepEqual(await chooseAppFor(main), {
      ok: true,
      value: { bundleId: 'com.apple.Notes', name: 'Notes' },
    });
    const refused = (await set(main, { id: 'tidy-links' })) as {
      ok: boolean;
    };
    assert.equal(refused.ok, false);
    assert.equal(asked.length, 2);
  });

  test('the channels are the main window’s, and the core’s ping reaches it', () => {
    assert.deepEqual(channelOf(TWEAKS_IPC.list), {
      page: 'main',
      method: 'tweaks.list',
    });
    assert.deepEqual(channelOf(TWEAKS_IPC.set), {
      page: 'main',
      method: 'tweaks.set',
    });
    assert.deepEqual(channelOf(TWEAKS_IPC.openSettings), {
      page: 'main',
      method: null,
    });
    assert.deepEqual(channelOf(TWEAKS_IPC.chooseApp), {
      page: 'main',
      method: null,
    });
    assert.equal(TWEAKS_IPC.changed, 'tweaks');
    assert.equal(PAGE_EVENTS[TWEAKS_IPC.changed], 'main');
  });
});
