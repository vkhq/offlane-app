// SPDX-License-Identifier: GPL-3.0-or-later
// Sharing anonymous usage data, between the main window's page and the
// core: what a page may report and what is refused, who may ask, and what
// main itself tells the core.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { CallOutcome } from 'offlane-core/shared/core/errors';
import {
  PAGE_ORIGIN,
  PAGES,
  TOOL_IDS,
} from 'offlane-core/shared/usage/catalogue';
import type { MethodTable } from '../../../main/ipc/adapter';
import { channelOf, PAGE_EVENTS } from '../../../main/ipc/pages';
import {
  MAX_NAME,
  MAX_PARAMS,
  MAX_RECENT,
  MAX_VALUE,
  pageReport,
  recentOf,
  registerUsageIpc,
  startOf,
  stateOf,
  usageTeller,
} from '../../../main/ipc/usage';
import { USAGE_IPC } from '../../../shared/usage';

const origin = 'app://bundle/main_window';
const tool = TOOL_IDS[0];
const state = {
  available: true,
  on: true,
  asked: true,
  queued: 2,
  lastSent: 1_700_000_000_000,
};

/** What a page might try to slip into a report: something of the
 *  person's, in every shape it could take. */
const HOSTILE: unknown[] = [
  '/Users/someone/Documents/tax return 2026.pdf',
  '~/Desktop/secret.mov',
  'file:///Users/someone/clip.mp4',
  'https://example.com/watch?v=private',
  'someone@example.com',
  'holiday video final FINAL.mp4',
  'Error: ENOENT: no such file or directory, open /Users/someone/a.pdf',
  'x'.repeat(MAX_VALUE),
  'x'.repeat(5000),
  '',
  42,
  null,
  ['compress-video'],
  { id: tool },
];

type Asked = { method: string; params: unknown; page: string };

/** The core's methods, answering from a table and noting what was asked. */
function fakeCore(answers: Record<string, unknown> = {}) {
  const asked: Asked[] = [];
  const registry: MethodTable = {
    has: () => true,
    call: async (method, ctx, params): Promise<CallOutcome> => {
      asked.push({ method, params, page: ctx.owner });
      if (!Object.hasOwn(answers, method)) {
        return { error: { code: -32000, message: 'Away' } } as CallOutcome;
      }
      return { result: answers[method] };
    },
  };
  return { asked, registry };
}

type Handler = (event: unknown, ...args: unknown[]) => unknown;
type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

/** The handlers as main registers them, and a page to call them from. */
function setup(answers?: Record<string, unknown>) {
  const core = fakeCore(
    answers ?? {
      'usage.state': state,
      'usage.set': state,
      'usage.asked': state,
      'usage.track': { ok: true },
      'usage.recent': [],
    },
  );
  const handlers = new Map<string, Handler>();
  registerUsageIpc({
    ipcMain: {
      handle: (channel: string, handler: Handler) =>
        void handlers.set(channel, handler),
    } as never,
    appOrigin: origin,
    registry: core.registry,
  });
  const invoke = (channel: string, args: unknown[] = [], url = `${origin}/`) =>
    handlers.get(channel)!(
      { senderFrame: { url }, sender: { id: 7 } },
      ...args,
    ) as Promise<Answer>;
  return { ...core, handlers, invoke };
}

describe('what the page may send for usage', () => {
  test('each of its channels is the main window’s, and names its method', () => {
    assert.deepEqual(channelOf(USAGE_IPC.state), {
      page: 'main',
      method: 'usage.state',
    });
    assert.deepEqual(channelOf(USAGE_IPC.set), {
      page: 'main',
      method: 'usage.set',
    });
    assert.deepEqual(channelOf(USAGE_IPC.asked), {
      page: 'main',
      method: 'usage.asked',
    });
    assert.deepEqual(channelOf(USAGE_IPC.track), {
      page: 'main',
      method: 'usage.track',
    });
    assert.deepEqual(channelOf(USAGE_IPC.recent), {
      page: 'main',
      method: 'usage.recent',
    });
    // How sharing stands is told to the main window's page, never asked.
    assert.equal(PAGE_EVENTS[USAGE_IPC.changed], 'main');
    assert.equal(channelOf(USAGE_IPC.changed), undefined);
  });

  test('registers exactly the five channels the page calls', () => {
    const { handlers } = setup();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      [
        USAGE_IPC.state,
        USAGE_IPC.set,
        USAGE_IPC.asked,
        USAGE_IPC.track,
        USAGE_IPC.recent,
      ].sort(),
    );
  });

  test('another origin is refused on every channel, and the core never asked', async () => {
    const { asked, invoke } = setup();
    const args: Record<string, unknown[]> = {
      [USAGE_IPC.set]: [true],
      [USAGE_IPC.track]: ['tool_opened', { tool_id: tool, via: 'home' }],
    };
    const elsewhere = [
      'https://example.com/',
      'app://bundle/launcher_window/index.html',
      // The same letters, another page.
      `${origin}2/`,
      'file:///Applications/Offlane.app/index.html',
      '',
    ];
    for (const channel of Object.values(USAGE_IPC)) {
      if (channel === USAGE_IPC.changed) continue;
      for (const url of elsewhere) {
        const answer = await invoke(channel, args[channel] ?? [], url);
        assert.equal(answer.ok, false, `${channel} from ${url}`);
        assert.equal(answer.error?.message, 'Forbidden');
      }
    }
    assert.deepEqual(asked, []);
  });

  test('a page with no frame left is refused', async () => {
    const { asked, handlers } = setup();
    const answer = (await handlers.get(USAGE_IPC.state)!({
      senderFrame: null,
      sender: { id: 7 },
    })) as Answer;
    assert.equal(answer.ok, false);
    assert.deepEqual(asked, []);
  });

  test('the answers are the core’s, asked as the page that asked', async () => {
    const { asked, invoke } = setup();
    assert.deepEqual(await invoke(USAGE_IPC.state), { ok: true, value: state });
    assert.deepEqual(await invoke(USAGE_IPC.asked), { ok: true, value: state });
    assert.deepEqual(await invoke(USAGE_IPC.set, [false]), {
      ok: true,
      value: state,
    });
    assert.deepEqual(await invoke(USAGE_IPC.recent), { ok: true, value: [] });
    assert.deepEqual(
      asked.map(({ method, params }) => ({ method, params })),
      [
        { method: 'usage.state', params: undefined },
        { method: 'usage.asked', params: undefined },
        { method: 'usage.set', params: { on: false } },
        { method: 'usage.recent', params: undefined },
      ],
    );
    assert.ok(asked.every(({ page }) => page.endsWith(':7')));
  });

  test('sharing is turned on or off only by true or false', async () => {
    const { asked, invoke } = setup();
    for (const on of ['true', 1, null, undefined, { on: true }, [true]]) {
      const answer = await invoke(USAGE_IPC.set, [on]);
      assert.equal(answer.ok, false, String(on));
    }
    assert.deepEqual(asked, []);
  });
});

describe('a report from the page', () => {
  test('one on the list goes on as the check built it', async () => {
    const { asked, invoke } = setup();
    const location = `${PAGE_ORIGIN}/tools/${tool}`;
    const reports: [string, Record<string, unknown>][] = [
      ['tool_opened', { tool_id: tool, via: 'sidebar' }],
      [
        'page_view',
        { page_location: location, page_title: PAGES.get(location) },
      ],
      ['setting_changed', { setting: 'embed_metadata', value: true }],
    ];
    for (const [name, params] of reports) {
      assert.deepEqual(await invoke(USAGE_IPC.track, [name, params]), {
        ok: true,
        value: undefined,
      });
    }
    assert.deepEqual(
      asked.map(({ method, params }) => ({ method, params })),
      [
        {
          method: 'usage.track',
          params: {
            name: 'tool_opened',
            params: { tool_id: tool, via: 'sidebar' },
          },
        },
        {
          method: 'usage.track',
          params: {
            name: 'page_view',
            params: {
              page_location: location,
              page_title: PAGES.get(location),
            },
          },
        },
        {
          method: 'usage.track',
          params: {
            name: 'setting_changed',
            params: { setting: 'embed_metadata', value: 'true' },
          },
        },
      ],
    );
  });

  test('is measured before it is passed on: too long or too many is dropped', async () => {
    const { asked, invoke } = setup();
    const good = { tool_id: tool, via: 'home' };
    const many = Object.fromEntries(
      Array.from({ length: MAX_PARAMS + 1 }, (_, i) => [`p${i}`, 'x']),
    );
    const tooLong: unknown[][] = [
      ['x'.repeat(MAX_NAME + 1), good],
      ['tool_opened', { ...good, ['k'.repeat(MAX_NAME + 1)]: 'x' }],
      ['tool_opened', { ...good, tool_id: 'x'.repeat(MAX_VALUE + 1) }],
      ['tool_opened', { ...good, via: 'h'.repeat(100_000) }],
      ['tool_opened', many],
      // A setting's value off its list becomes "changed", but never one
      // too long to be a choice at all.
      [
        'setting_changed',
        { setting: 'max_concurrent', value: '9'.repeat(MAX_VALUE + 1) },
      ],
    ];
    for (const args of tooLong) {
      // The page is answered as for any report, and can't tell.
      assert.deepEqual(await invoke(USAGE_IPC.track, args), {
        ok: true,
        value: undefined,
      });
    }
    assert.deepEqual(asked, []);
    assert.equal(pageReport('x'.repeat(MAX_NAME + 1), good), null);
    assert.equal(pageReport('tool_opened', many), null);
  });

  test('never carries anything of the person’s, whatever the value or the place', async () => {
    const { asked, invoke } = setup();
    const location = `${PAGE_ORIGIN}/tools/${tool}`;
    for (const value of HOSTILE) {
      const reports: unknown[][] = [
        // As the event's name, and as each of its values.
        [value, { tool_id: tool, via: 'home' }],
        ['tool_opened', { tool_id: value, via: 'home' }],
        ['tool_opened', { tool_id: tool, via: value }],
        ['page_view', { page_location: value, page_title: 'Home' }],
        ['page_view', { page_location: location, page_title: value }],
        ['setting_changed', { setting: value, value: true }],
        // Beside good values, under a name the event doesn't have.
        ['tool_opened', { tool_id: tool, via: 'home', file: value }],
        ['tool_opened', { tool_id: tool, via: 'home', page_title: value }],
        // In place of the values altogether.
        ['tool_opened', value],
      ];
      for (const args of reports) {
        assert.equal(
          pageReport(args[0], args[1]),
          null,
          JSON.stringify(args).slice(0, 200),
        );
        await invoke(USAGE_IPC.track, args);
      }
    }
    assert.deepEqual(asked, []);
  });

  test('a setting’s value that isn’t one of its choices is sent only as “changed”', async () => {
    const { asked, invoke } = setup();
    for (const value of HOSTILE) {
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      if (typeof value === 'string' && value.length > MAX_VALUE) continue;
      await invoke(USAGE_IPC.track, [
        'setting_changed',
        { setting: 'launcher_hotkey', value },
      ]);
    }
    assert.ok(asked.length > 0);
    for (const { params } of asked) {
      assert.deepEqual(params, {
        name: 'setting_changed',
        params: { setting: 'launcher_hotkey', value: 'changed' },
      });
    }
  });

  test('a page_view goes only for a screen’s own address, never one with a part of the person’s', () => {
    for (const location of [
      `${PAGE_ORIGIN}/tools/${tool}/holiday.mp4`,
      `${PAGE_ORIGIN}/history/job_123`,
      `${PAGE_ORIGIN}/tools/${tool}?file=/Users/someone/a.pdf`,
      `${PAGE_ORIGIN}/tools/not-a-tool`,
      `app://bundle/main_window/tools/${tool}`,
    ]) {
      assert.equal(
        pageReport('page_view', {
          page_location: location,
          page_title: 'Home',
        }),
        null,
        location,
      );
    }
    // A screen's name must be that screen's.
    assert.equal(
      pageReport('page_view', {
        page_location: `${PAGE_ORIGIN}/history`,
        page_title: 'Home',
      }),
      null,
    );
  });

  test('can’t be what main or the core alone may say', async () => {
    const { asked, invoke } = setup();
    const theirs: [string, Record<string, unknown>][] = [
      ['desktop_loaded', { start: 'user', launcher_kind: 'classic' }],
      ['window_shown', { via: 'dock' }],
      ['usage_on', {}],
      ['core_started', { start: 'app' }],
      [
        'tool_run',
        { tool_id: tool, source: 'window', outcome: 'done', duration: '<1s' },
      ],
      ['launcher_shown', { via: 'hotkey' }],
      ['launcher_item_run', { item_kind: 'tool' }],
      ['session_start', {}],
      ['__proto__', {}],
      ['constructor', {}],
    ];
    for (const [name, params] of theirs) {
      assert.equal(pageReport(name, params), null, name);
      await invoke(USAGE_IPC.track, [name, params]);
    }
    assert.deepEqual(asked, []);
  });

  test('can’t carry what the core adds to every event', () => {
    for (const extra of ['session_id', 'engagement_time_msec', 'face']) {
      assert.equal(
        pageReport('tool_opened', { tool_id: tool, via: 'home', [extra]: '1' }),
        null,
        extra,
      );
    }
  });

  test('is answered the same when the core is away', async () => {
    const { asked, invoke } = setup({});
    assert.deepEqual(
      await invoke(USAGE_IPC.track, [
        'tool_opened',
        { tool_id: tool, via: 'home' },
      ]),
      { ok: true, value: undefined },
    );
    assert.equal(asked.length, 1);
  });
});

describe('what the page is told', () => {
  test('a damaged state reads as off and not to be had, never as on', () => {
    for (const raw of [null, undefined, 'on', 7, [], { on: 'true' }]) {
      assert.deepEqual(stateOf(raw), {
        available: false,
        on: false,
        asked: false,
        queued: 0,
        lastSent: null,
      });
    }
  });

  test('a state has its five answers and nothing more', () => {
    assert.deepEqual(
      stateOf({ ...state, installId: 'abc', measurementId: 'G-TEST' }),
      state,
    );
    assert.deepEqual(stateOf({ ...state, queued: -4, lastSent: 'x' }), {
      ...state,
      queued: 0,
      lastSent: null,
    });
  });

  test('sent events are shown only as they could have been sent', () => {
    const good = {
      name: 'tool_opened',
      params: { tool_id: tool, via: 'home' },
      face: 'window',
      at: 5,
    };
    assert.deepEqual(
      recentOf([
        good,
        { ...good, params: { tool_id: '/Users/someone/a.pdf', via: 'home' } },
        { ...good, face: 'someone@example.com' },
        { ...good, at: 'yesterday' },
        { ...good, name: 'opened ~/Desktop/secret.mov' },
        'tool_opened',
        null,
      ]),
      [good],
    );
    assert.deepEqual(recentOf({ 0: good }), []);
    assert.equal(
      recentOf(Array.from({ length: MAX_RECENT + 50 }, () => good)).length,
      MAX_RECENT,
    );
  });
});

/** A core that notes what main told it, each call settled before the next
 *  is looked at. */
function told(fail = false) {
  const calls: { method: string; params: unknown }[] = [];
  const lines: string[] = [];
  const teller = usageTeller({
    call: async (method, params) => {
      calls.push({ method, params });
      if (fail) throw new Error('/Users/someone/Library/core.sock is gone');
    },
    log: (line) => lines.push(line),
  });
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { calls, lines, teller, settled };
}

describe('what main tells the core', () => {
  test('focus is forwarded once per change', async () => {
    const { calls, teller, settled } = told();
    // Not focused to begin with: losing it again says nothing.
    teller.focus(false);
    teller.focus(true);
    teller.focus(true);
    teller.focus(true);
    teller.focus(false);
    teller.focus(false);
    teller.focus(true);
    await settled();
    assert.deepEqual(calls, [
      { method: 'usage.focus', params: { focused: true } },
      { method: 'usage.focus', params: { focused: false } },
      { method: 'usage.focus', params: { focused: true } },
    ]);
  });

  test('a connection made again is told of focus only if the window has it', async () => {
    const { calls, teller, settled } = told();
    teller.connected();
    teller.focus(true);
    teller.connected();
    teller.focus(false);
    teller.connected();
    await settled();
    assert.deepEqual(calls, [
      { method: 'usage.focus', params: { focused: true } },
      { method: 'usage.focus', params: { focused: true } },
      { method: 'usage.focus', params: { focused: false } },
    ]);
  });

  test('that the app started and its window came forward, as the list has them', async () => {
    const { calls, teller, settled } = told();
    teller.loaded({ start: 'login', launcher_kind: 'native' });
    teller.windowShown('menu_bar');
    await settled();
    assert.deepEqual(calls, [
      {
        method: 'usage.track',
        params: {
          name: 'desktop_loaded',
          params: { start: 'login', launcher_kind: 'native' },
        },
      },
      {
        method: 'usage.track',
        params: { name: 'window_shown', params: { via: 'menu_bar' } },
      },
    ]);
  });

  test('nothing off the list, even from main', async () => {
    const { calls, teller, settled } = told();
    teller.windowShown('offlane://open?file=/Users/someone/a.pdf' as never);
    teller.loaded({
      start: '/Users/someone/a.pdf',
      launcher_kind: 'classic',
    } as never);
    teller.loaded({
      start: 'user',
      launcher_kind: 'classic',
      file: 'a.pdf',
    } as never);
    await settled();
    assert.deepEqual(calls, []);
  });

  test('a core that can’t be told stops nothing, and its words aren’t kept', async () => {
    const { calls, lines, teller, settled } = told(true);
    teller.focus(true);
    teller.windowShown('dock');
    await settled();
    assert.equal(calls.length, 2);
    assert.equal(lines.length, 2);
    for (const line of lines) assert.doesNotMatch(line, /Users|sock/);
  });

  test('a way to the core that throws at once stops nothing either', async () => {
    const lines: string[] = [];
    const teller = usageTeller({
      call: () => {
        throw new Error('No core');
      },
      log: (line) => lines.push(line),
    });
    teller.focus(true);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(lines.length, 1);
  });

  test('how the app came to start is one of four ways', () => {
    const none = { background: false, link: false, files: false };
    assert.equal(startOf(none), 'user');
    assert.equal(startOf({ ...none, background: true }), 'login');
    assert.equal(startOf({ ...none, files: true }), 'files');
    assert.equal(startOf({ ...none, link: true }), 'link');
    // Opened with something, it wasn't only made ready in the background.
    assert.equal(
      startOf({ background: true, link: false, files: true }),
      'files',
    );
    assert.equal(
      startOf({ background: true, link: true, files: true }),
      'link',
    );
  });
});
