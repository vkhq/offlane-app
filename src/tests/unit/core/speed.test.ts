// SPDX-License-Identifier: GPL-3.0-or-later
// How long a page's call takes to come back through the app's own way to
// the core: the page's channel, the adapter, the page's connection and the
// socket, to the released core and back. Small methods must come back
// within 2 ms at the median, and the launcher's search for a typed letter
// within 6 ms, so the window and the launcher feel as they did with the
// core in the app.
//
// The core runs in this process here, so each call's time holds both
// sides' work on one thread: no kinder than the two processes on a Mac.
// The launcher's search here has few items to rank; the core's own
// benchmark times it with a full apps index. As the whole suite runs at
// once, each budget is held by the best of several tries.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, before, describe, test } from 'node:test';

import type { CoreClient } from 'offlane-core/client';
import { IPC } from 'offlane-core/shared/ipc';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';
import type { CoreMain } from '../../../main/core';
import { coreSocketPath, reachCore } from '../../../main/core/connect';
import {
  apiOf,
  CORE_API_FILE,
  ipcAdapter,
  socketMethods,
} from '../../../main/ipc/adapter';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

/** The description of the API of the core the app ships. */
const shipped = apiOf(
  JSON.parse(readFileSync(path.join(builtCoreDir, CORE_API_FILE), 'utf8')),
);

const origin = 'app://offlane/';

/** Tries of each measure, and calls in each try. */
const TRIES = 5;
const CALLS = 200;

/** The budgets, at the median. */
const SMALL_CALL_MS = 2;
const SEARCH_MS = 6;

/** The middle of some times. */
function median(times: number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Each try's median of `calls` calls of `once`, after a few untimed to
 *  warm up; the best of those medians. */
async function bestMedian(once: (i: number) => Promise<unknown>) {
  for (let i = 0; i < 20; i += 1) await once(i);
  const medians: number[] = [];
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const times: number[] = [];
    for (let i = 0; i < CALLS; i += 1) {
      const started = performance.now();
      await once(i);
      times.push(performance.now() - started);
    }
    medians.push(median(times));
  }
  return Math.min(...medians);
}

describe('a page’s call to the core in its own process, timed', () => {
  let root: string;
  let data: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  let exited = false;
  const clients: CoreClient[] = [];
  const uid = process.getuid?.() ?? 0;

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    data = path.join(root, 'data');
    // Loaded after builtCore(), which gives the core's own requires of
    // Electron an empty module.
    builtCore();
    const main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
    const { composeCore } = builtCore();
    void main.runCore({
      host: {
        packaged: false,
        getPath: (name) => path.join(root, name === 'logs' ? 'logs' : 'data'),
        moveProfile: () => {},
        stayOutOfDock: () => {},
        // macOS never asks these to open anything.
        onOpen: () => {},
        onActive: () => {},
        whenReady: async () => {},
        onWillQuit: (listener) => {
          willQuit = listener;
        },
        exit: () => {
          exited = true;
        },
      },
      compose: (options) =>
        composeCore({
          ...options,
          tempDir: path.join(root, 'temp'),
          feed: null,
          env: {},
        }),
      electron: () => fakeElectron(path.join(root, 'home')),
      tools: oneTool,
      openLog: () => ({ write: () => {}, close: () => {} }),
      route: () => {},
      life: null,
      bundle: null,
    });
  });

  after(async () => {
    for (const client of clients) client.close();
    // Only once it has stopped is its folder taken away: the launcher
    // writes what it learnt as it stops.
    willQuit?.(() => {});
    for (let i = 0; i < 200 && !exited; i += 1) {
      await new Promise((wait) => setTimeout(wait, 50));
    }
    rmSync(root, { recursive: true, force: true });
  });

  /** Joins the core as the app does for each page. */
  const reach = async () => {
    const client = await reachCore({
      file: coreSocketPath(data, tmpdir(), uid)!,
      uid,
      packaged: false,
      version: '2.0.0',
      start: () => {},
      verifyServer: () => true,
      appSecret: async () => null,
    });
    clients.push(client);
    return client;
  };

  /** The page's channels, answered over the socket as in the app. */
  function channels() {
    const methods = socketMethods({ api: shipped, open: reach });
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const handle = ipcAdapter({
      ipcMain: {
        handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
          handlers.set(channel, fn),
      } as never,
      registry: methods,
      appOrigin: origin,
    });
    const invoke = async (
      channel: string,
      page: number,
      ...args: unknown[]
    ) => {
      const answer = (await handlers.get(channel)!(
        { senderFrame: { url: `${origin}index.html` }, sender: { id: page } },
        ...args,
      )) as { ok: boolean };
      assert.ok(answer.ok, JSON.stringify(answer));
      return answer;
    };
    return { methods, handle, invoke };
  }

  test(`small methods come back within ${SMALL_CALL_MS} ms`, async (t) => {
    const { methods, handle, invoke } = channels();
    handle(IPC.listJobs, 'dl.list');
    handle(IPC.toolsList, 'jobs.list');
    handle(IPC.getSettings, 'settings.get');
    const asked = [IPC.listJobs, IPC.toolsList, IPC.getSettings];
    const best = await bestMedian((i) => invoke(asked[i % asked.length], 4));
    methods.closeAll();
    t.diagnostic(`median ${best.toFixed(3)} ms`);
    assert.ok(
      best < SMALL_CALL_MS,
      `median ${best.toFixed(3)} ms, allowed ${SMALL_CALL_MS} ms`,
    );
  });

  test(`the launcher’s search for a typed letter comes back within ${SEARCH_MS} ms`, async (t) => {
    const { methods, handle, invoke } = channels();
    handle(LAUNCHER_IPC.search, 'launcher.search', (request) => request);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    let requestId = 0;
    const best = await bestMedian((i) => {
      requestId += 1;
      return invoke(LAUNCHER_IPC.search, 7, {
        requestId,
        query: letters[i % letters.length],
      });
    });
    methods.closeAll();
    t.diagnostic(`median ${best.toFixed(3)} ms`);
    assert.ok(
      best < SEARCH_MS,
      `median ${best.toFixed(3)} ms, allowed ${SEARCH_MS} ms`,
    );
  });
});
