// SPDX-License-Identifier: GPL-3.0-or-later
// Projects as the app draws them: the open project in the menu bar, with
// Close Project, and only once what the core said of it is checked; and the
// project forms' lists of ticks, drawn across the panel, while every other
// form is drawn as it was.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FormField } from 'offlane-core/shared/launcher/views';
import { projectFormFields } from 'offlane-core/shared/projects/launcher';
import { saveFields } from 'offlane-core/shared/projects/save';
import type { Project } from 'offlane-core/shared/projects/types';
import { menuOf } from '../../main/launcher/screen/connected';
import {
  type TrayActions,
  trayMenu,
} from '../../main/launcher/screen/trayMenu';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import { registerProjectsIpc } from '../../main/projects';
import { listedTicksFrom } from '../../shared/launcher/formRules';
import {
  allowedBrowsers,
  projectMenuLineOf,
  PROJECTS_IPC,
  stopReadingParams,
} from '../../shared/projects';

const ID = '0123456789abcdef0123456789abcdef';
const line = { id: ID, name: 'Book Launch', colour: 'teal' };

describe('the open project, as the core says it', () => {
  test('kept when it is one', () => {
    assert.deepEqual(projectMenuLineOf(line), line);
    assert.deepEqual(
      projectMenuLineOf({ ...line, name: 'Book\u001b[31m\nLaunch' }),
      { ...line, name: 'Book [31m Launch' },
    );
    assert.equal(
      projectMenuLineOf({ ...line, name: 'x'.repeat(1000) })?.name.length,
      200,
    );
  });

  test('left out when it isn’t', () => {
    for (const raw of [
      null,
      'Book Launch',
      [],
      { ...line, id: 'book' },
      { ...line, id: ID.toUpperCase() },
      { ...line, name: 5 },
      { ...line, name: ' \n ' },
      { ...line, colour: 'mauve' },
    ]) {
      assert.equal(projectMenuLineOf(raw), null, JSON.stringify(raw));
    }
  });

  test('over the core’s socket, a menu with one that isn’t is still drawn', () => {
    const menu = { hotkey: null, downloads: [], timers: [], clipboard: 'off' };
    assert.deepEqual(menuOf({ ...menu, project: line })?.project, line);
    const bad = menuOf({ ...menu, project: { id: '../x', name: 'x' } });
    assert.ok(bad);
    assert.equal(bad.project, undefined);
  });
});

describe('the open project in the menu bar', () => {
  const closed: string[] = [];
  const actions = new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'closeProject'
          ? (id: string) => void closed.push(id)
          : () => {},
    },
  ) as TrayActions;
  const menu = (project?: typeof line) =>
    trayMenu(
      {
        hotkey: null,
        downloads: [],
        timers: [],
        clipboard: 'off',
        ...(project && { project: project as never }),
      },
      actions,
    );

  test('its name, and Close Project, which closes that one', () => {
    const items = menu(line);
    const at = items.findIndex((item) => item.label === 'Project');
    assert.equal(items[at].type, 'header');
    assert.equal(items[at + 1].label, 'Book Launch');
    assert.equal(items[at + 1].enabled, false);
    assert.equal(items[at + 2].label, 'Close Project');
    items[at + 2].click?.(null as never, undefined, null as never);
    assert.deepEqual(closed, [ID]);
  });

  test('a name that would be a menu’s shortcut key is read as it is', () => {
    const items = menu({ ...line, name: 'Q&A' });
    assert.ok(items.some((item) => item.label === 'Q&&A'));
  });

  test('none while no project is open', () => {
    assert.ok(!menu().some((item) => item.label === 'Close Project'));
  });
});

describe('a project form’s list of ticks', () => {
  const project: Project = {
    v: 1,
    id: ID,
    name: 'Book Launch',
    colour: 'teal',
    apps: [{ bundleId: 'com.example.notes', name: 'Notes', path: '/A' }],
    files: [{ path: '/Users/x/draft.md', folder: false, dev: '1', ino: '2' }],
    links: [],
    windows: [],
    recipes: [],
  };

  test('starts after the project’s own fields', () => {
    const fields = projectFormFields(project, ['Writing']);
    const at = listedTicksFrom(fields);
    assert.deepEqual(
      fields.slice(0, at).map(({ id }) => id),
      ['name', 'colour', 'links', 'workList'],
    );
    assert.ok(fields.slice(at).every(({ kind }) => kind === 'checkbox'));
  });

  test('a new project, with nothing ticked yet, has none', () => {
    assert.equal(listedTicksFrom(projectFormFields(null, [])), -1);
  });

  test('Save as Project: its apps, documents, tabs, windows and browsers', () => {
    const fields = saveFields(
      {
        apps: [{ bundleId: 'com.example.notes', name: 'Notes', path: '/A' }],
        documents: [{ bundleId: 'com.example.notes', path: '/d/one.md' }],
        tabs: [
          {
            bundleId: 'com.example.browser',
            url: 'https://example.com/',
            title: 'A page with a long title',
          },
        ],
        windows: [
          {
            bundleId: 'com.example.notes',
            title: 'one.md',
            frame: { x: 0, y: 0, width: 10, height: 10 },
          } as never,
        ],
        unread: [
          {
            bundleId: 'com.example.other',
            name: 'Other Browser',
            why: 'not-allowed',
          },
        ],
        windowsRead: true,
      },
      'Book Launch',
    );
    assert.equal(listedTicksFrom(fields), 1);
  });

  test('every other form is drawn as it was', () => {
    const text: FormField = {
      id: 'name',
      kind: 'text',
      label: 'Name',
      value: '',
    };
    const tick = (id: string): FormField => ({
      id,
      kind: 'checkbox',
      label: id,
      value: true,
    });
    for (const fields of [
      [],
      [text],
      [tick('app:one')],
      [text, tick('shift'), tick('alone')],
      [text, tick('terminals')],
      [text, tick('app:one'), tick('shift')],
      [text, tick('app:')],
    ]) {
      assert.equal(listedTicksFrom(fields), -1, JSON.stringify(fields));
    }
  });
});

describe('the browsers Save as Project may read', () => {
  test('listed by name; any Offlane can’t read is left out', () => {
    assert.deepEqual(
      allowedBrowsers({
        browsers: ['com.apple.Safari', 'com.example.unknown', 5],
      }),
      [{ bundleId: 'com.apple.Safari', name: 'Safari' }],
    );
    assert.deepEqual(allowedBrowsers({ browsers: [] }), []);
    for (const answer of [null, {}, { browsers: 'com.apple.Safari' }]) {
      assert.deepEqual(allowedBrowsers(answer), []);
    }
  });

  test('a page can only stop one, never allow one', () => {
    assert.deepEqual(stopReadingParams('com.apple.Safari'), {
      bundleId: 'com.apple.Safari',
      allowed: false,
    });
    for (const raw of [
      'com.example.unknown',
      '',
      5,
      null,
      { bundleId: 'com.apple.Safari', allowed: true },
    ]) {
      assert.throws(() => stopReadingParams(raw), /Invalid request/);
    }
  });

  test('the page’s messages reach the core checked, from the main window only', async () => {
    const appOrigin = 'app://bundle/main_window';
    type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const registry = {
      has: (name: string) => name.startsWith('projects.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return method === 'projects.allowBrowser'
          ? { error: { code: -32000, message: 'Not now' } }
          : { result: { browsers: ['com.apple.Safari'] } };
      },
    };
    const ipcMain = {
      handle: (channel: string, fn: Listener) => void handlers.set(channel, fn),
    } as never;
    registerProjectsIpc(
      ipcAdapter({ ipcMain, registry: registry as never, appOrigin }),
    );
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(PROJECTS_IPC).sort(),
    );
    for (const channel of Object.values(PROJECTS_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
    }
    const invoke = (channel: string, url: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url }, sender: { id: 7 } },
        ...args,
      );
    const page = `${appOrigin}/settings`;
    await invoke(PROJECTS_IPC.browsers, page);
    const refused = (await invoke(
      PROJECTS_IPC.stopReading,
      page,
      'com.apple.Safari',
    )) as { ok: boolean; error: { message: string } };
    // What the core refuses reaches the page in its own words.
    assert.equal(refused.ok, false);
    assert.equal(refused.error.message, 'Not now');
    await invoke(PROJECTS_IPC.stopReading, page, 'com.example.unknown');
    await invoke(
      PROJECTS_IPC.stopReading,
      'https://example.com/',
      'com.apple.Safari',
    );
    assert.deepEqual(asked, [
      { method: 'projects.browsers', params: undefined },
      {
        method: 'projects.allowBrowser',
        params: { bundleId: 'com.apple.Safari', allowed: false },
      },
    ]);
  });
});
