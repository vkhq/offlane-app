// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs once an Offlane folder from another Mac is
// opened on it, for the main window's page: the list, a page at a time,
// and each thing's button. The core works the list out
// (`folder.stillNeeded`); main tells the page words, and keeps what each
// button does for the part of the page it told (the screen, or Settings'
// row), by the thing's key. Each part asks afresh on its own, so one never
// takes away the buttons another still shows.
//
// A press does only what the core listed for that key, for that part:
// downloading a toolkit, opening System Settings at the permission's own
// pane, showing the app's own launcher at the thing (`launcher.showItem`:
// a script's row alone, or a quicklink's form with its folder being
// chosen), or searching the App Store for an app. The rest (the Recipes
// page, Settings › Keys and Names) is the page's to show, and main answers
// only where. Nothing is done until the person presses. While the native
// launcher is in use, nothing is offered that would show the app's own.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import type { StillNeededPress } from 'offlane-core/shared/folder/stillNeeded';
import {
  appStoreSearch,
  callerParam,
  cursorParam,
  keyParam,
  LAUNCHER_NOT_SHOWN,
  launcherShowOf,
  MAX_CALLERS,
  MAX_STILL_NEEDED,
  NOTHING_TO_PRESS,
  pressPlace,
  scriptsHeldOf,
  STILL_NEEDED_IPC,
  STILL_NEEDED_PAGE_SIZE,
  type StillNeededPageView,
  type StillNeededPressed,
  stillNeededPageOf,
} from '../shared/stillNeeded';
import { folderPathOf, pickOf } from '../shared/offlaneFolder';
import { callForPage, type MethodTable, screenHandlers } from './ipc/adapter';

export type StillNeededIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: MethodTable;
  appOrigin: string;
  /** Opens a link in the app macOS gives it to: System Settings or the
   *  App Store, here. */
  openExternal: (url: string) => Promise<void>;
  /** Whether the native launcher is the one in use. */
  nativeLauncher: () => boolean;
  /** Whether the app's own launcher has a panel to show things in now:
   *  it is on, and not stood down for the native one. */
  launcherShowable: () => boolean;
};

export interface StillNeededIpc {
  /** Forgets what was kept for a page that went. */
  forgetPage(page: number): void;
}

/** How long a press of Download waits for the core to refuse the download
 *  before it answers that the download has started. */
const DOWNLOAD_STARTS_MS = 1000;

/** A thing's button, as kept for the page that was shown it, with its
 *  title, which an app's search in the App Store is made with. */
type Kept = { press: StillNeededPress; title: string };

export function registerStillNeededIpc(
  deps: StillNeededIpcDeps,
): StillNeededIpc {
  const { registry } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });

  /** Each page's buttons, by the part of it that asked and then by key,
   *  from the pages of the list that part was told since it last asked
   *  for the first. The part asked of last is last. */
  const shown = new Map<number, Map<string, Map<string, Kept>>>();

  /** The buttons kept for `caller` on `page`, made where `fresh`: past the
   *  most callers kept, the one asked of longest ago is let go of. */
  const keptFor = (page: number, caller: string, fresh: boolean) => {
    const callers = shown.get(page) ?? new Map<string, Map<string, Kept>>();
    shown.set(page, callers);
    const was = callers.get(caller);
    callers.delete(caller);
    const kept = fresh || was === undefined ? new Map<string, Kept>() : was;
    callers.set(caller, kept);
    for (const old of callers.keys()) {
      if (callers.size <= MAX_CALLERS) break;
      callers.delete(old);
    }
    return kept;
  };

  /**
   * How many scripts the folder in use holds while script commands are off
   * on this Mac, which leaves them all off: the core lists only scripts
   * that are on and wait to be approved. The folder's scripts are counted
   * as the core judges the folder, which changes nothing. 0 where script
   * commands are on, or anything couldn't be read.
   */
  const scriptsOff = async (page: WebContents): Promise<number> => {
    try {
      const settings = await callForPage<{ scriptsFolder?: unknown } | null>(
        registry,
        page,
        'launcher.settings.get',
      );
      if (settings?.scriptsFolder !== null) return 0;
      const folder = folderPathOf(
        await callForPage(registry, page, 'folder.state'),
      );
      if (folder === null) return 0;
      const answer = await callForPage(registry, page, 'folder.choose', {
        path: folder,
      });
      const pick = pickOf(answer);
      return pick?.use === 'open' ? scriptsHeldOf(pick.inside) : 0;
    } catch {
      return 0;
    }
  };

  handleFrom(
    STILL_NEEDED_IPC.list,
    async (
      page: WebContents,
      rawCaller: unknown,
      raw: unknown,
    ): Promise<StillNeededPageView> => {
      const caller = callerParam(rawCaller);
      const cursor = cursorParam(raw);
      const answer = await callForPage(registry, page, 'folder.stillNeeded', {
        ...(cursor !== undefined && { cursor }),
        limit: STILL_NEEDED_PAGE_SIZE,
      });
      const { page: view, presses } = stillNeededPageOf(answer, {
        launcher: !deps.nativeLauncher(),
      });
      if (cursor === undefined) view.scriptsOff = await scriptsOff(page);
      // The first page starts this caller's list afresh: what was done
      // since has dropped off it, and its buttons with it. Other callers'
      // stay as they were.
      const into = keptFor(page.id, caller, cursor === undefined);
      for (const item of view.items) {
        const press = presses.get(item.key);
        if (press === undefined || into.size >= MAX_STILL_NEEDED) continue;
        into.set(item.key, { press, title: item.title });
      }
      return view;
    },
  );

  handleFrom(
    STILL_NEEDED_IPC.press,
    async (
      page: WebContents,
      rawCaller: unknown,
      raw: unknown,
    ): Promise<StillNeededPressed> => {
      const caller = callerParam(rawCaller);
      const key = keyParam(raw);
      const kept = shown.get(page.id)?.get(caller)?.get(key);
      if (kept === undefined) throw new Error(NOTHING_TO_PRESS);
      const { press } = kept;
      const place = pressPlace(press);
      if (place === 'launcher') {
        // Shown by the thing's id, which the core turns into the view its
        // screen shows. The native launcher may have been turned on since
        // the list was asked for: it isn't shown, then. One the core says
        // isn't in the launcher any more is refused in its words, which
        // the row says.
        const asked = launcherShowOf(press);
        if (asked === null) throw new Error(NOTHING_TO_PRESS);
        if (deps.nativeLauncher() || !deps.launcherShowable()) {
          throw new Error(LAUNCHER_NOT_SHOWN);
        }
        const answer = await callForPage<{ shown?: unknown } | null>(
          registry,
          page,
          'launcher.showItem',
          asked,
        );
        if (answer?.shown !== true) throw new Error(LAUNCHER_NOT_SHOWN);
        return { go: 'launcher' };
      }
      // Keys and Names is shown at the item's own row.
      if (place === 'keys' && press.do === 'change-hotkey') {
        return { go: place, item: press.itemId };
      }
      if (place !== 'main') return { go: place };
      switch (press.do) {
        case 'download': {
          // The core downloads it as Settings › Toolkits would, and the
          // list says it is under way the next time it is asked. The core
          // answers only once the whole toolkit is in, which can take
          // minutes, so the press answers once it has started: a refusal
          // straight away is said, and a failure later shows in the list
          // and in Settings › Toolkits.
          const download = callForPage(registry, page, 'toolkits.install', {
            id: press.toolkit,
          });
          download.catch(() => {});
          let timer: ReturnType<typeof setTimeout> | undefined;
          const started = new Promise<void>((resolve) => {
            timer = setTimeout(resolve, DOWNLOAD_STARTS_MS);
          });
          try {
            await Promise.race([download, started]);
          } finally {
            clearTimeout(timer);
          }
          break;
        }
        case 'open-settings':
          await deps.openExternal(press.url);
          break;
        case 'find-app':
          await deps.openExternal(appStoreSearch(kept.title));
          break;
        default:
          throw new Error(NOTHING_TO_PRESS);
      }
      return { go: null };
    },
  );

  return { forgetPage: (page) => void shown.delete(page) };
}
