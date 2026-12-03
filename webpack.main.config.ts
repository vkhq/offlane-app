import { requestAppRestart } from '@electron-forge/core-utils/restart';
import { chmod, cp, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Compiler, Configuration } from 'webpack';

import { rules } from './webpack.rules';
import { plugins } from './webpack.plugins';

/**
 * In `npm start`, restarts the app once the main process is rebuilt for a
 * change to it, as the page updates once it is: Forge watches main but
 * only restarts it on `rs`. A build with errors leaves the running app as
 * it is. The first build is the one the app starts with, and a packaged
 * build has only that one.
 *
 * The type checker makes main rebuild for any file in the project, so a
 * rebuild restarts the app only when one of main's own files changed;
 * otherwise each edit to the page would close the window and open it
 * again. tsconfig.json excludes .webpack too, or Forge's output landing
 * there at startup would count as an edit.
 */
class RestartOnRebuild {
  apply(compiler: Compiler) {
    /** The files main is built from, as of its last build. */
    let built: Set<string> | undefined;
    compiler.hooks.done.tap('RestartOnRebuild', (stats) => {
      const before = built;
      built = new Set(
        [...stats.compilation.modules].flatMap((module) =>
          'resource' in module && typeof module.resource === 'string'
            ? [module.resource]
            : [],
        ),
      );
      if (!before || stats.hasErrors()) return;
      // The type checker adds every file in tsconfig.json to main's watch,
      // so an edit to the page rebuilds main too; restart only for a file
      // main is built from (or was, for one deleted).
      const touched = [
        ...(compiler.modifiedFiles ?? []),
        ...(compiler.removedFiles ?? []),
      ];
      if (touched.some((file) => built?.has(file) || before.has(file))) {
        requestAppRestart();
      }
    });
  }
}

/** The built core, as the offlane-core package carries it. */
export const coreDist = path.resolve('node_modules', 'offlane-core', 'dist');

/** The core's programs, which must stay runnable once copied: npm unpacks
 *  the package's files without their execute bit. */
const corePrograms = ['native/offlane-helper'];

/**
 * Copies the built core beside main's build, into .webpack/core/, where main
 * requires it at run time (see src/main/core.ts): its code, its workers,
 * the PDF engine's WebAssembly and fonts, and its native parts. Never
 * bundled into main, so there is one copy of the core's state, not two.
 * Copied once per build run, as it changes only when the package does; a
 * copy left from another version is replaced whole.
 */
class CopyCore {
  apply(compiler: Compiler) {
    let copied = false;
    compiler.hooks.afterEmit.tapPromise('CopyCore', async () => {
      if (copied) return;
      const to = path.join(compiler.outputPath, '..', 'core');
      await rm(to, { recursive: true, force: true });
      // Source maps and type declarations stay behind: nothing runs them.
      await cp(coreDist, to, {
        recursive: true,
        filter: (file) =>
          !/\.(map|d\.ts)$/.test(file) &&
          path.relative(coreDist, file).split(path.sep)[0] !== 'types',
      });
      for (const program of corePrograms) {
        await chmod(path.join(to, program), 0o755);
      }
      copied = true;
    });
  }
}

export const mainConfig: Configuration = {
  /**
   * The main process's entry point, the first file that runs. The core's
   * workers come built with it (see CopyCore).
   */
  entry: {
    index: './src/main/index.ts',
  },
  // index.cjs, as package.json's main says.
  output: { filename: '[name].cjs' },
  // Put your normal webpack config below here
  module: {
    rules,
    // Node's createRequire is Node's: webpack would take it for its own,
    // and the core, loaded by a path known only at run time, would become
    // undefined (see src/main/core.ts).
    parser: { javascript: { createRequire: false } },
  },
  plugins: [...plugins, new CopyCore(), new RestartOnRebuild()],
  resolve: {
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.css', '.json'],
  },
};
