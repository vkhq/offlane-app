import { app, type BrowserWindow, shell } from 'electron';

import {
  type CheckedRun,
  checkItemId,
  checkRunRequest,
  type CommandId,
  describeActions,
  ITEM_ACTIONS,
} from '../../shared/launcher/commands';
import {
  type ActionDescriptor,
  APP_OPEN,
  type OpenRequest,
  type RunResult,
} from '../../shared/launcher/types';
import type { JobStatus } from '../../shared/types';
import type { DownloadManager } from '../downloads/manager';
import { loadRequirements } from '../tools/registry';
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
}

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
  const run = checkRunRequest(request, toolIds);
  if (!run) throw new Error('Unknown item or action');
  const { itemId } = run;
  if (run.action === 'reset-ranking') {
    deps.store.forget(itemId);
    // The panel stays open, so the list can be seen to change.
    return { kind: 'done', hide: false, toast: 'Ranking reset' };
  }
  // Its use is remembered (frecency) once it has worked: fully for what ↵
  // does, a little less for other actions. Quit's before, as the app is
  // gone by then.
  const weight = run.action === ITEM_ACTIONS[run.kind][0] ? 1 : 0.7;
  const record = () => deps.store.recordUse(itemId, run.query, weight);
  if (itemId === 'command:quit') record();
  const result =
    run.kind === 'tool'
      ? await openInMainWindow(`/${run.toolId}`, deps, {
          background: run.action === 'open-background',
        })
      : await runCommand(run, deps);
  if (itemId !== 'command:quit') record();
  return result;
}

/** Every action for an item, for the ⌘K panel. Throws for an unknown id. */
export function listActions(
  request: unknown,
  _deps: ActionDeps,
): ActionDescriptor[] {
  const itemId =
    request && typeof request === 'object' && 'itemId' in request
      ? request.itemId
      : undefined;
  const item = checkItemId(itemId, toolIds);
  if (!item) throw new Error('Unknown item');
  return describeActions(item);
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
    case 'command:quit':
      await deps.panel.hide();
      app.quit();
      return { kind: 'done', hide: true };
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
  { background = false } = {},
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

  const request: OpenRequest = background ? { path, background } : { path };
  const { webContents } = window;
  const send = () => webContents.send(APP_OPEN, request);
  // A window just created (or reloading) can't take it until it has loaded;
  // its preload then keeps it until the page is listening.
  if (webContents.isLoading()) webContents.once('did-finish-load', send);
  else send();
  return { kind: 'done', hide: true };
}
