// SPDX-License-Identifier: GPL-3.0-or-later
// Fails when the pointing-hand cursor is used anywhere in the app's code
// but on something that opens a web page.
//
// On the Mac, buttons, rows, cards and checkboxes show the arrow; only a
// link to a web page shows the pointing hand. A page made with web tools
// drifts towards the pointer everywhere, so this check holds the line:
// any `cursor-pointer` class or `cursor: pointer` style fails it, unless
// the same line, or the comment just above it, says the element "opens a
// web page". That comment is how a reader learns why the pointer is
// there, so the check asks for it rather than for a marker of its own.
//
// A link shows the pointing hand without any class: Chromium's own
// stylesheet gives it to every link, and a link's insides inherit it. So
// each window's page stylesheet has one base rule that gives a link inside
// the app the arrow (LINK_ARROW below), and the check fails when one of
// them lacks it, or when a window's page isn't listed in PAGES.
//
//   node scripts/ci/no-pointer-cursor.mjs [folder ...]
//
// With no folder it reads `src`, and checks the page stylesheets under the
// folder it is run from. With folders it only reads those. `npm run lint`
// runs it. Runs with Node alone: it imports nothing outside Node.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The pointer as a Tailwind class (with any variant before it) or as a
 *  style, in CSS or in a style object. */
const POINTER = /\bcursor-pointer\b|\bcursor['"]?\s*:\s*['"]?pointer\b/;

/** What a comment says to allow the pointer on the line it is about. */
const ALLOWED = /opens a web page/i;

/** A line that is only a comment, or a line inside a block comment. */
const COMMENT = /^\s*(\/\/|\/\*|\*|\{\s*\/\*)/;

/** Files that hold class names or styles. */
const READ = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
]);

/** Folders never read: what is built or installed, not written here. */
const SKIPPED = new Set(['node_modules', '.webpack', 'out']);

/**
 * The 1-based numbers of the lines in `text` that use the pointer without
 * saying they open a web page. A line is let through when it says so
 * itself, or when the run of comment lines just above it does.
 */
export function pointerLines(text) {
  const lines = text.split(/\r?\n/);
  const found = [];
  lines.forEach((line, index) => {
    if (!POINTER.test(line) || ALLOWED.test(line)) return;
    for (
      let above = index - 1;
      above >= 0 && COMMENT.test(lines[above]);
      above--
    ) {
      if (ALLOWED.test(lines[above])) return;
    }
    found.push(index + 1);
  });
  return found;
}

/** Every file under `folder` this check reads, in a steady order. */
function filesUnder(folder) {
  const files = [];
  const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const where = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) files.push(...filesUnder(where));
    } else if (entry.isFile() && READ.has(path.extname(entry.name))) {
      files.push(where);
    }
  }
  return files;
}

/**
 * Each window's page and the stylesheet it loads, from the folder the app
 * is in. A new window's page must be added here, so its links are checked.
 */
export const PAGES = [
  { page: 'src/renderer/index.html', stylesheet: 'src/renderer/index.css' },
  {
    page: 'src/renderer/launcher/index.html',
    stylesheet: 'src/renderer/launcher/launcher.css',
  },
  {
    page: 'src/renderer/pad/index.html',
    stylesheet: 'src/renderer/pad/pad.css',
  },
];

/** The rule's selector, without spaces and with single quotes: every link
 *  but one to a web page or an email. */
const LINK_ARROW =
  "a:any-link:not([href^='http:']):not([href^='https:']):not([href^='mailto:'])";

/** Text without spaces, and with double quotes made single, so that how the
 *  formatter lays a selector out doesn't matter. */
function squeeze(text) {
  return text.replace(/\s+/g, '').replaceAll('"', "'");
}

/**
 * Whether a stylesheet gives in-app links the arrow: the LINK_ARROW rule,
 * directly inside `@layer base` (so a class on a link still wins), with
 * `cursor: default` as its last cursor. Commented-out rules don't count.
 */
export function hasLinkArrow(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // The blocks the reader is in, outermost first: each one's header and
  // where its inside starts.
  const open = [];
  // Where the text that could be the next block's header starts: after the
  // last statement, declaration or block.
  let start = 0;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === '{') {
      const header = text.slice(start, at).trim().replace(/\s+/g, ' ');
      open.push({ header, inside: at + 1 });
      start = at + 1;
    } else if (char === '}') {
      const block = open.pop();
      const inBase = open.length === 1 && open[0].header === '@layer base';
      if (block && inBase && squeeze(block.header) === LINK_ARROW) {
        const cursors = text
          .slice(block.inside, at)
          .split(';')
          .map((each) => squeeze(each).toLowerCase())
          .filter((each) => each.startsWith('cursor:'));
        if (cursors.at(-1) === 'cursor:default') return true;
      }
      start = at + 1;
    } else if (char === ';') {
      start = at + 1;
    }
  }
  return false;
}

/** Every `index.html` under `folder`: each is a window's page. */
function pagesUnder(folder) {
  if (!existsSync(folder)) return [];
  const pages = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const where = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) pages.push(...pagesUnder(where));
    } else if (entry.isFile() && entry.name === 'index.html') {
      pages.push(where);
    }
  }
  return pages.sort();
}

/**
 * What is wrong with the page stylesheets of the app in `root`: each one in
 * PAGES that is missing or lacks the rule, and each page under
 * `src/renderer` that PAGES doesn't list. Empty when all is well.
 */
export function missingLinkArrows(root, pages = PAGES) {
  const found = [];
  for (const { stylesheet } of pages) {
    const file = path.join(root, stylesheet);
    if (!existsSync(file)) {
      found.push(`${stylesheet}: not found`);
    } else if (!hasLinkArrow(readFileSync(file, 'utf8'))) {
      found.push(`${stylesheet}: lacks the rule for in-app links`);
    }
  }
  const listed = new Set(pages.map(({ page }) => path.join(root, page)));
  for (const page of pagesUnder(path.join(root, 'src', 'renderer'))) {
    if (!listed.has(page)) {
      found.push(`${path.relative(root, page)}: not listed in the check`);
    }
  }
  return found;
}

/** `file:line` for each pointer found under the folders. */
export function findPointers(folders) {
  const found = [];
  for (const folder of folders) {
    for (const file of filesUnder(folder)) {
      for (const line of pointerLines(readFileSync(file, 'utf8'))) {
        found.push(`${file}:${line}`);
      }
    }
  }
  return found;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const folders = process.argv.slice(2);
  let failed = false;
  const found = findPointers(folders.length > 0 ? folders : ['src']);
  if (found.length > 0) {
    console.error(
      'The pointing-hand cursor is only for something that opens a web page. ' +
        'Remove it here, or say in a comment that the element opens a web page:',
    );
    for (const each of found) console.error(`  ${each}`);
    failed = true;
  }
  const missing = folders.length > 0 ? [] : missingLinkArrows(process.cwd());
  if (missing.length > 0) {
    console.error(
      "Each window's page stylesheet needs, in `@layer base`, a rule giving " +
        `in-app links the arrow: ${LINK_ARROW} { cursor: default; }`,
    );
    for (const each of missing) console.error(`  ${each}`);
    failed = true;
  }
  if (failed) process.exit(1);
}
