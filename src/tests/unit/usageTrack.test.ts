// SPDX-License-Identifier: GPL-3.0-or-later
// What the main window reports for anonymous usage data: which screen a
// route is counted as, which tool, which settings, and above all what is
// refused, so nothing of the person's can ride along.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  PAGE_ORIGIN,
  PAGES,
  TOOL_IDS,
  TRACKED_SETTINGS,
  type TrackedSetting,
} from 'offlane-core/shared/usage/catalogue';
import { pageReport } from '../../main/ipc/usage';
import {
  appSettingChanges,
  askedVia,
  launcherKindChange,
  launcherSettingChanges,
  linkVia,
  pageOf,
  pageViews,
  type Send,
  settingsChanged,
  toolOf,
  toolOpened,
  track,
} from '../../renderer/usage/track';

const tool = TOOL_IDS[0];

/** Something of the person's, in the shapes it could take. */
const HOSTILE = [
  '/Users/someone/Documents/tax return 2026.pdf',
  '~/Desktop/secret.mov',
  'file:///Users/someone/clip.mp4',
  'https://example.com/watch?v=private',
  'someone@example.com',
  'holiday video final FINAL.mp4',
  'Error: ENOENT: no such file or directory, open /Users/someone/a.pdf',
  'socks5://user:password@127.0.0.1:1080',
  'CommandOrControl+Shift+K',
  'x'.repeat(5000),
];

/** A sender that keeps what it was given, and checks each report as main
 *  will: one that main would drop fails the test. */
function sent() {
  const events: { name: string; params: Record<string, unknown> }[] = [];
  const send: Send = (name, params) => {
    assert.ok(pageReport(name, params), `${name} would be dropped by main`);
    events.push({ name, params });
  };
  return { events, send };
}

/** Whether anything in `value` holds any of `text`. */
const holds = (value: unknown, text: string) =>
  JSON.stringify(value).includes(JSON.stringify(text).slice(1, -1));

describe('the screen a route is counted as', () => {
  test('Home, History and each tool have their own', () => {
    assert.deepEqual(pageOf('/'), {
      page_location: `${PAGE_ORIGIN}/`,
      page_title: 'Home',
    });
    assert.deepEqual(pageOf('/history'), {
      page_location: `${PAGE_ORIGIN}/history`,
      page_title: 'History',
    });
    for (const id of TOOL_IDS) {
      const page = pageOf(`/${id}`);
      assert.equal(page?.page_location, `${PAGE_ORIGIN}/tools/${id}`);
      assert.equal(page?.page_title, PAGES.get(`${PAGE_ORIGIN}/tools/${id}`));
    }
  });

  test('a tool’s page showing a session is counted as the tool alone', () => {
    const id = 'b1d0c3a2-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
    for (const route of [
      `/${tool}?session_id=${id}`,
      `/${tool}?session_id=${id}&file=report.pdf`,
      `/${tool}#${id}`,
    ]) {
      const page = pageOf(route);
      assert.equal(page?.page_location, `${PAGE_ORIGIN}/tools/${tool}`);
      assert.ok(!holds(page, id));
      assert.ok(!holds(page, 'report'));
    }
  });

  test('Settings’ groups are the listed ones, or Settings itself', () => {
    const at = (route: string) => pageOf(route)?.page_location;
    assert.equal(at('/settings'), `${PAGE_ORIGIN}/settings`);
    assert.equal(at('/settings/launcher'), `${PAGE_ORIGIN}/settings/launcher`);
    assert.equal(at('/settings/toolkits'), `${PAGE_ORIGIN}/settings/toolkits`);
    assert.equal(at('/settings/storage'), `${PAGE_ORIGIN}/settings/storage`);
    assert.equal(
      at('/settings/background'),
      `${PAGE_ORIGIN}/settings/background`,
    );
    assert.equal(
      at('/settings/connected-apps'),
      `${PAGE_ORIGIN}/settings/connected`,
    );
    assert.equal(at('/settings/privacy'), `${PAGE_ORIGIN}/settings/privacy`);
    // Groups with no screen of their own in the list.
    for (const group of ['preferences', 'engines', 'about', 'changelog']) {
      assert.equal(at(`/settings/${group}`), `${PAGE_ORIGIN}/settings`);
    }
    // Names every object has are not groups.
    for (const group of ['constructor', 'toString', '__proto__']) {
      assert.equal(at(`/settings/${group}`), `${PAGE_ORIGIN}/settings`);
    }
  });

  test('an address is always one from the list, whatever the route', () => {
    const routes = [
      ...HOSTILE,
      ...HOSTILE.map((text) => `/${text}`),
      ...HOSTILE.map((text) => `/${tool}/${text}`),
      ...HOSTILE.map((text) => `/${tool}?session_id=${text}`),
      ...HOSTILE.map((text) => `/settings/${text}`),
      ...HOSTILE.map((text) => `/history/${text}`),
      '',
      '/nothing-here',
      `/${tool}/pages/3`,
      `/tools/${tool}`,
      `//${tool}`,
      `/${tool.toUpperCase()}`,
    ];
    for (const route of routes) {
      const page = pageOf(route);
      if (page === null) continue;
      assert.equal(PAGES.get(page.page_location), page.page_title, route);
      for (const text of HOSTILE) assert.ok(!holds(page, text), route);
    }
    // A route with a part after the tool, or one not there, is no screen.
    assert.equal(pageOf(`/${tool}/pages/3`), null);
    assert.equal(pageOf('/nothing-here'), null);
    assert.equal(pageOf(''), null);
    assert.equal(pageOf(`/history/${HOSTILE[0]}`), null);
  });
});

describe('page views', () => {
  test('a screen is reported once when it shows, not again while it stays', () => {
    const { events, send } = sent();
    const shown = pageViews(send);
    shown('/', true);
    shown('/', true);
    shown(`/${tool}`, true);
    // Its session starting changes the route, not the screen.
    shown(`/${tool}?session_id=abc`, true);
    shown('/settings/launcher', true);
    shown(`/${tool}`, true);
    assert.deepEqual(
      events.map(({ params }) => params.page_location),
      [
        `${PAGE_ORIGIN}/`,
        `${PAGE_ORIGIN}/tools/${tool}`,
        `${PAGE_ORIGIN}/settings/launcher`,
        `${PAGE_ORIGIN}/tools/${tool}`,
      ],
    );
  });

  test('nothing is reported while the window is hidden', () => {
    const { events, send } = sent();
    const shown = pageViews(send);
    shown('/', false);
    shown(`/${tool}`, false);
    assert.equal(events.length, 0);
    // Seen at last: the screen then showing, once.
    shown(`/${tool}`, true);
    shown(`/${tool}`, false);
    shown(`/${tool}`, true);
    assert.deepEqual(
      events.map(({ params }) => params.page_location),
      [`${PAGE_ORIGIN}/tools/${tool}`],
    );
  });

  test('a route that is no screen reports nothing', () => {
    const { events, send } = sent();
    const shown = pageViews(send);
    for (const text of HOSTILE) shown(`/${text}`, true);
    shown('/nothing-here', true);
    assert.equal(events.length, 0);
  });
});

describe('a tool opened', () => {
  test('is reported with its id and where from', () => {
    const { events, send } = sent();
    toolOpened(`/${tool}`, 'home', send);
    toolOpened(`/${tool}?session_id=abc`, 'history', send);
    assert.deepEqual(events, [
      { name: 'tool_opened', params: { tool_id: tool, via: 'home' } },
      { name: 'tool_opened', params: { tool_id: tool, via: 'history' } },
    ]);
  });

  test('Home, History, Settings and unknown routes are not tools', () => {
    const { events, send } = sent();
    for (const route of [
      '/',
      '/history',
      '/settings',
      '/settings/launcher',
      '/nothing-here',
      `/${tool}/more`,
      `${tool}`,
      '',
      ...HOSTILE,
      ...HOSTILE.map((text) => `/${text}`),
    ]) {
      assert.equal(toolOf(route), null, route);
      toolOpened(route, 'search', send);
    }
    assert.equal(events.length, 0);
  });

  test('only Home and the sidebar mark their links', () => {
    assert.equal(linkVia('home'), 'home');
    assert.equal(linkVia('sidebar'), 'sidebar');
    for (const mark of ['launcher', 'link', '', null, undefined, ...HOSTILE]) {
      assert.equal(linkVia(mark), null);
    }
  });

  test('main’s word for how a page was asked for is one of two', () => {
    assert.equal(askedVia('launcher'), 'launcher');
    assert.equal(askedVia('link'), 'link');
    for (const raw of ['home', '', null, undefined, 1, {}, ...HOSTILE]) {
      assert.equal(askedVia(raw), null);
    }
  });
});

describe('a setting changed', () => {
  test('a listed setting is reported with its listed value', () => {
    assert.deepEqual(appSettingChanges({ preferCompatible: true }), [
      { setting: 'prefer_compatible', value: 'true' },
    ]);
    assert.deepEqual(appSettingChanges({ embedMetadata: false }), [
      { setting: 'embed_metadata', value: 'false' },
    ]);
    assert.deepEqual(
      launcherSettingChanges({ showOn: 'key-window', confirmSeconds: 5 }),
      [
        { setting: 'launcher_show_on', value: 'key-window' },
        { setting: 'launcher_confirm_seconds', value: '5' },
      ],
    );
    assert.deepEqual(
      launcherSettingChanges({ clipboardHistory: { enabled: false } }),
      [{ setting: 'launcher_clipboard_history', value: 'false' }],
    );
    assert.deepEqual(launcherKindChange('native'), [
      { setting: 'launcher_kind', value: 'native' },
    ]);
  });

  test('a setting off the list sends nothing', () => {
    const { events, send } = sent();
    const patches: object[] = [
      { downloadDir: '/Users/someone/Movies' },
      { proxy: 'socks5://user:password@127.0.0.1:1080' },
      { rateLimit: '500K' },
      { cookiesBrowser: 'firefox' },
      { toolkitsOnboarded: true },
      // Names every object has are not settings.
      { constructor: true, toString: true },
    ];
    for (const patch of patches) {
      assert.deepEqual(appSettingChanges(patch), []);
      settingsChanged(appSettingChanges(patch), send);
    }
    const launcher: object[] = [
      { justNow: true },
      { scriptsFolder: '/Users/someone/Scripts' },
      { clipboardHistory: { retentionDays: 30 } },
      { clipboardHistory: { excludedApps: ['com.example.bank'] } },
      // The app's own settings mean nothing here, and the other way round.
      { preferCompatible: true },
    ];
    for (const patch of launcher) {
      assert.deepEqual(launcherSettingChanges(patch), []);
      settingsChanged(launcherSettingChanges(patch), send);
    }
    assert.deepEqual(appSettingChanges({ enabled: true }), []);
    assert.equal(events.length, 0);
  });

  test('a value that isn’t a listed choice is only “changed”', () => {
    assert.deepEqual(appSettingChanges({ maxConcurrent: 3 }), [
      { setting: 'max_concurrent', value: 'changed' },
    ]);
    assert.deepEqual(
      launcherSettingChanges({ hotkey: 'CommandOrControl+Shift+K' }),
      [{ setting: 'launcher_hotkey', value: 'changed' }],
    );
    for (const text of [...HOSTILE, 42, null, ['true'], { on: true }]) {
      const changes = [
        ...appSettingChanges({ preferCompatible: text, maxConcurrent: text }),
        ...launcherSettingChanges({
          hotkey: text,
          showOn: text,
          saveResults: text,
          clipboardHistory: { enabled: text },
        }),
        ...launcherKindChange(text),
      ];
      assert.equal(changes.length, 7);
      for (const change of changes) assert.equal(change.value, 'changed');
    }
  });

  test('every value reported is one the catalogue lists for it', () => {
    const { events, send } = sent();
    settingsChanged(
      [
        ...appSettingChanges({
          preferCompatible: true,
          embedMetadata: false,
          maxConcurrent: 2,
          proxy: 'socks5://127.0.0.1:1080',
        }),
        ...launcherSettingChanges({
          enabled: true,
          hotkey: 'Alt+Space',
          openAtLogin: false,
          showInMenuBar: true,
          showOn: 'cursor',
          useFinderSelection: true,
          notifyRuns: false,
          returnOnFile: 'actions',
          saveResults: 'beside',
          confirmSeconds: 2,
          clipboardHistory: { enabled: true, retentionDays: 7 },
        }),
        ...launcherKindChange('classic'),
      ],
      send,
    );
    assert.equal(events.length, 15);
    const seen = new Set<string>();
    for (const { params } of events) {
      const setting = params.setting as TrackedSetting;
      const choices: readonly string[] = TRACKED_SETTINGS[setting];
      seen.add(setting);
      assert.ok(
        params.value === 'changed' || choices.includes(String(params.value)),
      );
    }
    // Each setting on the list has a place it is reported from.
    assert.deepEqual([...seen].sort(), Object.keys(TRACKED_SETTINGS).sort());
  });
});

describe('reporting', () => {
  test('does nothing, and fails nothing, where there is no bridge', () => {
    assert.doesNotThrow(() =>
      track('tool_opened', { tool_id: tool, via: 'home' }),
    );
  });

  test('a name or a value outside the catalogue doesn’t compile', () => {
    const none: Send = () => {};
    // @ts-expect-error The window doesn't report the core's own events.
    none('tool_run', { tool_id: tool });
    // @ts-expect-error No such event.
    none('file_opened', {});
    // @ts-expect-error A tool opened carries no file.
    none('tool_opened', { tool_id: tool, via: 'home', file: 'a.pdf' });
    // @ts-expect-error Where a tool was opened from is one of a list.
    none('tool_opened', { tool_id: tool, via: 'a.pdf' });
    // @ts-expect-error A value an event must have can't be left out.
    none('tool_opened', { tool_id: tool });
    // @ts-expect-error A setting is one on the list.
    none('setting_changed', { setting: 'proxy', value: 'changed' });
    // @ts-expect-error A screen has no search with it.
    none('page_view', { page_location: '', page_title: '', query: 'tax' });
    none('page_view', { page_location: '', page_title: '' });
    assert.ok(true);
  });
});
