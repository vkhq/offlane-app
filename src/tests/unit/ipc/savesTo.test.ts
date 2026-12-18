// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import { callForPage, ipcAdapter } from '../../../main/ipc/adapter';
import { savesToAnswerHere } from '../../../main/savesToPlace';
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
      savesToAnswerHere,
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
    /** Where the Offlane folder is made, once it is. */
    let kept: string | null = null;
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
      // With an Offlane folder in use and results saved in its `data`, the
      // line names the Offlane folder, as that is where they go. The core
      // refuses a folder in the system's temporary folder, as it would any
      // of the system's, so this one is made beside the packages instead.
      const cache = path.resolve(
        import.meta.dirname,
        '../../../../node_modules/.cache',
      );
      mkdirSync(cache, { recursive: true });
      kept = realpathSync(mkdtempSync(path.join(cache, 'offlane-saves-to-')));
      const folder = path.join(kept, 'Offlane');
      const sender = { id: 1 } as never;
      await callForPage(core.registry, sender, 'folder.choose', {
        path: folder,
        use: 'make',
      });
      mkdirSync(path.join(folder, 'data'), { recursive: true });
      await callForPage(core.registry, sender, 'settings.update', {
        downloadDir: path.join(folder, 'data'),
      });
      const inFolder = (await invoke('test-tool', {
        files: [file],
        links: ['https://example.com/v'],
      })) as { ok: boolean; value: Parameters<typeof savesToLine>[0] };
      assert.equal(inFolder.ok, true, JSON.stringify(inFolder));
      assert.equal(inFolder.value.inOfflaneFolder, true);
      assert.ok(!JSON.stringify(inFolder).includes(root));
      assert.equal(savesToLine(inFolder.value), 'Saves to: Offlane Folder');
      // Results saved somewhere else again: the Download Folder once more.
      const elsewhere = path.join(kept, 'Elsewhere');
      mkdirSync(elsewhere, { recursive: true });
      await callForPage(core.registry, sender, 'settings.update', {
        downloadDir: elsewhere,
      });
      const outside = (await invoke('test-tool', {
        files: [file],
        links: [],
      })) as { ok: boolean; value: Parameters<typeof savesToLine>[0] };
      assert.equal(outside.value.inOfflaneFolder, undefined);
      assert.equal(savesToLine(outside.value), 'Saves to: Download Folder');
      // Refused before the core is asked.
      const refused = (await invoke(7, { files: [file], links: [] })) as {
        ok: boolean;
      };
      assert.equal(refused.ok, false);
    } finally {
      await core.shutdown();
      rmSync(root, { recursive: true, force: true });
      if (kept !== null) rmSync(kept, { recursive: true, force: true });
    }
  });
});
