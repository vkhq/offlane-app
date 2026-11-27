import { app, type BrowserWindow } from 'electron';

import { APP_OPEN, type OpenRequest } from '../../shared/launcher/types';
import { loadRequirements } from '../tools/registry';
import type { PanelControl } from './window';

/** What running an item needs from the rest of main. */
export interface ActionDeps {
  panel: PanelControl;
  getMainWindow: () => BrowserWindow | null;
  /** Opens the main window (after it was closed); it is then the one
   *  getMainWindow answers. */
  createMainWindow: () => void;
}

/** The tools main knows, by id: the same manifests the page lists. */
const toolIds = new Set(loadRequirements().keys());

/** An item id the page may ask to run, checked before anything is done. */
const TOOL_ITEM = /^tool:([a-z0-9-]{1,64})$/;

/**
 * Runs a launcher item, picked by its id. The page only ever names an item;
 * main decides what that means. Throws for an id it doesn't know.
 */
export async function runItem(
  itemId: unknown,
  deps: ActionDeps,
): Promise<void> {
  const match = typeof itemId === 'string' ? TOOL_ITEM.exec(itemId) : null;
  if (!match || !toolIds.has(match[1])) throw new Error('Unknown item');
  await openTool(match[1], deps);
}

/**
 * Opens a tool in a new tab of the main window and brings Offlane to the
 * front: the panel goes, the main window comes back if it was closed, and
 * its page is told which tool to open.
 */
export async function openTool(
  toolId: string,
  deps: ActionDeps,
): Promise<void> {
  // The panel goes first. Bringing the main window forward at the same
  // time would hold up the panel's page as it clears itself.
  await deps.panel.hide();
  let window = deps.getMainWindow();
  if (!window) {
    deps.createMainWindow();
    window = deps.getMainWindow();
  }
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  // The panel never made Offlane the active app, so focusing a window alone
  // would leave the app that was in front still there.
  app.focus({ steal: true });

  const request: OpenRequest = { toolId };
  const { webContents } = window;
  const send = () => webContents.send(APP_OPEN, request);
  // A window just created (or reloading) can't take it until it has loaded;
  // its preload then keeps it until the page is listening.
  if (webContents.isLoading()) webContents.once('did-finish-load', send);
  else send();
}
