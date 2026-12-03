// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  type CatalogEntry,
  catalog,
  groups,
  type ToolGroupInfo,
} from 'offlane-core/shared';
import type { AppIcon } from '../../renderer/components/icons';
import {
  folderOfKey,
  groupsWithIcons,
  toolsFromCatalog,
} from '../../renderer/tools/fromCatalog';
import { iconNamed } from '../../renderer/tools/icons';

const toolsDir = path.join(import.meta.dirname, '../../tools');
const packageTools = path.join(
  import.meta.dirname,
  '../../../node_modules/offlane-core/tools',
);

/** Each tool folder here holding `file`, as `<group>/<id>`. */
const foldersWith = (file: string) =>
  readdirSync(toolsDir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.split(path.sep).length === 3)
    .filter((name) => path.basename(name) === file)
    .map((name) => path.dirname(name).split(path.sep).join('/'))
    .sort();

const catalogFolders = catalog
  .map(({ group, manifest }) => `${group}/${manifest.id}`)
  .sort();

describe('the tool catalogue and the app’s tool folders', () => {
  test('every tool in the catalogue has a page, and every page a tool', () => {
    assert.ok(catalogFolders.length > 30);
    assert.deepEqual(foldersWith('page.tsx'), catalogFolders);
  });

  test('a banner sits only beside a tool’s page', () => {
    const banners = foldersWith('banner.webp');
    assert.ok(banners.length > 0);
    for (const folder of banners) assert.ok(catalogFolders.includes(folder));
  });

  test('the app has a drawing for every icon the catalogue names', () => {
    const names = [
      ...catalog.map(({ manifest }) => manifest.icon),
      ...groups.map((group) => group.icon),
    ];
    assert.deepEqual(
      names.filter((name) => !iconNamed(name)),
      [],
    );
  });

  test('no icon is found by a name that isn’t one', () => {
    assert.equal(iconNamed('toString'), undefined);
    assert.equal(iconNamed('constructor'), undefined);
    assert.equal(iconNamed(''), undefined);
  });

  test('manifests and options come only from the package', () => {
    assert.deepEqual(foldersWith('manifest.ts'), []);
    assert.deepEqual(foldersWith('options.ts'), []);
  });

  test('main’s handlers and launches are the package’s tools’ own', () => {
    // Main still runs the app's handlers and launches, which must be those
    // of the same tools as the core's, until main runs the core's.
    for (const file of ['handler.ts', 'launch.ts']) {
      const here = foldersWith(file);
      assert.ok(here.length > 0, file);
      assert.deepEqual(
        here,
        catalogFolders.filter((folder) =>
          existsSync(path.join(packageTools, folder, file)),
        ),
        file,
      );
    }
  });
});

describe('joining the catalogue with the app’s pictures and pages', () => {
  const drawn = (() => null) as unknown as AppIcon;
  const fallback = (() => null) as unknown as AppIcon;
  const twoGroups: ToolGroupInfo[] = [
    { id: 'video', name: 'Video', icon: 'Video' },
    { id: 'pdf', name: 'PDF', icon: 'Nothing' },
  ];
  const entry = (group: string, id: string, icon = 'Video'): CatalogEntry => ({
    group,
    manifest: { id, name: id, description: '', icon },
  });
  const pictures = {
    icon: (name: string) => (name === 'Video' ? drawn : undefined),
    fallbackIcon: fallback,
  };

  test('a tool is listed with its icon drawn, its banner and its group', () => {
    const { tools, problems } = toolsFromCatalog(
      [entry('video', 'trim-video')],
      twoGroups,
      {
        ...pictures,
        banners: new Map([['video/trim-video', '/banner.webp']]),
        pages: ['video/trim-video'],
      },
    );
    assert.deepEqual(problems, []);
    assert.equal(tools.length, 1);
    assert.equal(tools[0].icon, drawn);
    assert.equal(tools[0].banner, '/banner.webp');
    assert.equal(tools[0].group, 'video');
    assert.equal(
      'banner' in
        toolsFromCatalog([entry('video', 'a')], twoGroups, pictures).tools[0],
      false,
    );
  });

  test('a tool in a group the catalogue doesn’t list is left out', () => {
    const { tools, problems } = toolsFromCatalog(
      [entry('music', 'loop')],
      twoGroups,
      pictures,
    );
    assert.deepEqual(tools, []);
    assert.match(problems[0], /music\/loop is left out/);
  });

  test('a second tool with the same id is left out', () => {
    const { tools, problems } = toolsFromCatalog(
      [entry('video', 'same'), entry('pdf', 'same')],
      twoGroups,
      pictures,
    );
    assert.deepEqual(
      tools.map(({ group }) => group),
      ['video'],
    );
    assert.match(problems[0], /already has a tool "same"/);
  });

  test('with pages given, a tool without one is left out', () => {
    const { tools, problems } = toolsFromCatalog(
      [entry('video', 'trim-video'), entry('video', 'no-page')],
      twoGroups,
      { ...pictures, pages: ['video/trim-video'] },
    );
    assert.deepEqual(
      tools.map(({ id }) => id),
      ['trim-video'],
    );
    assert.deepEqual(problems, [
      'Tool video/no-page is left out: it has no page.tsx.',
    ]);
  });

  test('a page with no tool in the catalogue is named', () => {
    const { tools, problems } = toolsFromCatalog([], twoGroups, {
      ...pictures,
      pages: ['video/stray'],
    });
    assert.deepEqual(tools, []);
    assert.deepEqual(problems, [
      'The page in video/stray has no tool in the catalogue.',
    ]);
  });

  test('an icon the app can’t draw falls back, and says so', () => {
    const { tools, problems } = toolsFromCatalog(
      [entry('video', 'odd', 'Nothing')],
      twoGroups,
      pictures,
    );
    assert.equal(tools[0].icon, fallback);
    assert.match(problems[0], /no drawing for its icon "Nothing"/);
    assert.deepEqual(
      groupsWithIcons(twoGroups, pictures).map(({ icon }) => icon),
      [drawn, fallback],
    );
  });

  test('a require.context key names its tool’s folder', () => {
    assert.equal(
      folderOfKey('./video/trim-video/page.tsx'),
      'video/trim-video',
    );
    assert.equal(folderOfKey('./pdf/sign-pdf/banner.webp'), 'pdf/sign-pdf');
  });
});
