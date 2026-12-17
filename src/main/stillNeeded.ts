// SPDX-License-Identifier: GPL-3.0-or-later
// What this Mac still needs once an Offlane folder from another Mac is
// opened on it, for the main window's page: the list, a page at a time,
// and each thing's button. The core works the list out
// (`folder.stillNeeded`); main tells the page words, and keeps what each
// button does for the page it told, by the thing's key.
//
// A press does only what the core listed for that key, for that page:
// downloading a toolkit, opening System Settings at the permission's own
// pane, showing the launcher, or searching the App Store for an app. The
// rest (the Recipes page, Settings › Keys and Names) is the page's to show,
// and main answers only where. Nothing is done until the person presses.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain, WebContents } from 'electron';

import type { StillNeededPress } from 'offlane-core/shared/folder/stillNeeded';
import {
  appStoreSearch,
  cursorParam,
  keyParam,
  MAX_STILL_NEEDED,
  NOTHING_TO_PRESS,
  pressPlace,
  STILL_NEEDED_IPC,
  STILL_NEEDED_PAGE_SIZE,
  type StillNeededPageView,
  type StillNeededPressed,
  stillNeededPageOf,
} from '../shared/stillNeeded';
import { callForPage, type MethodTable, screenHandlers } from './ipc/adapter';

export type StillNeededIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  registry: MethodTable;
  appOrigin: string;
  /** Opens a link in the app macOS gives it to: System Settings or the
   *  App Store, here. */
  openExternal: (url: string) => Promise<void>;
  /** Shows the launcher as its hotkey does. */
  showLauncher: () => void;
};

export interface StillNeededIpc {
  /** Forgets what was kept for a page that went. */
  forgetPage(page: number): void;
}

/** How long a press of Download waits for the core to refuse the download
 *  before it answers that the download has started. */
const DOWNLOAD_STARTS_MS = 1000;

/** A thing's button, as kept for the page that was shown it, with its
 *  title, which an app's search is made with. */
type Kept = { press: StillNeededPress; title: string };

export function registerStillNeededIpc(
  deps: StillNeededIpcDeps,
): StillNeededIpc {
  const { registry } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });

  /** Each page's buttons, by key, from the pages of the list it was told
   *  since it last asked for the first. */
  const shown = new Map<number, Map<string, Kept>>();

  handleFrom(
    STILL_NEEDED_IPC.list,
    async (page: WebContents, raw: unknown): Promise<StillNeededPageView> => {
      const cursor = cursorParam(raw);
      const answer = await callForPage(registry, page, 'folder.stillNeeded', {
        ...(cursor !== undefined && { cursor }),
        limit: STILL_NEEDED_PAGE_SIZE,
      });
      const { page: view, presses } = stillNeededPageOf(answer);
      // The first page starts the list afresh: what was done since has
      // dropped off it, and its buttons with it.
      const kept =
        cursor === undefined ? new Map<string, Kept>() : shown.get(page.id);
      const into = kept ?? new Map<string, Kept>();
      for (const item of view.items) {
        const press = presses.get(item.key);
        if (press === undefined || into.size >= MAX_STILL_NEEDED) continue;
        into.set(item.key, { press, title: item.title });
      }
      shown.set(page.id, into);
      return view;
    },
  );

  handleFrom(
    STILL_NEEDED_IPC.press,
    async (page: WebContents, raw: unknown): Promise<StillNeededPressed> => {
      const key = keyParam(raw);
      const kept = shown.get(page.id)?.get(key);
      if (kept === undefined) throw new Error(NOTHING_TO_PRESS);
      const { press } = kept;
      const place = pressPlace(press);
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
        // A script is approved as it is first run from the launcher, and a
        // quicklink's folder is changed there.
        case 'review-script':
        case 'choose-folder':
          deps.showLauncher();
          break;
        default:
          throw new Error(NOTHING_TO_PRESS);
      }
      return { go: null };
    },
  );

  return { forgetPage: (page) => void shown.delete(page) };
}
