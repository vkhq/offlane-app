// The launcher's real items for ranking tests: every tool, from the core's
// catalogue as the launcher lists them, and the app commands. Not a test
// itself.
import { catalog } from 'offlane-core/shared';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

export const toolItems: LauncherItem[] = catalog.map(({ manifest }) => ({
  id: `tool:${manifest.id}`,
  source: 'tool',
  title: manifest.name,
  keywords: manifest.keywords,
  description: manifest.description,
  actions: ['open'],
}));

// As the launcher lists them: not one reached by a key alone.
export const commandItems: LauncherItem[] = APP_COMMANDS.filter(
  (command) => !('unlisted' in command),
).map((command) => ({
  id: command.id,
  source: 'command',
  title: command.title,
  keywords: [...command.keywords],
  actions: ['run'],
}));

export const allItems = [...toolItems, ...commandItems];

/** A few apps every Mac has, as main lists them, so the ranking cases can
 *  check that a tool's everyday words never put it above an app that is
 *  named so. */
export const appItems: LauncherItem[] = [
  'Mail',
  'Notes',
  'Music',
  'Photos',
  'System Settings',
  'QuickTime Player',
  'Preview',
].map((name) => ({
  id: `app:/System/Applications/${name}.app`,
  source: 'app',
  title: name,
  actions: ['open'],
}));
