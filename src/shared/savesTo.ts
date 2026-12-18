// SPDX-License-Identifier: GPL-3.0-or-later
// The short line by a Run button that says where its results will be saved,
// before the run, and the line on a finished result that says why it was
// saved away from its original. The core decides where each input's results go, by the
// same code its runs use (`tools.saveTargets`, and `launcher.saveTargets`
// for a row of what the launcher holds); this only words its answer, and
// names the channels the main window's page and the launcher's ask it on.
//
// No Electron, Node or React here: main, the preload, the page and the unit
// tests load it.
import { SAVE_FOLDER_NAME } from 'offlane-core/shared/saveFolder';
import {
  type SavedPlace,
  type SaveTargets,
  type SaveTo,
  type SaveWhy,
  savedAwayLine,
} from 'offlane-core/shared/saveTargets';

export const SAVES_TO_IPC = {
  /** Where a tool's run on the inputs given would save its results. */
  tools: 'saves-to:tools',
  /** Where a run of a held row in the launcher would save its results. */
  launcher: 'launcher:saves-to',
} as const;

/** An earlier result a later step runs on, as the page names it. */
export type SavesToOutput = {
  source: 'tool' | 'download';
  jobId: string;
  index: number;
};

/** What the page asks about: a tool's inputs, as a run would name them. */
export type SavesToAsk<F> = {
  files: readonly F[];
  links: readonly string[];
  outputs?: readonly SavesToOutput[];
};

/** The core's answer as the page is given it: where each input's results
 *  go and why, in order, without the inputs, which for a file dropped or
 *  picked is where it is. `inOfflaneFolder` is set where the save folder
 *  is inside the Offlane folder, so the line names that folder, as results
 *  saved "to the Download Folder" are then in it. */
export type PageSaveTargets = {
  items: { to: SaveTo; why?: SaveWhy }[];
  summary: SaveTargets<unknown>['summary'];
  inOfflaneFolder?: true;
};

/** The Offlane folder as Settings names it, said where the save folder is
 *  inside it. */
export const OFFLANE_FOLDER_NAME = 'Offlane Folder';

/** The API the preload exposes as `window.savesTo`. */
export type SavesToApi = {
  /** Where a run of `toolId` on these inputs would save its results; with
   *  no tool, where any tool's would. Never a folder. */
  tools(
    toolId: string | null,
    ask: SavesToAsk<File | { token: string }>,
  ): Promise<PageSaveTargets>;
};

/** The most inputs one question names, as one run may. */
export const MAX_ASKED = 1000;

const isString = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

/** A list from the page, refused if it isn't one or is too long. */
function listOf(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ASKED) {
    throw new Error('Invalid request');
  }
  return value;
}

/**
 * The page's question as `tools.saveTargets` takes it, checked as untrusted:
 * a file as the preload names it, a path only it can see for one dropped or
 * picked, or a saved file's token; links; and earlier results. The core
 * checks each again, as a run's are.
 */
export function savesToParams(toolId: unknown, ask: unknown): unknown {
  if (toolId !== null && !isString(toolId, 200)) {
    throw new Error('Invalid request');
  }
  if (typeof ask !== 'object' || ask === null || Array.isArray(ask)) {
    throw new Error('Invalid request');
  }
  const { files, links, outputs } = ask as Record<string, unknown>;
  const asked = {
    files: listOf(files).map((file) => {
      if (isString(file, 4096)) return { picked: file };
      const token = (file as { token?: unknown } | null)?.token;
      if (isString(token, 200)) return { token };
      throw new Error('Invalid request');
    }),
    links: listOf(links).map((link) => {
      if (!isString(link, 4096)) throw new Error('Invalid request');
      return link;
    }),
    outputs: listOf(outputs).map((output) => {
      const { source, jobId, index } = (output ?? {}) as Record<
        string,
        unknown
      >;
      if (
        (source !== 'tool' && source !== 'download') ||
        !isString(jobId, 200) ||
        !Number.isSafeInteger(index) ||
        (index as number) < 0
      ) {
        throw new Error('Invalid request');
      }
      return { source, jobId, index };
    }),
  };
  if (asked.files.length + asked.links.length + asked.outputs.length === 0) {
    throw new Error('Invalid request');
  }
  return toolId === null ? asked : { toolId, ...asked };
}

/** The core's answer for the page: where each goes and why, and no more.
 *  `inOfflaneFolder` is whether the save folder is inside the Offlane
 *  folder, which main works out, as the core's answer doesn't say. */
export function savesToAnswer(
  answer: unknown,
  inOfflaneFolder = false,
): PageSaveTargets {
  const { items, summary } = answer as SaveTargets<unknown>;
  return {
    items: items.map(({ to, why }) =>
      why === undefined ? { to } : { to, why },
    ),
    summary,
    ...(inOfflaneFolder && { inOfflaneFolder: true }),
  };
}

/** Whether any of the core's answer goes to the save folder, the one place
 *  whose name depends on where that folder is. */
export const savesToSaveFolder = (answer: unknown): boolean => {
  const items = (answer as { items?: unknown } | null)?.items;
  return (
    Array.isArray(items) &&
    items.some(
      (item) => (item as { to?: unknown } | null)?.to === 'download-folder',
    )
  );
};

/** How a place is said after the first part of a mixed line, with the save
 *  folder by the name it is said by. */
const placeWords = (saveFolder: string): Record<SaveTo, string> => ({
  beside: 'beside the originals',
  'download-folder': `to the ${saveFolder}`,
  'recipe-folder': 'to the recipe’s folder',
});

/** The inputs a reason names, one and several; none for a reason that says
 *  nothing of what the input is. */
const whoWords: Partial<Record<SaveWhy, readonly [string, string]>> = {
  link: ['the link', 'links'],
  download: ['the download', 'downloads'],
  pasted: ['the pasted file', 'pasted files'],
  capture: ['the capture', 'captures'],
  recording: ['the recording', 'recordings'],
  unwritable: ['the file in a read-only folder', 'files in read-only folders'],
};

/**
 * Who goes to a place, by why: "captures", "the link and recordings". Two
 * kinds at most are named; with more, or a reason that names nothing,
 * "the rest".
 */
function whoOf(whys: readonly (SaveWhy | undefined)[]): string {
  const counts = new Map<SaveWhy | undefined, number>();
  for (const why of whys) counts.set(why, (counts.get(why) ?? 0) + 1);
  if (counts.size > 2) return 'the rest';
  const words: string[] = [];
  for (const [why, count] of counts) {
    const who = why === undefined ? undefined : whoWords[why];
    if (!who) return 'the rest';
    words.push(count === 1 ? who[0] : who[1]);
  }
  return words.join(' and ');
}

/**
 * The line by a Run button, from the core's answer: "Saves to: Download
 * Folder", "Saves beside the original", or, for inputs that go both ways,
 * which go where, briefly: "Beside the originals; captures to the Download
 * Folder". Where the save folder is inside the Offlane folder, that is the
 * folder named: "Saves to: Offlane Folder". Null when there is nothing to
 * say: no inputs, or a tool that changes its files where they are rather
 * than saving new ones.
 */
export function savesToLine(targets: PageSaveTargets): string | null {
  const { items, summary } = targets;
  if (items.length === 0) return null;
  if (items.every(({ why }) => why === 'in-place')) return null;
  const several = items.length > 1;
  const saveFolder =
    targets.inOfflaneFolder === true ? OFFLANE_FOLDER_NAME : SAVE_FOLDER_NAME;
  const places = placeWords(saveFolder);
  switch (summary) {
    case 'download-folder':
      return `Saves to: ${saveFolder}`;
    case 'recipe-folder':
      return 'Saves to the recipe’s folder';
    case 'beside':
      return `Saves beside the ${several ? 'originals' : 'original'}`;
    case 'mixed':
      break;
  }
  // Mixed: beside first, as that is what most go to, then each place the
  // rest go to, saying which those are.
  const order: SaveTo[] = ['beside', 'recipe-folder', 'download-folder'];
  const groups = order
    .map((to) => items.filter((item) => item.to === to))
    .filter((group) => group.length > 0);
  const parts = groups.map((group, at) => {
    const to = group[0].to;
    if (at === 0) {
      const place =
        to === 'beside'
          ? `beside the ${group.length > 1 ? 'originals' : 'original'}`
          : places[to];
      return place.charAt(0).toUpperCase() + place.slice(1);
    }
    return `${whoOf(group.map(({ why }) => why))} ${places[to]}`;
  });
  return parts.join('; ');
}

/**
 * The line by a Run button cut down to the place alone, for where room is
 * short and something else must be read first: "Saves to: Download Folder"
 * is "Download Folder", "Saves beside the original" is "Beside the
 * original". A mixed line already starts with its place, and is kept.
 */
export function savesToShort(line: string): string {
  const to = 'Saves to: ';
  if (line.startsWith(to)) return line.slice(to.length);
  const saves = /^Saves (?:to )?/.exec(line);
  if (saves === null) return line;
  const rest = line.slice(saves[0].length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * The line under a finished result saved away from its original, naming the
 * folder and why: "Saved in your Download Folder: the original is in a
 * temporary folder." Worded by the core, by the same reasons it gave before
 * the run, so this line and the launcher's card always say the same. Null
 * where there is nothing to explain: saved beside the original, in a
 * recipe's own folder, in the save folder because Save Results says so, or
 * not told where (a run from before the core said it). Where the run's own
 * note says the same, the note shown leaves it out (see noteWithoutFolder).
 */
export function savedLine(place: Partial<SavedPlace>): string | null {
  const { savedTo, savedWhy } = place;
  if (savedTo === undefined) return null;
  return savedAwayLine({ savedTo, savedWhy });
}

/** The words every one of the core's folder notes opens with, with the
 *  folder's name as the core gives it. */
const FOLDER_NOTE_OPENING = `Saved in the ${SAVE_FOLDER_NAME}`;

/**
 * Whether a run's own note says its results went to the Download Folder,
 * and why ("Saved in the Download Folder, as Offlane can’t save beside the
 * original."). The core doesn't share its list of those notes, so they are
 * known by the words every one of them opens with, wherever in the note
 * they come: the core puts them before the rest of what a run says.
 */
export const saysWhere = (note?: string): boolean =>
  !!note?.includes(FOLDER_NOTE_OPENING);

/** A folder note, from its opening to the end of its sentence, and the
 *  space after it. None of them has a full stop before its end. */
const folderSentence = new RegExp(`${FOLDER_NOTE_OPENING}[^.]*\\.\\s*`, 'g');

/**
 * A run's note as a card shows it: without the core's sentence saying where
 * its result went and why. Where a file was saved away, the line under it
 * says that (see savedLine), in the same words as the launcher's card and in
 * full; where none was made, as a PDF already as small as it gets, nothing
 * went there, so saying it would be untrue. The rest of the note stays.
 */
export function noteWithoutFolder(note?: string): string | undefined {
  if (!note || !saysWhere(note)) return note;
  return note.replace(folderSentence, '').trim() || undefined;
}

/**
 * What a recipe run's results say of where they were saved, from the core's
 * `saved` (one for each result, in order): the line for each one, or, when
 * every result has the same line, that line once for them all, so many
 * files don't each repeat it.
 */
export function savedLines(
  saved: readonly SavedPlace[] | undefined,
  count: number,
): { each: (string | null)[]; all: string | null } {
  const each = Array.from({ length: count }, (_, at) => {
    const place = saved?.[at];
    return place ? savedLine(place) : null;
  });
  const [first] = each;
  if (count > 1 && first && each.every((line) => line === first)) {
    return { each: each.map(() => null), all: first };
  }
  return { each, all: null };
}
