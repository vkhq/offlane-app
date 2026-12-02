// Builds one story into what a browser loads: its script, with React and
// the app's own components, bundled by esbuild; the fonts that script
// imports; and the app's styles, made by Tailwind as the app makes them.
// Everything is kept in memory and served from there.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import tailwind from '@tailwindcss/postcss';
import { type Plugin, build } from 'esbuild';
import postcss from 'postcss';

export const benchDir = import.meta.dirname;
export const repoDir = path.resolve(benchDir, '..', '..');
const storiesDir = path.join(benchDir, 'stories');

/** A story's name: its file's name in stories/, without `.tsx`. */
const storyPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The stories there are, by name. */
export async function storyNames(): Promise<string[]> {
  const files = await readdir(storiesDir);
  return files
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => file.slice(0, -'.tsx'.length))
    .filter((name) => storyPattern.test(name))
    .sort();
}

/** One built story: its files, by the path they are served at under
 *  /build/<story>/. */
export type Built = Map<string, { type: string; body: Uint8Array }>;

/**
 * Stops the build at any module that lists modules with webpack's
 * require.context: that only works in the app's own bundle, so a story must
 * reach the components it shows without going through such a list.
 */
const noRequireContext: Plugin = {
  name: 'no-require-context',
  setup(builder) {
    builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async (args) => {
      if (args.path.includes(`${path.sep}node_modules${path.sep}`)) return;
      const source = await readFile(args.path, 'utf8');
      if (!/\brequire\.context\s*\(/.test(source)) return;
      return {
        errors: [
          {
            text: `${path.relative(repoDir, args.path)} uses require.context, which only webpack understands. Import what the story needs directly.`,
          },
        ],
      };
    });
  },
};

/**
 * The app's list of tools, which webpack gathers from every tool's folder,
 * stood in for by an empty one: a tool's own page can then be shown on the
 * bench, offering no other tools, as the Desk on the bench does. A story
 * may add its own tool to it (globalThis.benchTools), so it counts as ready.
 */
const noTools: Plugin = {
  name: 'no-tools',
  setup(builder) {
    const list = path.join(repoDir, 'src', 'renderer', 'tools', 'index.ts');
    builder.onLoad(
      { filter: /[\\/]renderer[\\/]tools[\\/]index\.ts$/ },
      (args) =>
        args.path === list
          ? {
              loader: 'ts',
              contents: [
                'export const toolGroups = [];',
                'export const tools = (globalThis.benchTools ??= []);',
                'export const featuredTools = [];',
                'export function pageOf() { throw new Error("No tools on the bench."); }',
                'export const configOf = () => Promise.resolve(null);',
                'export function preloadPages() {}',
              ].join('\n'),
            }
          : undefined,
    );
  },
};

/** How a story is built: for working on it, with React's checks and a
 *  source map, or as the app ships, which is what speed is measured on. */
export interface BuildOptions {
  production?: boolean;
}

export async function buildStory(
  story: string,
  options: BuildOptions = {},
): Promise<Built> {
  if (!(await storyNames()).includes(story))
    throw new Error(`There is no story called “${story}”.`);
  return buildFile(story, path.join(storiesDir, `${story}.tsx`), options);
}

/** Builds the story in `file`, to be served as `story`. */
export async function buildFile(
  story: string,
  file: string,
  { production = false }: BuildOptions = {},
): Promise<Built> {
  const bundled = await build({
    stdin: {
      contents: [
        `import { mount } from './page/shell';`,
        `import Story from ${JSON.stringify(file)};`,
        `mount(Story);`,
      ].join('\n'),
      resolveDir: benchDir,
      sourcefile: `${story}.entry.tsx`,
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'chrome140',
    jsx: 'automatic',
    outdir: '/',
    entryNames: 'story',
    assetNames: 'assets/[name]-[hash]',
    publicPath: `/build/${story}/`,
    loader: {
      '.woff2': 'file',
      '.woff': 'file',
      '.png': 'file',
      '.jpg': 'file',
    },
    define: {
      'process.env.NODE_ENV': production ? '"production"' : '"development"',
    },
    sourcemap: production ? false : 'inline',
    logLevel: 'silent',
    plugins: [noTools, noRequireContext],
  });

  const built: Built = new Map();
  for (const file of bundled.outputFiles) {
    const served = path.relative('/', file.path).split(path.sep).join('/');
    built.set(served, { type: typeOf(served), body: file.contents });
  }

  const cssFile = path.join(benchDir, 'bench.css');
  const styles = await postcss([
    tailwind({ base: path.join(repoDir, 'src', 'renderer') }),
  ]).process(await readFile(cssFile, 'utf8'), { from: cssFile });
  built.set('app.css', {
    type: typeOf('app.css'),
    body: new TextEncoder().encode(styles.css),
  });
  return built;
}

function typeOf(file: string): string {
  const types: Record<string, string> = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
  };
  return types[path.extname(file)] ?? 'application/octet-stream';
}
