import path from 'node:path';

import { requestAppRestart } from '@electron-forge/core-utils/restart';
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

export const mainConfig: Configuration = {
  /**
   * The main process's entry point, the first file that runs, and the
   * image worker's.
   */
  entry: {
    index: './src/main/index.ts',
    // The image worker, a utility process of its own (src/main/images).
    'image-worker': './src/main/images/worker.ts',
    // The PDF worker, a utility process of its own (src/main/pdf/worker).
    // It loads the PDF engine from node_modules with Node's own import(),
    // which webpack is told to leave alone, as the engine reads its
    // WebAssembly from disk beside its own .js (see forge.config.mts).
    'pdf-worker': './src/main/pdf/worker/index.ts',
    // Translate's downloaded engine, a utility process of its own
    // (src/main/engines/translation.ts). It runs the engine's own code
    // from where it was downloaded, with Node's require, never bundled.
    'translation-worker': './src/main/engines/translationWorkerMain.ts',
  },
  // index.cjs, as package.json's main says, and the workers beside it.
  output: { filename: '[name].cjs' },
  // sharp loads its own native parts (libvips) at run time, from
  // node_modules beside the bundle, unpacked from the asar archive (see
  // forge.config.mts); bundled, it couldn't find them.
  externals: { sharp: 'commonjs sharp' },
  // Put your normal webpack config below here
  module: {
    rules: [
      ...rules,
      // Tool manifests, reduced to the toolkits each tool requires (see the
      // loader); main never sees their icons or anything React.
      {
        test: /[/\\]src[/\\]tools[/\\][^/\\]+[/\\][^/\\]+[/\\]manifest\.ts$/,
        enforce: 'pre',
        // Relative to the project, where Forge runs.
        use: path.resolve('scripts/webpack/manifest-requires-loader.cjs'),
      },
    ],
    // Node's createRequire is Node's: webpack would take it for its own,
    // and a path known only at run time (the translation engine's) became
    // undefined, so the engine couldn't start.
    parser: { javascript: { createRequire: false } },
  },
  plugins: [...plugins, new RestartOnRebuild()],
  resolve: {
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.css', '.json'],
  },
};
