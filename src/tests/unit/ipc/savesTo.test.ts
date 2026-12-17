// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import { ipcAdapter } from '../../../main/ipc/adapter';
import {
  MAX_ASKED,
  SAVES_TO_IPC,
  savesToAnswer,
  savesToLine,
  savesToParams,
} from '../../../shared/savesTo';
import { builtCore, fakeElectron, oneTool } from '../builtCore';

const bad = /Invalid request/;

describe('asking where results will be saved: the page’s question', () => {
  test('a file by its path or token, links and earlier results', () => {
    assert.deepEqual(
      savesToParams('compress-video', {
        files: ['/Users/someone/a.mov', { token: 'abc' }],
        links: ['https://example.com/v'],
        outputs: [{ source: 'tool', jobId: 'j1', index: 0 }],
      }),
      {
        toolId: 'compress-video',
        files: [{ picked: '/Users/someone/a.mov' }, { token: 'abc' }],
        links: ['https://example.com/v'],
        outputs: [{ source: 'tool', jobId: 'j1', index: 0 }],
      },
    );
    // No tool: where any tool's would go, as for a download.
    assert.deepEqual(savesToParams(null, { files: [], links: ['x'] }), {
      files: [],
      links: ['x'],
      outputs: [],
    });
  });

  test('anything else from the page is refused', () => {
    const one = { files: ['/a'], links: [] };
    for (const toolId of [undefined, 3, '', 'x'.repeat(201), {}]) {
      assert.throws(() => savesToParams(toolId, one), bad);
    }
    for (const ask of [
      null,
      'files',
      [],
      { files: [], links: [] },
      { files: '/a', links: [] },
      { files: [3], links: [] },
      { files: [''], links: [] },
      { files: [{ token: 5 }], links: [] },
      { files: [{ path: '/a' }], links: [] },
      { files: [], links: [7] },
      { files: [], links: ['x'.repeat(4097)] },
      { files: Array.from({ length: MAX_ASKED + 1 }, () => '/a'), links: [] },
      {
        files: [],
        links: [],
        outputs: [{ source: 'x', jobId: 'j', index: 0 }],
      },
      {
        files: [],
        links: [],
        outputs: [{ source: 'tool', jobId: 'j', index: -1 }],
      },
      {
        files: [],
        links: [],
        outputs: [{ source: 'tool', jobId: 'j', index: 0.5 }],
      },
      { files: [], links: [], outputs: [null] },
    ]) {
      assert.throws(() => savesToParams('t', ask), bad, JSON.stringify(ask));
    }
  });

  test('the answer keeps where each goes and why, never the input', () => {
    const answer = savesToAnswer({
      items: [
        { input: { picked: '/Users/someone/a.mov' }, to: 'beside' },
        {
          input: { picked: '/Users/someone/c.png' },
          to: 'download-folder',
          why: 'capture',
        },
      ],
      summary: 'mixed',
    });
    assert.deepEqual(answer, {
      items: [{ to: 'beside' }, { to: 'download-folder', why: 'capture' }],
      summary: 'mixed',
    });
    assert.ok(!JSON.stringify(answer).includes('someone'));
  });
});

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

describe('asking where results will be saved: the core answers', () => {
  test('through the channel, as the main window’s page asks it', async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    const home = path.join(root, 'home');
    const core = builtCore().composeCore({
      dataRoot: path.join(root, 'data'),
      isPackaged: false,
      target: 'mac-arm64',
      electron: fakeElectron(home),
      tools: oneTool(),
      launcher: true,
      pageOpen: () => true,
      tempDir: path.join(root, 'temp'),
      feed: null,
      env: {},
    });
    const handlers = new Map<string, Handler>();
    const origin = 'app://bundle/main_window';
    const handle = ipcAdapter({
      ipcMain: {
        handle: (channel: string, handler: Handler) =>
          void handlers.set(channel, handler),
      } as never,
      registry: core.registry,
      appOrigin: origin,
      // The app's channel, and Settings › Launcher's, to change Save
      // Results as the person would.
      channels: {
        [SAVES_TO_IPC.tools]: { page: 'main', method: 'tools.saveTargets' },
        'test:set': { page: 'main', method: 'launcher.settings.set' },
      },
    });
    handle(
      SAVES_TO_IPC.tools,
      'tools.saveTargets',
      savesToParams,
      savesToAnswer,
    );
    handle('test:set', 'launcher.settings.set', (patch) => patch);
    const call = (channel: string, ...args: unknown[]) =>
      handlers.get(channel)!(
        {
          senderFrame: { url: `${origin}/tools/test-tool` },
          sender: { id: 1 },
        },
        ...args,
      );
    const invoke = (...args: unknown[]) => call(SAVES_TO_IPC.tools, ...args);
    // Made where the system keeps files a while, as a recording made in
    // the app is: never saved beside, whatever Save Results says.
    const file = path.join(root, 'take.mov');
    writeFileSync(file, 'x');
    try {
      const asked = (await invoke('test-tool', {
        files: [file],
        links: ['https://example.com/v'],
      })) as { ok: boolean; value: Parameters<typeof savesToLine>[0] };
      assert.equal(asked.ok, true, JSON.stringify(asked));
      // Not a path, nor a link, back to the page: only where each goes.
      assert.ok(!JSON.stringify(asked).includes(root));
      assert.ok(!JSON.stringify(asked).includes('example.com'));
      // Save Results starts at the Download Folder: both go there, by it.
      assert.deepEqual(asked.value, {
        items: [
          { to: 'download-folder', why: 'setting' },
          { to: 'download-folder', why: 'setting' },
        ],
        summary: 'download-folder',
      });
      assert.equal(savesToLine(asked.value), 'Saves to: Download Folder');
      // Beside the original, as Settings › Launcher sets it: the recording
      // and the link still go to the Download Folder, each saying why.
      const set = (await call('test:set', { saveResults: 'beside' })) as {
        ok: boolean;
      };
      assert.equal(set.ok, true, JSON.stringify(set));
      const beside = (await invoke('test-tool', {
        files: [file],
        links: ['https://example.com/v'],
      })) as { ok: boolean; value: Parameters<typeof savesToLine>[0] };
      assert.deepEqual(beside.value, {
        items: [
          { to: 'download-folder', why: 'recording' },
          { to: 'download-folder', why: 'link' },
        ],
        summary: 'download-folder',
      });
      assert.equal(savesToLine(beside.value), 'Saves to: Download Folder');
      // Refused before the core is asked.
      const refused = (await invoke(7, { files: [file], links: [] })) as {
        ok: boolean;
      };
      assert.equal(refused.ok, false);
    } finally {
      await core.shutdown();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
