import type { ExternalToolId } from '../../../shared/externalTools';
import { ITEM_ACTIONS } from '../../../shared/launcher/commands';
import type { LauncherItem } from '../../../shared/launcher/types';
import { groups } from '../../../tools/groups';
import type { ToolManifest } from '../../toolkit/types';

// Offlane's tools, as launcher items. Found the way the main window finds
// them (discover() in src/renderer/tools/index.ts), but from their
// manifests alone: importing that module would also bundle every tool's
// page into the launcher.
const manifests = require.context(
  '../../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/manifest\.ts$/,
);

/** A tool as the launcher lists it: its item and its manifest (for icons). */
export interface ToolEntry {
  item: LauncherItem;
  manifest: ToolManifest;
  /** Its group's id (src/tools/groups.ts), e.g. "video". */
  group: string;
}

/**
 * The tools whose folders are well formed, with the same checks as the
 * main window: the id is its folder's name, and its group is a known one.
 * One that fails is left out with an error in the console.
 */
function discover(): ToolEntry[] {
  const found: ToolEntry[] = [];
  for (const key of manifests.keys()) {
    const [, groupId, folder] = key.split('/');
    const problem = (message: string) =>
      console.error(`Tool ${key.slice(2)} is left out: ${message}`);
    const manifest = manifests<{ default?: ToolManifest }>(key).default;
    const group = groups.find((known) => known.id === groupId);
    if (!manifest) {
      problem('its manifest has no default export (see defineTool).');
    } else if (manifest.id !== folder) {
      problem(`its id "${manifest.id}" should be its folder's name.`);
    } else if (!group) {
      problem(`"${groupId}" is not a group listed in src/tools/groups.ts.`);
    } else if (found.some((other) => other.manifest.id === manifest.id)) {
      problem(`another group already has a tool "${manifest.id}".`);
    } else {
      found.push({
        item: {
          id: `tool:${manifest.id}`,
          source: 'tool',
          title: manifest.name,
          subtitle: group.name,
          keywords: manifest.keywords,
          actions: [...ITEM_ACTIONS.tool],
        },
        manifest,
        group: group.id,
      });
    }
  }
  return found;
}

const entries = discover();

/** Each tool by its item id: its manifest (for its icon) and group. */
export const toolEntries = new Map(
  entries.map((entry) => [entry.item.id, entry]),
);

/**
 * The tools to list: all of them, except one that waits for a program the
 * person installs (Download Video, on yt-dlp) until it is turned on.
 */
export function listedToolItems(
  enabledExternal: readonly ExternalToolId[],
): LauncherItem[] {
  return listed(enabledExternal).map(({ item }) => item);
}

/**
 * The tools the app pins (`featured`), by name: what the launcher suggests
 * before anything is typed, until it has seen something used.
 */
export function featuredToolItems(
  enabledExternal: readonly ExternalToolId[],
): LauncherItem[] {
  return listed(enabledExternal)
    .filter(({ manifest }) => manifest.featured)
    .map(({ item }) => item)
    .sort((a, b) => a.title.localeCompare(b.title));
}

const listed = (enabledExternal: readonly ExternalToolId[]) =>
  entries.filter(
    ({ manifest }) =>
      !manifest.enabledBy || enabledExternal.includes(manifest.enabledBy),
  );
