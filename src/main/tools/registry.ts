import type { ExternalToolId } from '../../shared/externalTools';
import type { FileKind } from '../../shared/fileKinds';
import { type HelperNeed, isHelperNeed } from '../../shared/helper/reasons';
import type { ToolInfo, ToolReadiness } from '../../shared/launcher/fileTools';
import type { Launch } from '../../shared/launcher/launch';
import { isToolkitId, type ToolkitId } from '../../shared/toolkits';
import type { Options } from '../../shared/tools';
import type { ToolHandler } from './queue';

// A tool with a back end has a handler.ts in its folder,
// src/tools/<group>/<id>/handler.ts, found here by the bundler.
const modules = require.context(
  '../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/handler\.ts$/,
);

const optionModules = require.context(
  '../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/options\.ts$/,
);

/** Every tool's options, by tool id, whether it has a back end yet or not:
 *  its page may hold what was typed in them all the same. */
export function loadOptions(): Map<string, Options> {
  const all = new Map<string, Options>();
  for (const key of optionModules.keys()) {
    const { options } = optionModules<{ options?: Options }>(key);
    if (options) all.set(key.split('/')[2], options);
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

// Each tool's manifest, reduced for the main build to what main needs of it
// (scripts/webpack/manifest-requires-loader.cjs).
const manifests = require.context(
  '../../tools',
  true,
  /^\.\/[^/]+\/[^/]+\/manifest\.ts$/,
);

/** The toolkits each tool requires, by tool id. An unknown toolkit id
 *  stops the app in development, so a typo never leaves a tool unchecked. */
export function loadRequirements(): Map<string, readonly ToolkitId[]> {
  const requirements = new Map<string, readonly ToolkitId[]>();
  for (const key of manifests.keys()) {
    const manifest = manifests<{
      default?: { id?: string; requires?: string[] };
    }>(key).default;
    if (!manifest?.id) continue;
    const requires = manifest.requires ?? [];
    const unknown = requires.filter((id) => !isToolkitId(id));
    if (unknown.length > 0) {
      throw new Error(
        `Tool ${manifest.id} requires unknown toolkits: ${unknown.join(', ')}`,
      );
    }
    requirements.set(manifest.id, requires as ToolkitId[]);
  }
  return requirements;
}

/** What each tool needs of macOS, by tool id: only those that need
 *  anything. An unknown need stops the app in development. */
export function loadNeeds(): Map<string, readonly HelperNeed[]> {
  const needs = new Map<string, readonly HelperNeed[]>();
  for (const key of manifests.keys()) {
    const manifest = manifests<{
      default?: { id?: string; needs?: string[] };
    }>(key).default;
    if (!manifest?.id || !manifest.needs?.length) continue;
    const unknown = manifest.needs.filter((need) => !isHelperNeed(need));
    if (unknown.length > 0) {
      throw new Error(
        `Tool ${manifest.id} needs unknown things: ${unknown.join(', ')}`,
      );
    }
    needs.set(manifest.id, manifest.needs as HelperNeed[]);
  }
  return needs;
}

/** Every tool's name, by tool id. */
export function loadNames(): Map<string, string> {
  const names = new Map<string, string>();
  for (const key of manifests.keys()) {
    const manifest = manifests<{ default?: { id?: string; name?: string } }>(
      key,
    ).default;
    if (manifest?.id && manifest.name) names.set(manifest.id, manifest.name);
  }
  return names;
}

/** The group each tool's folder is in ("video", "pdf"…), by tool id. */
export function loadGroups(): Map<string, string> {
  const groups = new Map<string, string>();
  for (const key of manifests.keys()) {
    const manifest = manifests<{ default?: { id?: string } }>(key).default;
    if (manifest?.id) groups.set(manifest.id, key.split('/')[1]);
  }
  return groups;
}

/** Every tool, with the program it waits for if it waits for one. */
export function loadReadiness(): ToolReadiness[] {
  const tools: ToolReadiness[] = [];
  for (const key of manifests.keys()) {
    const manifest = manifests<{
      default?: { id?: string; enabledBy?: string };
    }>(key).default;
    if (!manifest?.id) continue;
    tools.push({
      id: manifest.id,
      ...(manifest.enabledBy && {
        enabledBy: manifest.enabledBy as ExternalToolId,
      }),
    });
  }
  return tools;
}

const kinds: readonly string[] = [
  'video',
  'audio',
  'image',
  'pdf',
  'file',
] satisfies FileKind[];

/** The tools that take files, with their names and the kinds each accepts,
 *  by tool id. An unknown kind stops the app in development. */
export function loadAccepts(): Map<string, ToolInfo> {
  const tools = new Map<string, ToolInfo>();
  for (const key of manifests.keys()) {
    const manifest = manifests<{
      default?: {
        id?: string;
        name?: string;
        accepts?: string[];
        enabledBy?: string;
        oneFile?: boolean;
      };
    }>(key).default;
    if (!manifest?.id || !manifest.name || !manifest.accepts?.length) continue;
    const unknown = manifest.accepts.filter((kind) => !kinds.includes(kind));
    if (unknown.length > 0) {
      throw new Error(
        `Tool ${manifest.id} accepts unknown kinds: ${unknown.join(', ')}`,
      );
    }
    tools.set(manifest.id, {
      id: manifest.id,
      name: manifest.name,
      accepts: manifest.accepts as FileKind[],
      ...(manifest.oneFile && { oneFile: true }),
      ...(manifest.enabledBy && {
        enabledBy: manifest.enabledBy as ExternalToolId,
      }),
    });
  }
  return tools;
}
