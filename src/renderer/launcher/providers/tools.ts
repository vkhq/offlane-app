import type { ExternalToolId } from '../../../shared/externalTools';
import { ITEM_ACTIONS } from '../../../shared/launcher/commands';
import { listsTool } from '../../../shared/launcher/fileTools';
import {
  FINDER_REFUSED_ID,
  type FinderContext,
  finderItemId,
} from '../../../shared/launcher/finder';
import { rank } from '../../../shared/launcher/rank';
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
          description: manifest.description,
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
 * The tools to list: those that are ready (`ready`), except one that waits
 * for a program the person installs (Download Video, on yt-dlp) until it is
 * turned on. A tool that isn't ready is listed only while its alias is
 * typed whole (`named`), so the alias still opens its page.
 */
export function listedToolItems(
  enabledExternal: readonly ExternalToolId[],
  ready: ReadonlySet<string>,
  named: (itemId: string) => boolean = () => false,
): LauncherItem[] {
  return listed(enabledExternal, ready, named).map(({ item }) => item);
}

/**
 * The tools the app pins (`featured`), by name, of those that are ready:
 * what the launcher suggests before anything is typed, where apps and use
 * leave room.
 */
export function featuredToolItems(
  enabledExternal: readonly ExternalToolId[],
  ready: ReadonlySet<string>,
): LauncherItem[] {
  return listed(enabledExternal, ready)
    .filter(({ manifest }) => manifest.featured)
    .map(({ item }) => item)
    .sort((a, b) => a.title.localeCompare(b.title));
}

const listed = (
  enabledExternal: readonly ExternalToolId[],
  ready: ReadonlySet<string>,
  named: (itemId: string) => boolean = () => false,
) =>
  entries.filter(({ item, manifest }) =>
    listsTool(manifest, ready, enabledExternal, named(item.id)),
  );

/**
 * The rows for the files attached from Finder: the tools that take them,
 * best first, or those whose name matches what is typed. Or, if macOS
 * refused, the one row that helps.
 */
export function finderItems(
  finder: FinderContext | null,
  query: string,
): LauncherItem[] {
  if (!finder) return [];
  if (finder === 'refused') {
    return query.trim()
      ? []
      : [
          {
            id: FINDER_REFUSED_ID,
            source: 'context',
            title: 'Allow Offlane to see Finder’s selection',
            actions: [...ITEM_ACTIONS.context],
          },
        ];
  }
  const rows = finder.tools.flatMap((toolId): LauncherItem[] => {
    const entry = toolEntries.get(`tool:${toolId}`);
    if (!entry) return [];
    const { title, subtitle, keywords, description } = entry.item;
    return [
      {
        id: finderItemId(toolId),
        source: 'context',
        title,
        subtitle,
        keywords,
        description,
        actions: [...ITEM_ACTIONS.context],
      },
    ];
  });
  return query.trim() ? rank(query, rows, undefined, rows.length) : rows;
}
