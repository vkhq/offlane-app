// SPDX-License-Identifier: GPL-3.0-or-later
// The released core in a process of its own, as `Offlane --core` runs it,
// for the tests that stop, kill or leave it at the worst moment. It runs
// under plain Node (see ../builtCore.ts), so Electron's part is fakes: a
// quit is the core's own stop, as Electron's will-quit brings it, and so
// is SIGTERM. Its one tool works slowly enough to be caught in the middle.
//
// Started as `node --import tsx coreProcess.ts <folder>`: the folder holds
// its data, its logs and its home. Not a test file itself.
import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import type { ToolModules } from 'offlane-core/dist/core.js';
import type { CoreMain } from '../../../main/core';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

/** The test tool's id, its name and how long each of its steps takes. */
export const SLOW_TOOL = 'slow-tool';
const STEP_MS = 20;

/**
 * The file in the core's folder that lets the slow tool finish: until it
 * is there, the tool writes a little more of its output at each step.
 */
export const FINISH_FILE = 'finish';

/** How large the slow tool's result is, once whole. */
export const RESULT_BYTES = 12 * 1024 * 1024;

/** Each step's piece of the result. */
const PIECE = Buffer.alloc(RESULT_BYTES / 64, 0x47);

type Handler = ToolModules['handlers'] extends Map<string, infer H> ? H : never;
type Context = {
  input: string;
  signal: AbortSignal;
  progress(percent: number | null): void;
  outputPath(suffix: string, ext: string): string;
};

/**
 * A tool that writes a GIF-named result piece by piece, and finishes it only
 * once FINISH_FILE is there, so a test can stop, kill or leave the core
 * while it runs, or just as it finishes. It writes beside its input, as the
 * tools do, and its result is whole only once it is done.
 */
function slowTool(root: string): ToolModules {
  const tools = oneTool();
  const handler = {
    options: {},
    run: async (context: Context) => {
      const out = context.outputPath('-slow', 'gif');
      writeFileSync(out, '');
      for (let written = 0; ; ) {
        if (context.signal.aborted) throw new Error('Cancelled');
        if (written < RESULT_BYTES) {
          writeFileSync(out, PIECE, { flag: 'a' });
          written += PIECE.length;
        } else if (existsSync(path.join(root, FINISH_FILE))) {
          return;
        }
        // Said at each step, as the core keeps only a few a second: once
        // it says 99, the whole result is written and the tool waits.
        context.progress(
          written < RESULT_BYTES ? (written / RESULT_BYTES) * 98 : 99,
        );
        await new Promise((done) => setTimeout(done, STEP_MS));
      }
    },
  } as unknown as Handler;
  tools.handlers.set(SLOW_TOOL, handler);
  tools.options.set(SLOW_TOOL, {});
  tools.names.set(SLOW_TOOL, 'Slow Tool');
  tools.groups.set(SLOW_TOOL, 'video');
  tools.requirements.set(SLOW_TOOL, []);
  return tools;
}

function run(root: string): void {
  const { composeCore } = builtCore();
  const main = createRequire(__filename)(
    path.join(builtCoreDir, 'main.js'),
  ) as CoreMain;
  let willQuit: ((hold: () => void) => void) | undefined;
  const quit = () => willQuit?.(() => {});
  const made = fakeElectron(path.join(root, 'home'));
  // Electron turns a quit, and SIGTERM, into will-quit, where the core's
  // own stop is hung.
  const electron = { ...made, app: { ...made.app, quit } };
  process.on('SIGTERM', quit);
  void main
    .runCore({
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
        exit: (code) => process.exit(code),
      },
      compose: (options) =>
        composeCore({
          ...options,
          tempDir: path.join(root, 'temp'),
          feed: null,
          env: {},
        }),
      electron: () => electron,
      tools: () => slowTool(root),
      openLog: () => ({
        write: (level: string, line: string) =>
          process.stderr.write(`[core ${process.pid}] ${level}: ${line}\n`),
        close: () => {},
      }),
      route: () => {},
      bundle: null,
      env: {},
    })
    .catch((error: unknown) => {
      process.stderr.write(`[core] failed: ${String(error)}\n`);
      process.exit(1);
    });
}

if (require.main === module) run(process.argv[2]);
