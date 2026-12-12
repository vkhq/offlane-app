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
//   node scripts/ci/no-pointer-cursor.mjs [folder ...]
//
// With no folder it reads `src`. `npm run lint` runs it. Runs with Node
// alone: it imports nothing outside Node.
import { readFileSync, readdirSync } from 'node:fs';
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
  const found = findPointers(folders.length > 0 ? folders : ['src']);
  if (found.length > 0) {
    console.error(
      'The pointing-hand cursor is only for something that opens a web page. ' +
        'Remove it here, or say in a comment that the element opens a web page:',
    );
    for (const each of found) console.error(`  ${each}`);
    process.exit(1);
  }
}
