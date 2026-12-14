// Starts a new tool's page: writes src/tools/<group>/<id>/page.tsx, a
// standard page for a tool the offlane-core package already has. A tool's
// manifest, options, handler and launch are the core's, made there with its
// own `npm run new-tool`; once a core release with it is installed here,
// this gives it its page.
//
//   npm run new-tool -- <group> <id>
//
// For a card image on Home, add a banner.source.jpg beside the page and run
// `npm run banners` to make banner.webp from it; the app finds it there.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [group, id] = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith('--'));

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

if (!group || !id) fail('Usage: npm run new-tool -- <group> <id>');
if (
  !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(group) ||
  !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)
) {
  fail('A group and an id are lowercase words joined by hyphens.');
}
const core = path.join('node_modules', 'offlane-core', 'tools', group, id);
const manifestFile = path.join(core, 'manifest.ts');
if (!existsSync(manifestFile)) {
  fail(
    `The installed offlane-core has no tool ${group}/${id}. Make it in the core first, then install a release that has it.`,
  );
}
const name = /\bname: '((?:[^'\\]|\\.)*)'/.exec(
  readFileSync(manifestFile, 'utf8'),
)?.[1];
if (!name) fail(`${manifestFile} gives no name.`);
if (!existsSync(path.join(core, 'options.ts'))) {
  fail(`${core} has no options.ts: a standard page needs its options.`);
}

const dir = path.join('src/tools', group, id);
const page = path.join(dir, 'page.tsx');
mkdirSync(dir, { recursive: true });

// Every new source file says its licence; older files gain the line over time.
// REUSE-IgnoreStart
const spdx = '// SPDX-License-Identifier: GPL-3.0-or-later\n';
// REUSE-IgnoreEnd
// Made only if it isn't there, in one step, so a page that appears
// meanwhile is never written over.
try {
  writeFileSync(
    page,
    `${spdx}import { options } from 'offlane-core/tools/${group}/${id}/options';
import { dropFiles, standardTool } from '../../ui';

export default standardTool({
  input: dropFiles(),
  options,
  action: '${name}',
});
`,
    { flag: 'wx' },
  );
} catch (error) {
  if (error.code === 'EEXIST') fail(`${page} already exists.`);
  throw error;
}

console.log(
  `Wrote ${page}. It shows up in the sidebar, Home and search once the app reloads.`,
);
