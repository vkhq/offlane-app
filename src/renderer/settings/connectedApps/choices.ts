// What Settings › Connected Apps offers and says, worked out from the
// catalogue and the table of which tools AI apps may run. Pure, so it is
// tested without a page.
import type { CatalogEntry, groups as toolGroups } from 'offlane-core/shared';
import { exposureOf, grantable } from 'offlane-core/shared/core/exposure';
import type {
  ActivityEntry,
  ConnectedApp,
} from '../../../shared/connectedApps';

/** A tool the person may tick for an AI app. */
export type ToolChoice = {
  id: string;
  name: string;
  /** What ticking it allows, in one line. */
  line: string;
  /** Ticked for a new app. */
  ticked: boolean;
};

export type ToolChoiceGroup = { id: string; name: string; tools: ToolChoice[] };

/**
 * What the tools that are off for a new app allow, said plainly, as each
 * does more than read files and save new ones.
 */
const offLines: Readonly<Record<string, string>> = {
  'batch-rename':
    'Renames your files in its folders, rather than making new ones.',
  'download-video':
    'Downloads from links on the internet, with the yt-dlp you installed.',
  'sign-pdf':
    'Fills in forms and places ticks. Never with your saved signatures.',
};

/** What a tool allows: its own words, or, for one that is off at first,
 *  what more it does. */
function lineOf(entry: CatalogEntry): string {
  const { id, description } = entry.manifest;
  if (exposureOf(id).exposure === 'off' && Object.hasOwn(offLines, id)) {
    return offLines[id];
  }
  return description;
}

/**
 * The tools an AI app may be given, by group in the app's order, each
 * group's in alphabetical order. A tool no AI app may run is left out; one
 * that does more than read files and save new ones starts unticked.
 */
export function toolChoices(
  catalog: readonly CatalogEntry[],
  groups: typeof toolGroups,
): ToolChoiceGroup[] {
  return groups
    .map((group) => ({
      id: group.id,
      name: group.name,
      tools: catalog
        .filter(
          (entry) => entry.group === group.id && grantable(entry.manifest.id),
        )
        .map((entry) => ({
          id: entry.manifest.id,
          name: entry.manifest.name,
          line: lineOf(entry),
          ticked: exposureOf(entry.manifest.id).exposure === 'on',
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.tools.length > 0);
}

/** The tools no AI app is ever given, by name, for the line that says so. */
export function neverOffered(catalog: readonly CatalogEntry[]): string[] {
  return catalog
    .filter((entry) => !grantable(entry.manifest.id))
    .map((entry) => entry.manifest.name)
    .sort((a, b) => a.localeCompare(b));
}

/** The ids of the tools ticked for a new app. */
export const tickedTools = (groups: readonly ToolChoiceGroup[]): string[] =>
  groups.flatMap((group) =>
    group.tools.filter((tool) => tool.ticked).map((tool) => tool.id),
  );

/** "A, B and C". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The apps Settings lists: those that still hold, oldest first. */
export const shownApps = (apps: readonly ConnectedApp[]): ConnectedApp[] =>
  apps.filter((app) => app.revokedAt === null);

/** Whether two times fall on the same day where the person is. */
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * A time as Settings says it: "10:42" today, "Yesterday, 10:42", or the
 * date ("20 Nov, 10:42"). `locale` is the person's own unless a test gives
 * one.
 */
export function whenWords(when: number, now = Date.now(), locale?: string) {
  const at = new Date(when);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const time = at.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (sameDay(at, today)) return time;
  if (sameDay(at, yesterday)) return `Yesterday, ${time}`;
  const day = at.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  });
  return `${day}, ${time}`;
}

/** When an app last connected, as its row says it. */
export const lastUsedWords = (
  app: Pick<ConnectedApp, 'lastUsedAt'>,
  now = Date.now(),
  locale?: string,
): string =>
  app.lastUsedAt === null
    ? 'Not used yet'
    : `Last used ${whenWords(app.lastUsedAt, now, locale)}`;

/** What one thing an AI app did reads as: "Ran Compress Video". */
export function activityWords(
  entry: Pick<ActivityEntry, 'method' | 'tool'>,
  toolName: (id: string) => string | undefined,
): string {
  switch (entry.method) {
    case 'tools.run':
      return `Ran ${(entry.tool && toolName(entry.tool)) ?? 'a tool'}`;
    case 'jobs.cancel':
      return 'Stopped a job';
    case 'dl.enqueue':
      return 'Downloaded a link';
    case 'dl.probe':
      return 'Looked up a link';
    default:
      return entry.method;
  }
}

/** The files an entry names, as one line: "a.mov, b.mov and 3 more". */
export function filesWords(
  entry: Pick<ActivityEntry, 'files' | 'moreFiles'>,
): string {
  const named = entry.files.filter((file) => file !== '');
  if (entry.moreFiles > 0) {
    return `${named.join(', ')} and ${entry.moreFiles} more`;
  }
  return listWords(named);
}

/** How an entry ended, when it didn't simply happen. */
export const outcomeWords: Record<ActivityEntry['outcome'], string | null> = {
  done: null,
  failed: 'Failed',
  refused: 'Refused',
};
