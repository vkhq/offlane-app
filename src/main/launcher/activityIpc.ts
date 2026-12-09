// SPDX-License-Identifier: GPL-3.0-or-later
// The Activity Board's messages to main. The board is a window of the main
// window's page, so only that page may send them, checked by its URL. Its
// readings come from the core's launcher methods, called for the page that
// asks: the board asks for the latest every second or so while it shows,
// which keeps the core reading the Mac, and says when it is out of sight.
// A page that goes, or loads afresh, stops its board with it, so nothing
// is left reading the Mac for a window no longer there. What the core says
// is checked, and apps' paths stay here: a page is told names and values.
// No Electron value is imported, so unit tests drive this with fakes.
import type { LauncherMethodName } from 'offlane-core/shared/core/launcherApi';
import {
  ACTIVITY_IPC,
  type BoardHistoryPage,
  type BoardLive,
  historyOf,
  historyParams,
  liveOf,
} from '../../shared/launcher/activityBoard';
import { callForPage, type MethodTable } from '../ipc/adapter';
import { type ChannelIpc, fromOrigin } from './ipc';

/** The board's messages that reach a method, each by the one it calls. */
export const ACTIVITY_METHODS = {
  [ACTIVITY_IPC.live]: 'launcher.activity.watch',
  [ACTIVITY_IPC.stop]: 'launcher.activity.watch',
  [ACTIVITY_IPC.history]: 'launcher.activity.history',
} as const satisfies Record<
  Exclude<
    (typeof ACTIVITY_IPC)[keyof typeof ACTIVITY_IPC],
    typeof ACTIVITY_IPC.open
  >,
  LauncherMethodName
>;

/** The page a message came from, as far as the board needs it: its
 *  number, and word of it going or loading afresh. */
export interface BoardPage {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(event: 'did-navigate', listener: () => void): unknown;
}

export interface ActivityIpcDeps {
  ipcMain: ChannelIpc;
  /** The methods, the launcher's among them, which every request calls. */
  registry: MethodTable;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  /** Opens the board's window, or brings it forward. */
  open: () => void;
  /** Lets go of everything a page that went held of the core's, once its
   *  board has been stopped. */
  letGo?: (page: number) => void;
  log?: (line: string) => void;
}

/** What the board's messages leave behind: whether a page has a board
 *  reading the Mac, for tests. */
export interface ActivityIpc {
  watching(page: number): boolean;
}

export function registerActivityIpc(deps: ActivityIpcDeps): ActivityIpc {
  const { registry, log = (line) => console.error(line) } = deps;
  const { handle, handleFrom } = fromOrigin(deps.appOrigin, deps.ipcMain);
  const methods = ACTIVITY_METHODS;
  /** The pages that have a board reading the Mac now. */
  const watching = new Set<number>();
  /** The pages already followed, to stop their board as they go. */
  const followed = new Set<number>();

  /** Stops a page's board; nothing is asked of the core for a page that
   *  has none. Never rejects. */
  const stop = async (page: Pick<BoardPage, 'id'>): Promise<void> => {
    if (!watching.delete(page.id)) return;
    try {
      await callForPage(registry, page, methods[ACTIVITY_IPC.stop], {
        on: false,
      });
    } catch (error) {
      log(
        `[activity] The board couldn’t be stopped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  /** Stops a page's board as it goes, or as it loads something else. */
  const follow = (page: BoardPage) => {
    if (followed.has(page.id)) return;
    followed.add(page.id);
    const id = page.id;
    page.once('destroyed', () => {
      followed.delete(id);
      void stop({ id }).then(() => deps.letGo?.(id));
    });
    page.on('did-navigate', () => void stop({ id }));
  };

  // The latest reading. Asked again and again while the board shows: the
  // core counts the board open on each, and a page whose board was
  // stopped elsewhere starts it again by asking.
  handleFrom(ACTIVITY_IPC.live, async (page): Promise<BoardLive | null> => {
    const sender = page as unknown as BoardPage;
    follow(sender);
    watching.add(sender.id);
    return liveOf(
      await callForPage(registry, sender, methods[ACTIVITY_IPC.live], {
        on: true,
      }),
    );
  });
  handleFrom(ACTIVITY_IPC.stop, (page) => stop(page));
  // A page of the day's history: from the start, or after a time the page
  // names, which is checked before the core is asked.
  handleFrom(
    ACTIVITY_IPC.history,
    async (page, after: unknown): Promise<BoardHistoryPage> =>
      historyOf(
        await callForPage(
          registry,
          page,
          methods[ACTIVITY_IPC.history],
          historyParams(after),
        ),
      ),
  );
  handle(ACTIVITY_IPC.open, () => deps.open());

  return { watching: (page) => watching.has(page) };
}
