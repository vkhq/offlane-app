// SPDX-License-Identifier: GPL-3.0-or-later
import type { CatalogEntry } from 'offlane-core/shared';

// Tools whose page is the app's alone, as the core runs them through
// methods of their own rather than as jobs: listed with the catalogue's,
// in their group, until the catalogue has one of the same id, which then
// takes its place. Pure, so the tests run it as the pages do.

/** The app's own tools. */
export const APP_TOOLS: readonly CatalogEntry[] = [
  {
    group: 'video',
    manifest: {
      id: 'record-screen',
      name: 'Record Screen',
      description:
        'Record an area, a window or the whole screen, with sound if you like.',
      icon: 'CircleDot',
      keywords: [
        'screen recording',
        'screen recorder',
        'record screen',
        'screencast',
        'capture video',
        'record window',
        'record area',
        'camera bubble',
        'demo',
      ],
    },
  },
];

/** The app's tools the catalogue doesn't have yet. */
export const appToolsMissing = (
  catalog: readonly CatalogEntry[],
): CatalogEntry[] =>
  APP_TOOLS.filter(
    ({ manifest }) =>
      !catalog.some((entry) => entry.manifest.id === manifest.id),
  );

/** The catalogue, with the app's own tools it lacks after its own. */
export const withAppTools = (
  catalog: readonly CatalogEntry[],
): CatalogEntry[] => [...catalog, ...appToolsMissing(catalog)];

/**
 * The catalogue's groups whose pages the app doesn't have yet: their tools
 * aren't listed anywhere the app lists tools (the sidebar, Home, search,
 * the launcher's tool rows, AI apps' choices), as none of them could be
 * opened. Taken off once their pages are here.
 */
export const GROUPS_TO_COME: readonly string[] = ['documents'];

/** The catalogue without the groups whose pages are still to come. */
export const offeredCatalog = (
  catalog: readonly CatalogEntry[],
): CatalogEntry[] =>
  catalog.filter(({ group }) => !GROUPS_TO_COME.includes(group));

/** The catalogue's groups, without those still to come. */
export const offeredGroups = <Group extends { id: string }>(
  groups: readonly Group[],
): Group[] => groups.filter(({ id }) => !GROUPS_TO_COME.includes(id));
