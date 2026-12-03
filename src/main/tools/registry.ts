import type { HelperNeed } from 'offlane-core/shared/helper/reasons';
import type {
  ToolInfo,
  ToolReadiness,
} from 'offlane-core/shared/launcher/fileTools';
import type { Launch } from 'offlane-core/shared/launcher/launch';
import type { ToolkitId } from 'offlane-core/shared/toolkits';
import type { Options } from 'offlane-core/shared/tools';
import { catalog } from 'offlane-core/shared';
import type { ToolHandler } from './queue';

// A tool with a back end has a handler.ts in its folder,
// src/tools/<group>/<id>/handler.ts, found here by the bundler.
const modules = require.context(
  '../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/handler\.ts$/,
);

/** Every tool's options, by tool id, whether it has a back end yet or not:
 *  its page may hold what was typed in them all the same. They come from
 *  the core's tool catalogue, as each tool's manifest does below. */
export function loadOptions(): Map<string, Options> {
  const all = new Map<string, Options>();
  for (const { manifest, options } of catalog) {
    if (options) all.set(manifest.id, options);
  }
  return all;
}

/**
 * Every tool's handler, by tool id (its folder's name). One without a default
 * export is left out with an error, so it never stops the others.
 */
export function loadHandlers(): Map<string, ToolHandler> {
  const handlers = new Map<string, ToolHandler>();
  for (const key of modules.keys()) {
    const id = key.split('/')[2];
    const handler = modules<{ default?: ToolHandler }>(key).default;
    if (handler) handlers.set(id, handler);
    else console.error(`Tool ${id} has a handler.ts with no default export.`);
  }
  return handlers;
}

// How a tool behaves when the launcher holds files for it, in its
// launch.ts beside its options: pure, so main loads it as it is.
const launchModules = require.context(
  '../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/launch\.ts$/,
);

/**
 * Every tool's launch, by tool id (its folder's name). One without a
 * default export is left out with an error; a tool without one is an
 * editor, which opens.
 */
export function loadLaunches(): Map<string, Launch> {
  const launches = new Map<string, Launch>();
  for (const key of launchModules.keys()) {
    const id = key.split('/')[2];
    const launch = launchModules<{ default?: Launch }>(key).default;
    if (launch) launches.set(id, launch);
    else console.error(`Tool ${id} has a launch.ts with no default export.`);
  }
  return launches;
}

// Each tool's manifest, from the core's tool catalogue. A manifest there
// is plain data, with no icon or picture, so main reads it as it is; the
// catalogue's build has already refused an unknown toolkit, need or kind.

/** The toolkits each tool requires, by tool id. */
export function loadRequirements(): Map<string, readonly ToolkitId[]> {
  return new Map(
    catalog.map(({ manifest }) => [manifest.id, manifest.requires ?? []]),
  );
}

/** What each tool needs of macOS, by tool id: only those that need
 *  anything. */
export function loadNeeds(): Map<string, readonly HelperNeed[]> {
  return new Map(
    catalog.flatMap(({ manifest: { id, needs } }) =>
      needs?.length ? [[id, needs] as const] : [],
    ),
  );
}

/** Every tool's name, by tool id. */
export function loadNames(): Map<string, string> {
  return new Map(catalog.map(({ manifest }) => [manifest.id, manifest.name]));
}

/** The group each tool's folder is in ("video", "pdf"…), by tool id. */
export function loadGroups(): Map<string, string> {
  return new Map(catalog.map(({ group, manifest }) => [manifest.id, group]));
}

/** Every tool, with the program it waits for if it waits for one. */
export function loadReadiness(): ToolReadiness[] {
  return catalog.map(({ manifest: { id, enabledBy } }) => ({
    id,
    ...(enabledBy && { enabledBy }),
  }));
}

/** The tools that take files, with their names and the kinds each accepts,
 *  by tool id. */
export function loadAccepts(): Map<string, ToolInfo> {
  const tools = new Map<string, ToolInfo>();
  for (const { manifest } of catalog) {
    if (!manifest.accepts?.length) continue;
    tools.set(manifest.id, {
      id: manifest.id,
      name: manifest.name,
      accepts: manifest.accepts,
      ...(manifest.oneFile && { oneFile: true }),
      ...(manifest.enabledBy && { enabledBy: manifest.enabledBy }),
    });
  }
  return tools;
}
