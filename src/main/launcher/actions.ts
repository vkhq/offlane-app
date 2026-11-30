import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { app, type BrowserWindow, clipboard, shell } from 'electron';

import {
  type CheckedRun,
  checkItemId,
  checkRunRequest,
  type CommandId,
  describeActions,
  ITEM_ACTIONS,
  type KnownIds,
} from '../../shared/launcher/commands';
import type { ExternalToolId } from '../../shared/externalTools';
import { type FileKind, fileKindOf } from '../../shared/fileKinds';
import { Confirm } from '../../shared/launcher/confirm';
import { fallbackUrl } from '../../shared/launcher/fallbacks';
import { settingUrl } from '../../shared/launcher/settingsPanes';
import { commonKind } from '../../shared/launcher/finder';
import { type ToolInfo, toolsForKinds } from '../../shared/launcher/fileTools';
import {
  type ActionDescriptor,
  APP_OPEN,
  type OpenRequest,
  type RunResult,
} from '../../shared/launcher/types';
import type { JobStatus, SavedFile } from '../../shared/types';
import type { DownloadManager } from '../downloads/manager';
import type { ExternalTools } from '../engine/external';
import type { SessionStore } from '../storage/sessions';
import { loadAccepts, loadRequirements } from '../tools/registry';
import type { CopiedLink } from './copiedLink';
import type { FileSearch, FoundFile } from './providers/files';
import { type FinderSelection, kindsOf } from './providers/finder';
import type { Outputs } from './providers/outputs';
import type { AppSearch } from './search';
import type { LauncherStore } from './store';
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
  /** And the files selected in Finder. */
  finder: FinderSelection;
  /** Programs the person installed (yt-dlp), and whether each is on. */
  externalTools: ExternalTools;
  /** Keeps a file's path for the main window's page, which names it by a
   *  token. */
  sessions: SessionStore;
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
  return toolsForFiles([fileKindOf(path.basename(file.path))], deps);
}

/** The tools that take files of these kinds, all at once. */
export function toolsForFiles(
  kinds: FileKind[],
  deps: Pick<ActionDeps, 'externalTools' | 'store'>,
): ToolInfo[] {
  return toolsForKinds(
    kinds,
    fileTools.values(),
    enabledExternal(deps.externalTools),
    deps.store.kindUse(commonKind(kinds)),
    Date.now(),
  );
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
    deps.finder.preview(id) !== null,
});

/** The file behind a file's or an output's row. */
const fileOf = (itemId: string, deps: ActionDeps): FoundFile | undefined =>
  deps.files.lookup(itemId) ?? deps.outputs.lookup(itemId);

/** The second ↵ Move to Trash needs: asked for here, not only by the page. */
const trashConfirm = new Confirm();

/** The tools main knows, by id: the same manifests the page lists. */
const toolIds = new Set(loadRequirements().keys());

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
  // A file's use isn't remembered: files rank by name and date, and their
  // paths are best not kept.
  if (run.kind === 'file') return runFile(run, deps);
  // Nor a copied link's or Finder's selection's: they are offered whenever
  // there is one.
  if (run.kind === 'context') {
    const attached = deps.finder.preview(run.itemId);
    if (attached) {
      deps.panel.preview(attached);
      return { kind: 'done', hide: false };
    }
    const selected = deps.finder.lookup(run.itemId);
    if (selected === 'refused') return openAutomationSettings(deps);
    if (selected) return openFilesInTool(selected.tool, selected.paths, deps);
    const link = deps.copiedLink.lookup(run.itemId);
    if (!link) throw new Error('There’s no copied link');
    return openInMainWindow('/download-video', deps, { link });
  }
  // Nor what is done with other text, which says nothing of what it finds.
  if (run.kind === 'fallback') {
    const url = fallbackUrl(run.itemId, run.query);
    if (!url) throw new Error('Type something first');
    await deps.panel.hide();
    await shell.openExternal(url);
    return { kind: 'done', hide: true };
  }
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
  deps.store.recordUse(itemId, run.query, weight);
  return result;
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
  const tools =
    item.kind === 'file' ? toolsFor(fileOf(item.itemId, deps), deps) : [];
  return describeActions(item, tools);
}

/**
 * Shows something in Finder, with Finder in front. The launcher never makes
 * Offlane the active app, and from there shell.showItemInFolder selects it
 * in a Finder that stays behind; `open -R` brings Finder forward.
 */
function reveal(target: string): Promise<void> {
  return new Promise((resolve) =>
    execFile('/usr/bin/open', ['-R', target], { timeout: 5000 }, (error) => {
      if (error) shell.showItemInFolder(target);
      resolve();
    }),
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
async function openFilesInTool(
  tool: ToolInfo,
  paths: readonly string[],
  deps: ActionDeps,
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
  const result = await openInMainWindow(`/${tool.id}`, deps, { items });
  deps.store.recordKind(commonKind(kindsOf(paths)), tool.id);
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

/** Runs an app command (see APP_COMMANDS). */
async function runCommand(
  run: Extract<CheckedRun, { kind: 'command' }>,
  deps: ActionDeps,
): Promise<RunResult> {
  const id: CommandId = run.id;
  switch (id) {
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
      await deps.panel.hide();
      return {
        kind: 'done',
        hide: true,
        toast: countNote(jobs, 'Paused', 'No downloads to pause'),
      };
    }
    case 'command:resume-downloads': {
      const jobs = deps.manager.list().filter((job) => job.status === 'paused');
      for (const job of jobs) deps.manager.resume(job.id);
      await deps.panel.hide();
      return {
        kind: 'done',
        hide: true,
        toast: countNote(jobs, 'Resumed', 'No downloads to resume'),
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
async function openInMainWindow(
  path: string,
  deps: ActionDeps,
  {
    background = false,
    items,
    link,
  }: { background?: boolean; items?: SavedFile[]; link?: string } = {},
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
    ...(link && { link }),
  };
  const { webContents } = window;
  const send = () => webContents.send(APP_OPEN, request);
  // A window just created (or reloading) can't take it until it has loaded;
  // its preload then keeps it until the page is listening.
  if (webContents.isLoading()) webContents.once('did-finish-load', send);
  else send();
  return { kind: 'done', hide: true };
}
