// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Break Nudges: what the page may ask of main, the
// choices offered and their words, and changes that aren't ones, which are
// refused before the core is asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { BREAK_DEFAULTS } from 'offlane-core/shared/breaks/breaks';
import { registerBreakNudgesIpc } from '../../main/breakNudges';
import { ipcAdapter } from '../../main/ipc/adapter';
import { PAGE_CHANNELS } from '../../main/ipc/pages';
import {
  BREAKS_IPC,
  breakChangeParam,
  choicesWith,
  LATER_CHOICES,
  minutesLabel,
  WORK_CHOICES,
} from '../../shared/breakNudges';

describe('the choices', () => {
  test('off until turned on', () => {
    assert.equal(BREAK_DEFAULTS.on, false);
  });

  test('the lengths in use are among those offered', () => {
    assert.ok(WORK_CHOICES.includes(BREAK_DEFAULTS.workMinutes));
    assert.ok(LATER_CHOICES.includes(BREAK_DEFAULTS.laterMinutes));
    assert.deepEqual(
      choicesWith(LATER_CHOICES, 7, 'laterMinutes'),
      [5, 7, 10, 15, 20, 30, 45, 60],
    );
    assert.deepEqual(choicesWith(WORK_CHOICES, 50, 'workMinutes'), [
      ...WORK_CHOICES,
    ]);
  });

  test('every choice offered is one the core takes', () => {
    for (const minutes of WORK_CHOICES) {
      assert.doesNotThrow(() => breakChangeParam({ workMinutes: minutes }));
    }
    for (const minutes of LATER_CHOICES) {
      assert.doesNotThrow(() => breakChangeParam({ laterMinutes: minutes }));
    }
  });

  test('lengths in words', () => {
    assert.equal(minutesLabel(1), '1 Minute');
    assert.equal(minutesLabel(50), '50 Minutes');
    assert.equal(minutesLabel(60), '1 Hour');
    assert.equal(minutesLabel(90), '1 Hour 30 Minutes');
    assert.equal(minutesLabel(180), '3 Hours');
  });

  test('a change that isn’t one is refused', () => {
    assert.deepEqual(breakChangeParam({ on: true }), { on: true });
    for (const raw of [
      undefined,
      null,
      {},
      [],
      { on: 'yes' },
      { workMinutes: 5 },
      { workMinutes: 181 },
      { laterMinutes: 2.5 },
      { v: 2 },
      { on: true, extra: 1 },
    ]) {
      assert.throws(() => breakChangeParam(raw), /Invalid request/);
    }
  });
});

describe('the page’s messages to main', () => {
  const appOrigin = 'app://bundle/main_window';
  type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

  function wired() {
    const handlers = new Map<string, Listener>();
    const asked: { method: string; params: unknown }[] = [];
    const registry = {
      has: (name: string) => name.startsWith('breaks.'),
      call: async (method: string, _ctx: unknown, params: unknown) => {
        asked.push({ method, params });
        return { result: { settings: BREAK_DEFAULTS, workingMs: null } };
      },
    };
    const deps = {
      ipcMain: {
        handle: (channel: string, fn: Listener) =>
          void handlers.set(channel, fn),
      } as never,
      registry: registry as never,
      appOrigin,
    };
    registerBreakNudgesIpc(ipcAdapter(deps));
    const invoke = (channel: string, url: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        { senderFrame: { url }, sender: { id: 7 } },
        ...args,
      );
    return { handlers, asked, invoke };
  }

  test('every channel has a handler, and each is the main window’s', () => {
    const { handlers } = wired();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(BREAKS_IPC).sort(),
    );
    for (const channel of Object.values(BREAKS_IPC)) {
      assert.equal(PAGE_CHANNELS[channel].page, 'main', channel);
      assert.match(PAGE_CHANNELS[channel].method ?? '', /^breaks\./);
    }
  });

  test('a change reaches the core checked; one that isn’t, or from another page, doesn’t', async () => {
    const { invoke, asked } = wired();
    const page = `${appOrigin}/settings`;
    await invoke(BREAKS_IPC.set, page, { on: true, workMinutes: 45 });
    await invoke(BREAKS_IPC.set, page, { workMinutes: 1 });
    await invoke(BREAKS_IPC.set, 'app://bundle/launcher_window/', { on: true });
    assert.deepEqual(asked, [
      { method: 'breaks.set', params: { on: true, workMinutes: 45 } },
    ]);
  });
});
