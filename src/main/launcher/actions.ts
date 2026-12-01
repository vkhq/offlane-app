import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { app, type BrowserWindow, clipboard, shell } from 'electron';

import {
  type CheckedItem,
  type CheckedRun,
  checkItemId,
  checkRunRequest,
  type CommandId,
  describeActions,
  ITEM_ACTIONS,
  type KnownIds,
  mayHaveHotkey,
  APP_COMMANDS,
} from '../../shared/launcher/commands';
import type { ExternalToolId } from '../../shared/externalTools';
import type { FileKind } from '../../shared/fileKinds';
import { calcItemId } from '../../shared/launcher/calc/types';
import { Confirm } from '../../shared/launcher/confirm';
import { formatAccelerator } from '../../shared/launcher/hotkey';
import { fallbackUrl } from '../../shared/launcher/fallbacks';
import { quicklinkIdOf } from '../../shared/launcher/quicklinks';
import {
  AUTOMATION_REFUSED_ID,
  isSystemCommand,
} from '../../shared/launcher/systemCommands';
import { settingItems, settingUrl } from '../../shared/launcher/settingsPanes';
import { FINDER_REFUSED_ID } from '../../shared/launcher/finder';
import {
  checkHoldItems,
  commonKind,
  type HeldFacts,
  heldFilesOf,
  type HeldFileAction,
  type HeldRow,
  kindOf,
} from '../../shared/launcher/held';
import {
  readyToolIds,
  type ToolInfo,
  toolsForKinds,
} from '../../shared/launcher/fileTools';
import {
  type ActionDescriptor,
  APP_OPEN,
  type OpenRequest,
  type RunResult,
} from '../../shared/launcher/types';
import {
  heldStep,
  namedFacts,
  type QuickAction,
  quickActions,
} from '../../shared/launcher/heldRows';
import {
  launchValues,
  type Launch,
  type Values,
} from '../../shared/launcher/launch';
import { FRECENCY_HALF_LIFE, valueAt } from '../../shared/launcher/frecency';
import type { Options } from '../../shared/tools';
import type { JobStatus, SavedFile } from '../../shared/types';
import type { DownloadManager } from '../downloads/manager';
import type { ExternalTools } from '../engine/external';
import type { SessionStore } from '../storage/sessions';
import {
  loadAccepts,
  loadNames,
  loadReadiness,
  loadRequirements,
} from '../tools/registry';
import type { CopiedLink } from './copiedLink';
import type { ItemBindings } from './features/bindings';
import type { ClipboardView } from './features/clipboard/view';
import type { QuickRuns } from './features/quickrun';
import type { Quicklinks } from './features/quicklinks';
import type { ScriptCommands } from './features/scripts';
import type { Snippets } from './features/snippets';
import type { SystemCommands } from './features/system';
import type { Timers } from './features/timers';
import type { FileSearch, FoundFile } from './providers/files';
import { lookedKinds } from './facts';
import { type Held, pathsToHold } from './held';
import {
  type FinderSelection,
  kindsOf,
  selectionForTool,
} from './providers/finder';
import type { Outputs } from './providers/outputs';
import type { AppSearch } from './search';
import type { LauncherStore } from './store';
import type { Views } from './views';
import type { PanelHandle } from './window';

/** What running an item needs from the rest of main. */
export interface ActionDeps {
  panel: PanelHandle;
  getMainWindow: () => BrowserWindow | null;
  /** Opens the main window (after it was closed); it is then the one
   *  getMainWindow answers. */
  createMainWindow: () => void;
  /** Downloads, for Pause and Resume All Downloads. */
  manager: DownloadManager;
  /** The folder downloads and tools save to, for Show Save Folder. */
  getSaveFolder: () => string;
  /** What the launcher remembers: each run is recorded there. */
  store: LauncherStore;
  /** The apps main handed the page this show: only those can be run. */
  apps: AppSearch;
  /** And the files, and those Offlane made lately. */
  files: FileSearch;
  outputs: Outputs;
  /** And the web link on the clipboard, if any. */
  copiedLink: CopiedLink;
  /** The views open in the panel. */
  views: Views;
  /** The links the person saved. */
  quicklinks: Quicklinks;
  /** The commands for the Mac itself. */
  system: SystemCommands;
  /** The aliases and hotkeys given to items. */
  bindings: ItemBindings;
  /** The timers running. */
  timers: Timers;
  /** Clipboard history, and the copies it handed the page this show. */
  clipboard: ClipboardView;
  /** The person's snippets, and those handed the page this show. */
  snippets: Snippets;
  /** The person's scripts, and those handed the page this show. */
  scripts: ScriptCommands;
  /** Runs tools on files with no window. */
  quickRuns: QuickRuns;
  /** Finder's selection, for the row offered when macOS won't let it be
   *  asked. */
  finder: FinderSelection;
  /** What is held, and the rows offered for it. */
  held: Held;
  /** Has the person choose files, and holds them. */
  chooseFiles: () => Promise<void>;
  /** Keeps the panel open, whatever else is clicked. */
  keepOpen: () => void;
  /** Programs the person installed (yt-dlp), and whether each is on. */
  externalTools: ExternalTools;
  /** Keeps a file's path for the main window's page, which names it by a
   *  token. */
  sessions: SessionStore;
  /** The tools that can do their work (readyToolIds): the only ones
   *  offered. Any tool still opens by its id. */
  ready: ReadonlySet<string>;
  /** How each tool is offered for held files, by id (its launch.ts). */
  launches: ReadonlyMap<string, Launch>;
  /** A tool's options, as its back end checks them; none without one. */
  optionsOf: (toolId: string) => Options | undefined;
}

/** For each program that can turn tools on, whether it is on now. */
const externalOn: Record<
  ExternalToolId,
  (status: ReturnType<ExternalTools['status']>) => boolean
> = {
  ytdlp: (status) => status.ytdlp.enabled,
};

/** The programs that are on now. */
export function enabledExternal(tools: ExternalTools): ExternalToolId[] {
  const status = tools.status();
  const ids = Object.keys(externalOn) as ExternalToolId[];
  return ids.filter((id) => externalOn[id](status));
}

/** The tools that take files. */
const fileTools = loadAccepts();

/** The tools a file can be opened in, as the ⌘K panel lists them. */
function toolsFor(file: FoundFile | undefined, deps: ActionDeps): ToolInfo[] {
  if (!file || file.folder) return [];
  return toolsForFiles([kindOf(path.basename(file.path))], deps);
}

/** The ready tools that take files of these kinds, all at once. */
export function toolsForFiles(
  kinds: FileKind[],
  deps: Pick<ActionDeps, 'externalTools' | 'store' | 'ready'>,
): ToolInfo[] {
  return toolsForKinds(
    kinds,
    [...fileTools.values()].filter(({ id }) => deps.ready.has(id)),
    enabledExternal(deps.externalTools),
    deps.store.kindUse(commonKind(kinds)),
    Date.now(),
  );
}

/** How much each tool was used for files of a kind, as a number: what
 *  comes first among the rows for held files. */
export function usedFor(
  kind: FileKind,
  deps: Pick<ActionDeps, 'store'>,
  now = Date.now(),
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(deps.store.kindUse(kind)).map(([toolId, entry]) => [
      toolId,
      valueAt(entry, now, FRECENCY_HALF_LIFE),
    ]),
  );
}

/** What a tool's row says it will do with its values: "quality 80". */
export function launchDetail(
  toolId: string,
  deps: Pick<ActionDeps, 'launches' | 'optionsOf'>,
): string | undefined {
  const launch = deps.launches.get(toolId);
  const options = deps.optionsOf(toolId);
  if (!launch?.detail || !options) return undefined;
  const values = launchValues(options, launch);
  return (values && launch.detail(values)) || undefined;
}

/** The apps and files main handed the page this show, and what it offered
 *  for the copied link and Finder's selection. */
const knownTo = (deps: ActionDeps): KnownIds => ({
  has: (id) =>
    deps.apps.has(id) ||
    deps.files.has(id) ||
    deps.outputs.has(id) ||
    deps.copiedLink.lookup(id) !== null ||
    deps.finder.lookup(id) !== null ||
    deps.held.lookup(id) !== null ||
    (id === AUTOMATION_REFUSED_ID && deps.system.refused()) ||
    deps.store.calcEntry(id) !== undefined ||
    deps.timers.has(id) ||
    deps.clipboard.has(id) ||
    deps.snippets.has(id) ||
    deps.scripts.has(id) ||
    deps.quicklinks.get(quicklinkIdOf(id) ?? '') !== undefined,
});

/** The file behind a file's or an output's row. */
const fileOf = (itemId: string, deps: ActionDeps): FoundFile | undefined =>
  deps.files.lookup(itemId) ?? deps.outputs.lookup(itemId);

/** The second ↵ Move to Trash needs, and deleting a quicklink: asked for
 *  here, not only by the page. */
const trashConfirm = new Confirm();

/** The tools main knows, by id: the same manifests the page lists. */
const toolIds = new Set(loadRequirements().keys());

/** The tools that are ready, given those with a back end (`connected`). */
export const readyTools = (connected: Iterable<string>): ReadonlySet<string> =>
  new Set(readyToolIds(loadReadiness(), connected));

/** Downloads that are under way, or waiting their turn: what Pause stops. */
const ACTIVE: readonly JobStatus[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
];

/**
 * Runs what the launcher page asked for. The page only ever names an item
 * and an action; checkRunRequest decides whether that is allowed, and main
 * decides what it means. Throws for anything refused.
 */
export async function runItem(
  request: unknown,
  deps: ActionDeps,
): Promise<RunResult> {
  const run = checkRunRequest(request, toolIds, knownTo(deps));
  if (!run) throw new Error('Unknown item or action');
  const { itemId } = run;
  if (run.action === 'reset-ranking') {
    deps.store.forget(itemId);
    // The panel stays open, so the list can be seen to change.
    return { kind: 'done', hide: false, toast: 'Ranking reset' };
  }
  if (run.action === 'set-alias') return deps.bindings.aliasForm(itemId);
  if (run.action === 'set-hotkey') return deps.bindings.hotkeyForm(itemId);
  // A file's use isn't remembered: files rank by name and date, and their
  // paths are best not kept.
  if (run.kind === 'file') return runFile(run, deps);
  // Nor what is done with held files: they are what they are, whatever was
  // done with them before.
  if (run.kind === 'held') return runHeld(run, deps);
  // Nor a copied link's or Finder's selection's: they are offered whenever
  // there is one.
  if (run.kind === 'context') {
    if (
      run.itemId === AUTOMATION_REFUSED_ID ||
      run.itemId === FINDER_REFUSED_ID
    ) {
      return openAutomationSettings(deps);
    }
    const link = deps.copiedLink.lookup(run.itemId);
    if (!link) throw new Error('There’s no copied link');
    // Picked for that link alone: it is looked up at once.
    return downloadLink(link, deps);
  }
  // Nor what is done with other text, which says nothing of what it finds.
  if (run.kind === 'fallback') {
    const url = fallbackUrl(run.itemId, run.query);
    if (!url) throw new Error('Type something first');
    await deps.panel.hide();
    await shell.openExternal(url);
    return { kind: 'done', hide: true };
  }
  // Kept as a calculation instead.
  if (run.kind === 'calc') return copyCalc(run, deps);
  // Its use is remembered once it opens, which may be after a form.
  if (run.kind === 'quicklink') return runQuicklink(run, deps);
  // A timer's length says nothing of what is used.
  if (run.kind === 'new-timer') return deps.timers.startTyped(run.query);
  if (run.kind === 'timer') return deps.timers.cancelItem(run.itemId);
  if (run.kind === 'library') return deps.quicklinks.add(run.itemId);
  // Nor a copy's: its id says nothing, and what it holds is kept apart.
  if (run.kind === 'clip') return deps.clipboard.run(run);
  // A snippet's use is learnt by its id alone, once it is inserted.
  if (run.kind === 'snippet') return deps.snippets.run(run);
  // A script's use is learnt once it has started.
  if (run.kind === 'script') return deps.scripts.run(run);
  // Its use is remembered (frecency) once it has worked: fully for what ↵
  // does, a little less for other actions.
  const weight = run.action === ITEM_ACTIONS[run.kind][0] ? 1 : 0.7;
  const result =
    run.kind === 'tool'
      ? await openInMainWindow(`/${run.toolId}`, deps, {
          background: run.action === 'open-background',
        })
      : run.kind === 'app'
        ? await runApp(run, deps)
        : run.kind === 'setting'
          ? await openSetting(run.itemId, deps)
          : await runCommand(run, deps);
  // Not for only being asked, or refused.
  if (result.kind === 'done' && (result.confirm || result.refused)) {
    return result;
  }
  deps.store.recordUse(itemId, run.query, weight);
  return result;
}

/** The files an item stands for, if it stands for any: a file, or a tool
 *  offered for what is held, and then only for that tool. */
function pathsOf(
  item: CheckedItem,
  deps: ActionDeps,
): { paths: readonly string[]; kinds?: FileKind[]; tool?: string } {
  if (item.kind === 'file') {
    const found = fileOf(item.itemId, deps);
    return found && !found.folder
      ? {
          paths: [found.path],
          kinds: [kindOf(path.basename(found.path))],
        }
      : { paths: [] };
  }
  const row = item.kind === 'held' ? deps.held.lookup(item.itemId) : null;
  return row?.toolId
    ? { paths: deps.held.paths(), kinds: deps.held.kinds(), tool: row.toolId }
    : { paths: [] };
}

/** What can be run on these files at once (⌘K's quick conversions): each
 *  tool that runs on several, as it is or with its first useful choice. */
function quickFor(
  {
    paths,
    kinds = kindsOf(paths),
    tool,
  }: { paths: readonly string[]; kinds?: FileKind[]; tool?: string },
  deps: ActionDeps,
): QuickAction[] {
  if (paths.length === 0) return [];
  const tools = toolsForFiles(kinds, deps).filter(
    ({ id }) => (tool === undefined || id === tool) && deps.quickRuns.can(id),
  );
  const facts = paths.map((file, at) =>
    namedFacts(path.basename(file), kinds[at] ?? 'file'),
  );
  return quickActions(tools, (id) => deps.launches.get(id), facts);
}

/**
 * Runs a tool on files, as ⌘K offered it for them: as it is, or with the
 * choice it named, worked out again here, as the page names only them. The
 * panel stays, to show how it goes.
 */
async function quickRun(
  toolId: string | undefined,
  choice: string | undefined,
  paths: readonly string[],
  deps: ActionDeps,
  kinds = kindsOf(paths),
): Promise<RunResult> {
  const offered = quickFor({ paths, kinds }, deps).some(
    (one) => one.toolId === toolId && one.choice === choice,
  );
  if (!toolId || !offered) throw new Error('That can’t be done to this');
  return startRun({ toolId, choice, paths, kinds }, deps);
}

/** Starts a tool on files, as main worked it out, and learns it for that
 *  kind of file. The panel stays, its card taking the keys. */
function startRun(
  {
    toolId,
    choice,
    paths,
    kinds,
    facts,
    label,
  }: {
    toolId: string;
    choice?: string;
    paths: readonly string[];
    kinds: FileKind[];
    facts?: HeldFacts;
    label?: string;
  },
  deps: ActionDeps,
): RunResult {
  const job = deps.quickRuns.start({
    toolId,
    choice,
    paths,
    facts,
    label,
  });
  deps.store.recordKind(commonKind(kinds), toolId, choice);
  return { kind: 'done', hide: false, job };
}

const toolNames = loadNames();

/** The name of an item that can have an alias or a hotkey, if it is there. */
export function nameOfItem(
  itemId: string,
  {
    apps,
    quicklinks,
    scripts,
  }: Pick<ActionDeps, 'apps' | 'quicklinks' | 'scripts'>,
): string | null {
  const item = checkItemId(itemId, toolIds, {
    has: (id) =>
      apps.find(id) !== undefined ||
      quicklinks.get(quicklinkIdOf(id) ?? '') !== undefined ||
      scripts.titleOf(id) !== null,
  });
  switch (item?.kind) {
    case 'tool':
      return toolNames.get(item.toolId) ?? null;
    case 'command':
      return APP_COMMANDS.find(({ id }) => id === item.id)?.title ?? null;
    case 'app':
      return apps.find(itemId)?.name ?? null;
    case 'setting':
      return settingItems.find(({ id }) => id === itemId)?.title ?? null;
    case 'quicklink':
      return quicklinks.get(item.id)?.name ?? null;
    case 'script':
      return scripts.titleOf(itemId);
    default:
      return null;
  }
}

/**
 * Does what ↵ does to an item, for its hotkey: with no panel. A tool takes
 * the files selected in Finder, if it can and that is turned on.
 */
export async function runHotkey(
  itemId: string,
  deps: ActionDeps,
): Promise<RunResult> {
  if (nameOfItem(itemId, deps) === null) {
    throw new Error('What that hotkey was for isn’t there any more');
  }
  if (!mayHaveHotkey(itemId)) throw new Error('That can’t have a hotkey');
  deps.apps.admit(itemId);
  deps.scripts.admit(itemId);
  const item = checkItemId(itemId, toolIds, knownTo(deps));
  if (!item) throw new Error('Unknown item');
  // Only one that is approved runs from a hotkey: there is nowhere to ask.
  if (item.kind === 'script') {
    return deps.scripts.run(
      { ...item, action: 'run-script', query: '' },
      { hotkey: true },
    );
  }
  if (item.kind === 'tool' && deps.store.getSettings().useFinderSelection) {
    const selected = await selectionForTool(item.toolId, (kinds) =>
      toolsForFiles(kinds, deps),
    );
    if (selected) {
      const result = await openFilesInTool(selected.tool, selected.paths, deps);
      deps.store.recordUse(itemId, '', 1);
      return result;
    }
  }
  return runItem(
    { itemId, action: ITEM_ACTIONS[item.kind][0], query: '' },
    deps,
  );
}

/**
 * Holds the files behind rows main handed the page this show (files found,
 * and Offlane's outputs), named by id, or adds them to what is held. A
 * folder isn't held yet.
 */
export async function holdItems(
  request: unknown,
  deps: ActionDeps,
): Promise<void> {
  const { ids, add } = checkHoldItems(request);
  const found = () => pathsToHold(ids, (id) => fileOf(id, deps));
  const kinds = await lookedKinds(found());
  // Refused if the panel hid meanwhile: nothing is listed any more.
  const paths = found();
  if (add && deps.held.paths().length > 0) deps.held.add(paths, { kinds });
  else deps.held.hold(paths, 'search', { kinds });
}

/** Does what a quick conversion's card was asked; its arguments, from the
 *  page, are untrusted. */
export async function runJobAction(
  id: unknown,
  action: unknown,
  deps: ActionDeps,
): Promise<void> {
  const { action: asked, files } = deps.quickRuns.act(id, action);
  if (asked === 'cancel' || asked === 'dismiss') return;
  await deps.panel.hide();
  const [first] = files;
  if (!first || asked === 'background') return;
  if (asked === 'reveal') return reveal(first);
  const problem = await shell.openPath(first);
  if (problem) throw new Error(problem);
}

/** Every action for an item, for the ⌘K panel. Throws for an unknown id. */
export function listActions(
  request: unknown,
  deps: ActionDeps,
): ActionDescriptor[] {
  const itemId =
    request && typeof request === 'object' && 'itemId' in request
      ? request.itemId
      : undefined;
  const item = checkItemId(itemId, toolIds, knownTo(deps));
  if (!item) throw new Error('Unknown item');
  if (item.kind === 'clip') return deps.clipboard.actions(item);
  if (item.kind === 'held') {
    const row = deps.held.lookup(item.itemId);
    const actions = describeActions(
      item,
      [],
      quickFor(pathsOf(item, deps), deps),
    );
    // Opening to adjust is the same as ↵ while ↵ opens.
    return row?.does === 'run'
      ? actions
      : actions.filter((action) => action.id !== 'adjust');
  }
  const tools =
    item.kind === 'file' ? toolsFor(fileOf(item.itemId, deps), deps) : [];
  const actions = describeActions(
    item,
    tools,
    quickFor(pathsOf(item, deps), deps),
  );
  if (item.kind !== 'quicklink') return actions;
  // Filling in is for one that takes something.
  const { id } = item;
  const takes = deps.quicklinks
    .summaries()
    .some((link) => link.id === id && link.arguments.length > 0);
  return takes ? actions : actions.filter((action) => action.id !== 'fill');
}

/**
 * Shows something in Finder, with Finder in front. The launcher never makes
 * Offlane the active app, and from there shell.showItemInFolder selects it
 * in a Finder that stays behind; `open -R` brings Finder forward. Every
 * path main holds is absolute, so none can be read as an option.
 */
export function reveal(...targets: string[]): Promise<void> {
  return new Promise((resolve) =>
    execFile(
      '/usr/bin/open',
      ['-R', ...targets],
      { timeout: 5000 },
      (error) => {
        if (error && targets[0]) shell.showItemInFolder(targets[0]);
        resolve();
      },
    ),
  );
}

/**
 * Opens an app, shows it in Finder, or copies its path. The page named it
 * by id only: its path comes from the item cache, which holds just what
 * main itself found and handed out this show.
 */
async function runApp(
  run: Extract<CheckedRun, { kind: 'app' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const found = deps.apps.lookup(run.itemId);
  if (!found) throw new Error('Unknown app');
  switch (run.action) {
    case 'open': {
      await deps.panel.hide();
      // An empty string is success; anything else is the reason it failed.
      const problem = await shell.openPath(found.path);
      if (problem) throw new Error(problem);
      return { kind: 'done', hide: true };
    }
    case 'reveal':
      await deps.panel.hide();
      await reveal(found.path);
      return { kind: 'done', hide: true };
    case 'copy-path':
      // Electron 44's clipboard is async: written before the panel goes.
      await clipboard.writeText(found.path);
      await deps.panel.hide();
      return { kind: 'done', hide: true };
    default:
      throw new Error('Not an action for an app');
  }
}

/**
 * Opens a file, previews it, or does something else to it. As with an app,
 * its path comes from the item cache, never from the page.
 */
async function runFile(
  run: Extract<CheckedRun, { kind: 'file' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const found = fileOf(run.itemId, deps);
  if (!found) throw new Error('Unknown file');
  switch (run.action) {
    case 'open': {
      await deps.panel.hide();
      // An empty string is success; anything else is the reason it failed.
      const problem = await shell.openPath(found.path);
      if (problem) throw new Error(problem);
      return { kind: 'done', hide: true };
    }
    case 'reveal':
      await deps.panel.hide();
      await reveal(found.path);
      return { kind: 'done', hide: true };
    case 'open-in-tool':
      return openInTool(run.inTool, found, deps);
    case 'quick-run':
      if (found.folder) throw new Error('Not for a folder');
      return quickRun(run.inTool, run.inChoice, [found.path], deps, [
        kindOf(path.basename(found.path)),
      ]);
    case 'quick-look':
      // The panel stays, behind the preview.
      deps.panel.preview(found.path);
      return { kind: 'done', hide: false };
    case 'copy-path':
    case 'copy-name':
      await clipboard.writeText(
        run.action === 'copy-path' ? found.path : path.basename(found.path),
      );
      await deps.panel.hide();
      return { kind: 'done', hide: true };
    case 'trash':
      if (!trashConfirm.ask(run.itemId)) {
        return { kind: 'done', hide: false, confirm: true };
      }
      await shell.trashItem(found.path);
      deps.files.forget(found.path);
      deps.outputs.forget(run.itemId);
      // The panel stays open, so the file can be seen to go.
      return { kind: 'done', hide: false, toast: 'Moved to Trash' };
    default:
      throw new Error('Not an action for a file');
  }
}

/** Looks a link up in Download Video at once. */
const downloadLink = (link: string, deps: ActionDeps) =>
  openInMainWindow('/download-video', deps, { link, start: true });

/** Does what a row offered for a held link does. */
async function runHeldLink(
  row: HeldRow,
  link: string,
  deps: ActionDeps,
): Promise<RunResult> {
  if (row.toolId) return downloadLink(link, deps);
  if (row.file === 'copy-link') await clipboard.writeText(link);
  await deps.panel.hide();
  if (row.file === 'open-link') await shell.openExternal(link);
  return { kind: 'done', hide: true };
}

/**
 * Does what a row offered for the held files does: opens them in its tool,
 * runs the tool with its defaults, or does what a File row says. The files
 * are main's own; the page named only the row.
 */
async function runHeld(
  run: Extract<CheckedRun, { kind: 'held' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const row = deps.held.lookup(run.itemId);
  if (!row) throw new Error('That isn’t offered any more');
  if (row.file === 'privacy') return openPrivacySettings(deps);
  const link = deps.held.heldLink();
  if (link !== null) {
    if (run.action !== 'do' && run.action !== 'adjust') {
      throw new Error('That can’t be done to a link');
    }
    const result = await runHeldLink(row, link, deps);
    deps.held.used();
    return result;
  }
  // Looked at again now: one may have gone, or macOS may refuse it. Then
  // that is said, and nothing runs until ↵ is pressed again.
  if (row.file !== 'quick-look') {
    const problem = await deps.held.recheck();
    if (problem) return { kind: 'done', hide: false, toast: problem };
    // Held anew meanwhile: the row was for what was held before.
    if (deps.held.lookup(run.itemId) !== row) {
      throw new Error('That isn’t offered any more');
    }
  }
  // A row for the files of one kind, of several, is for those alone.
  const mine = heldFilesOf(row.id, deps.held.kinds());
  const paths = mine.map((at) => deps.held.paths()[at]);
  const kinds = mine.map((at) => deps.held.kinds()[at]);
  const step = heldStep(
    row,
    run.action === 'adjust' || run.action === 'quick-run' ? run.action : 'do',
  );
  // A row shown dimmed only says why.
  if (step.step === 'say') {
    return { kind: 'done', hide: false, toast: step.note };
  }
  if (row.file) {
    const result = await heldFile(row.file, paths, deps);
    // Only looked at: still to be used for something.
    if (row.file !== 'quick-look') deps.held.used();
    return result;
  }
  const tool = toolsForFiles(kinds, deps).find(({ id }) => id === row.toolId);
  if (!tool) throw new Error('That tool doesn’t take these files');
  const launch = deps.launches.get(tool.id);
  // Joined in name order, as Finder sorts them: "clip 2" before "clip 10".
  const ordered =
    launch?.kind === 'combine'
      ? [...paths].sort((a, b) =>
          path.basename(a).localeCompare(path.basename(b), undefined, {
            numeric: true,
          }),
        )
      : paths;
  const result =
    step.step === 'run'
      ? await quickRun(run.inTool, run.inChoice, paths, deps, kinds)
      : await openFilesInTool(tool, ordered, deps, kinds, {
          values: valuesOf(row, deps),
          choice: row.choice,
        });
  deps.held.used();
  return result;
}

/** The values a held row's tool opens with: its choice's, worked out here
 *  from the tool's options, never taken from the page. None for a row
 *  without a choice. */
function valuesOf(row: HeldRow, deps: ActionDeps): Values | undefined {
  const launch = row.toolId ? deps.launches.get(row.toolId) : undefined;
  const options = row.toolId ? deps.optionsOf(row.toolId) : undefined;
  if (!row.choice || !launch || !options) return undefined;
  return (
    launchValues(options, launch, {
      choice: row.choice,
      facts: deps.held.facts()[0],
    }) ?? undefined
  );
}

/** What a File row does to the held files. */
async function heldFile(
  action: HeldFileAction,
  paths: string[],
  deps: ActionDeps,
): Promise<RunResult> {
  const [first] = paths;
  if (!first) throw new Error('Nothing is held');
  switch (action) {
    case 'open': {
      if (paths.length !== 1) throw new Error('Open one file at a time');
      await deps.panel.hide();
      // An empty string is success; anything else is the reason it failed.
      const problem = await shell.openPath(first);
      if (problem) throw new Error(problem);
      return { kind: 'done', hide: true };
    }
    case 'reveal':
      await deps.panel.hide();
      await reveal(...paths);
      return { kind: 'done', hide: true };
    case 'quick-look':
      // The panel stays, behind the preview, which shows the first.
      deps.panel.preview(first);
      return { kind: 'done', hide: false };
    case 'copy-path':
      await clipboard.writeText(paths.join('\n'));
      await deps.panel.hide();
      return { kind: 'done', hide: true };
    case 'privacy':
      return openPrivacySettings(deps);
    case 'open-link':
    case 'copy-link':
      throw new Error('That is for a link');
  }
}

/** System Settings where macOS lists the folders Offlane may read. */
async function openPrivacySettings(deps: ActionDeps): Promise<RunResult> {
  await deps.panel.hide();
  await shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders',
  );
  return { kind: 'done', hide: true };
}

/**
 * Opens a tool in the main window with a file already added, as if it had
 * been dropped there. The main window's page gets a token for it, not its
 * path; the token is the one a dropped file gets.
 */
async function openInTool(
  toolId: string | undefined,
  file: FoundFile,
  deps: ActionDeps,
): Promise<RunResult> {
  const tool = toolsFor(file, deps).find(({ id }) => id === toolId);
  if (!tool) throw new Error('That tool doesn’t take this file');
  return openFilesInTool(tool, [file.path], deps);
}

/** The same, for several files in a tool that takes them all. */
export async function openFilesInTool(
  tool: ToolInfo,
  paths: readonly string[],
  deps: ActionDeps,
  kinds = kindsOf(paths),
  { values, choice }: { values?: Values; choice?: string } = {},
): Promise<RunResult> {
  // Looked at only now that they were picked; one may have gone since it
  // was found, which is said while the panel is still there.
  const files = await Promise.all(
    paths.map(async (found) => {
      const name = path.basename(found);
      const info = await stat(found).catch(() => null);
      if (!info?.isFile()) throw new Error(`Couldn’t open ${name}`);
      return { found, name, size: info.size };
    }),
  );
  const items = files.map(({ found, name, size }) =>
    deps.sessions.addFile(found, { name, size, type: '' }),
  );
  const result = await openInMainWindow(`/${tool.id}`, deps, {
    items,
    values,
  });
  // The whole action is learnt for this kind of file, its choice and all.
  deps.store.recordKind(commonKind(kinds), tool.id, choice);
  return result;
}

/** A pane of System Settings, one that is listed (checkItemId). */
async function openSetting(
  itemId: string,
  deps: ActionDeps,
): Promise<RunResult> {
  await deps.panel.hide();
  await shell.openExternal(settingUrl(itemId));
  return { kind: 'done', hide: true };
}

/** System Settings where macOS lists what Offlane may control: Finder. */
async function openAutomationSettings(deps: ActionDeps): Promise<RunResult> {
  await deps.panel.hide();
  await shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  );
  return { kind: 'done', hide: true };
}

/** What the launcher does and its keys, as a view. */
function aboutLauncher(deps: ActionDeps): RunResult {
  const { hotkey, useFinderSelection } = deps.store.getSettings();
  return deps.views.push({
    type: 'detail',
    title: 'About Launcher',
    markdown: ABOUT,
    metadata: [
      { label: 'Version', value: app.getVersion() },
      { label: 'Hotkey', value: formatAccelerator(hotkey) },
      { label: 'Finder Selection', value: useFinderSelection ? 'On' : 'Off' },
    ],
  });
}

const ABOUT = `Search apps, files, System Settings and Offlane's tools from anywhere.

## Keys

- **↵** does the main thing with the selected row, and **⌘↵** the second
- **⌘K** lists everything that can be done with it
- **⌘1** to **⌘9** run the first nine rows
- **⌘Y** previews a file
- **⇥** on a file or a recent output holds it, to see what can be done with it; **⇧⇥** lets go
- **Drop** files or a link on the launcher to see what can be done with them, or **⌘V** them; **⌥** as you drop adds to what is held
- **⌘O** chooses files, **⌘⇧O** searches for more to add to what is held
- **⌘⇧L** keeps the launcher open
- **Esc** goes back, clears what was typed, lets go of what is held, then closes the launcher

## Sums, units, times and dates

Type one for its answer: \`20% of 80\`, \`1920x1080\`, \`45 mb in kb\`, \`2:30 at 30fps\`, \`16:9 of 1080\`, \`5pm london in sf\`, \`days until 25 dec\`. **↵** copies the answer, and **⌘↵** what was worked out. Calculator History keeps the last 50 copied.

## Timers

Type \`timer 25m\`, with a name after it if you like: \`timer 4 min tea\`. Start Pomodoro is 25 minutes, then a 5 minute break. The menu bar shows the time left, and Timers lists and cancels them. They go on after a restart, but ring only while Offlane is running.

## Quicklinks

Save a link with \`{query}\` in it and give it an alias such as \`yt\`: then \`yt cats\` and **↵** opens it with cats filled in. **⇥** asks for what a quicklink takes.

## Quick conversions

**⌘K** on a video or a sound, or on a tool offered for files selected in Finder, lists what can be done at once with the tool's default options, such as Mute or Convert to MP3. How it goes shows under the search field, where it can be cancelled; close the launcher and it goes on, and a notification says when it is done.

## Clipboard History

Turned on in Settings › Launcher, it keeps what you copy, encrypted on this Mac, and skips what password managers mark as secret. Clipboard History lists it: **↵** pastes one into the app you are in, once Accessibility is allowed in Settings › Launcher, and **⌘↵** copies it; **⌘K** opens a link, downloads its video, or opens a picture in a tool. **⌘P** shows one kind, **⌘⇧P** pins a copy so it is never deleted, and **⌃X** deletes one.

## Snippets

Create Snippet saves text to insert, with placeholders such as \`{clipboard}\`, \`{selection}\`, \`{date}\`, \`{cursor}\` for where the cursor goes after, or \`{argument name="to"}\` to fill in. Give one a keyword and type it alone to put it first. **↵** pastes it into the app you are in, once Accessibility is allowed in Settings › Launcher, and **⌘↵** copies it. Search Snippets lists them, and **⌘K** edits or deletes one. Import Snippets reads a JSON list of \`{ "name", "text", "keyword" }\`. They are kept on this Mac only, encrypted, names and keywords too.

## Script Commands

Turned on in Settings › Launcher, your own scripts in one folder become commands. A script says what it is in a comment near its top: \`# @offlane.title Say Hello\`, and if you like \`# @offlane.mode silent\`, \`compact\` or \`full\`, \`# @offlane.argument1 {"placeholder": "Name"}\` (up to 3) and \`# @offlane.icon sparkles\`. Only files in that folder itself are listed, executable, yours, and changeable by you alone. The first time one runs, and whenever it has changed, **↵** says so and a second **↵** trusts it. It runs with no shell, for 30 seconds at most, and quitting Offlane stops it. Offlane never downloads scripts.

## Aliases and hotkeys

**⌘K** on an app, tool, command, setting, quicklink or script sets an alias, which typed alone puts it first, or a hotkey, which does what **↵** does from any app. Settings › Launcher lists them.

## Searching one kind of thing

- \`f\` and a space: files
- \`a\` and a space: apps
- \`o\` and a space: what Offlane made lately
- \`c\` and a space: clipboard history, while it is on

## What it remembers

How often you use each item, what you typed to find it, and the sums you copied, kept on this Mac only. Never which files, nor what you typed to find a snippet. Settings › Launcher forgets it.
`;

/** Opens a quicklink, asks what to fill it with, or changes or deletes it. */
function runQuicklink(
  run: Extract<CheckedRun, { kind: 'quicklink' }>,
  deps: ActionDeps,
): RunResult | Promise<RunResult> {
  const { quicklinks } = deps;
  switch (run.action) {
    case 'open':
      return quicklinks.open(run.id, run.args ?? {}, run.query);
    case 'fill':
      return quicklinks.fillIn(run.id, run.args ?? {});
    case 'edit':
      return quicklinks.form(run.id);
    case 'delete':
      return trashConfirm.ask(`delete ${run.itemId}`)
        ? quicklinks.remove(run.id)
        : { kind: 'done', hide: false, confirm: true };
    default:
      throw new Error('Not an action for a quicklink');
  }
}

/** Copies a calculation's answer, or the calculation. The one just typed is
 *  kept; one from Calculator History already is. */
async function copyCalc(
  run: Extract<CheckedRun, { kind: 'calc' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const answer = run.calc ?? deps.store.calcEntry(run.itemId);
  if (!answer) throw new Error('Unknown calculation');
  await clipboard.writeText(
    run.action === 'copy-result' ? answer.copy : answer.expression,
  );
  if (run.calc) deps.store.recordCalc(run.calc);
  await deps.panel.hide();
  return { kind: 'done', hide: true };
}

/** The calculations kept, as a view. */
function calcHistory(deps: ActionDeps): RunResult {
  return deps.views.push({
    type: 'list',
    title: 'Calculator History',
    sections: [
      {
        title: 'Copied Lately',
        items: deps.store.calcHistory().map((entry) => ({
          id: calcItemId(entry),
          source: 'calc',
          title: entry.result,
          subtitle: entry.expression,
          keywords: [entry.expression],
          actions: [...ITEM_ACTIONS.calc],
        })),
      },
    ],
  });
}

/** Runs an app command (see APP_COMMANDS). */
async function runCommand(
  run: Extract<CheckedRun, { kind: 'command' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const id: CommandId = run.id;
  if (isSystemCommand(id)) return deps.system.run(id);
  switch (id) {
    case 'command:calc-history':
      return calcHistory(deps);
    case 'command:create-quicklink':
      return deps.quicklinks.form();
    case 'command:edit-quicklinks':
      return deps.quicklinks.editView();
    case 'command:quicklink-library':
      return deps.quicklinks.libraryView();
    case 'command:start-timer':
      return deps.timers.form();
    case 'command:pomodoro':
      return deps.timers.pomodoro();
    case 'command:timers':
      return deps.timers.view();
    case 'command:clipboard-history':
      return deps.clipboard.open();
    case 'command:search-snippets':
      return deps.snippets.view();
    case 'command:create-snippet':
      return deps.snippets.form();
    case 'command:import-snippets':
      return deps.snippets.importFile();
    case 'command:choose-file':
      // From its hotkey, the panel isn't there yet.
      if (!deps.panel.isVisible()) deps.panel.show();
      await deps.chooseFiles();
      return { kind: 'done', hide: false };
    case 'command:keep-open':
      if (!deps.panel.isVisible()) deps.panel.show();
      deps.keepOpen();
      return { kind: 'done', hide: false };
    case 'command:about-launcher':
      return aboutLauncher(deps);
    case 'command:open-offlane':
      return openInMainWindow('/', deps);
    case 'command:history':
      return openInMainWindow('/history', deps);
    case 'command:settings':
      return openInMainWindow('/settings', deps);
    case 'command:show-save-folder': {
      await deps.panel.hide();
      // An empty string is success; anything else is the reason it failed.
      const problem = await shell.openPath(deps.getSaveFolder());
      if (problem) throw new Error(problem);
      return { kind: 'done', hide: true };
    }
    case 'command:pause-downloads': {
      const jobs = deps.manager
        .list()
        .filter((job) => ACTIVE.includes(job.status));
      for (const job of jobs) deps.manager.pause(job.id);
      // The panel stays to say so, then hides by itself.
      return {
        kind: 'done',
        hide: false,
        toast: countNote(jobs, 'Paused', 'No downloads to pause'),
        thenHide: true,
        slow: true,
      };
    }
    case 'command:resume-downloads': {
      const jobs = deps.manager.list().filter((job) => job.status === 'paused');
      for (const job of jobs) deps.manager.resume(job.id);
      // The panel stays to say so, then hides by itself.
      return {
        kind: 'done',
        hide: false,
        toast: countNote(jobs, 'Resumed', 'No downloads to resume'),
        thenHide: true,
        slow: true,
      };
    }
    default: {
      // Every command is handled above; a new one must be added here.
      const unhandled: never = id;
      throw new Error(`Unhandled command ${String(unhandled)}`);
    }
  }
}

/** "Paused 2 downloads", "Resumed 1 download", or `none`. */
function countNote(jobs: readonly unknown[], verb: string, none: string) {
  if (jobs.length === 0) return none;
  return `${verb} ${jobs.length} download${jobs.length === 1 ? '' : 's'}`;
}

/**
 * Opens a page in the main window: the panel goes, the main window comes
 * back if it was closed, and its page is told which route to open (a tool
 * in a new tab, History, Settings' modal). Offlane comes to the front,
 * except for a background tab, which opens behind whatever you were doing.
 */
export async function openInMainWindow(
  path: string,
  deps: Pick<ActionDeps, 'panel' | 'getMainWindow' | 'createMainWindow'>,
  {
    background = false,
    items,
    values,
    link,
    start,
  }: {
    background?: boolean;
    items?: SavedFile[];
    values?: Values;
    link?: string;
    start?: true;
  } = {},
): Promise<RunResult> {
  // The panel goes first. Bringing the main window forward at the same
  // time would hold up the panel's page as it clears itself.
  await deps.panel.hide();
  let window = deps.getMainWindow();
  if (!window) {
    deps.createMainWindow();
    window = deps.getMainWindow();
  }
  if (!window) return { kind: 'done', hide: true };
  if (!background) {
    // A window just made brings the Dock icon back, and until macOS has done
    // so the app can't come to the front.
    await app.dock?.show();
    if (window.isDestroyed()) return { kind: 'done', hide: true };
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    // The panel never made Offlane the active app, so focusing a window
    // alone would leave the app that was in front still there.
    app.focus({ steal: true });
  }

  const request: OpenRequest = {
    path,
    ...(background && { background }),
    ...(items && { items }),
    ...(items && values && { values }),
    ...(link && { link }),
    ...(link && start && { start }),
  };
  const { webContents } = window;
  const send = () => webContents.send(APP_OPEN, request);
  // A window just created (or reloading) can't take it until it has loaded;
  // its preload then keeps it until the page is listening.
  if (webContents.isLoading()) webContents.once('did-finish-load', send);
  else send();
  return { kind: 'done', hide: true };
}
