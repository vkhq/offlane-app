// SPDX-License-Identifier: GPL-3.0-or-later
// The Record Screen page's messages and the recording bar's, answered by
// the follower (see follow.ts). Everything a page sends is checked here for
// shape before the core is asked, which checks it again; the bar's presses
// count only from the bar's own window, never from the launcher's panel,
// which is the same page.
//
// No Electron import: the handlers are passed in, so unit tests drive this
// with fakes.
import {
  isRecordAct,
  RECORD_SCREEN_IPC,
  type RecordAct,
  soundChangeOf,
  startOf,
} from '../../shared/recordScreen';
import type { RecordingFollower } from './follow';

/** The page a message came from, by its window's number. */
type Page = { id: number };

export interface RecordScreenIpcDeps {
  /** Answers one of the main window's page's invokes. */
  handleFrom: (
    channel: string,
    fn: (page: Page, ...args: unknown[]) => unknown,
  ) => void;
  /** Takes one of the launcher page's one-way messages. */
  onFromLauncher: (
    channel: string,
    fn: (page: Page, ...args: unknown[]) => unknown,
  ) => void;
  /** The main window's page's number, while there is one. */
  mainPage: () => number | null;
  /** The bar's page's number, while it has a window. */
  barPage: () => number | null;
  follower: Pick<
    RecordingFollower,
    'pageState' | 'setSound' | 'start' | 'cancel' | 'act' | 'failed'
  >;
  log: (line: string, error: unknown) => void;
}

export function registerRecordScreenIpc(deps: RecordScreenIpcDeps): void {
  const { follower } = deps;
  /** Only the main window's page records the screen: not Pad's, nor a
   *  window of its own that the same page might be in. */
  const fromMain = (page: Page) => {
    if (deps.mainPage() !== page.id) throw new Error('Forbidden');
  };

  deps.handleFrom(RECORD_SCREEN_IPC.state, (page) => {
    fromMain(page);
    return follower.pageState();
  });
  deps.handleFrom(RECORD_SCREEN_IPC.setOptions, (page, change) => {
    fromMain(page);
    return follower.setSound(soundChangeOf(change));
  });
  deps.handleFrom(RECORD_SCREEN_IPC.start, (page, target, sound) => {
    fromMain(page);
    return follower.start(startOf(target, sound));
  });
  deps.handleFrom(RECORD_SCREEN_IPC.cancel, async (page) => {
    fromMain(page);
    await follower.cancel();
  });
  const acts = [
    [RECORD_SCREEN_IPC.pause, 'pause'],
    [RECORD_SCREEN_IPC.resume, 'resume'],
    [RECORD_SCREEN_IPC.stop, 'stop'],
  ] as const;
  for (const [channel, act] of acts) {
    deps.handleFrom(channel, (page) => {
      fromMain(page);
      return follower.act(act);
    });
  }
  deps.onFromLauncher(RECORD_SCREEN_IPC.barAct, (page, act) => {
    if (isRecordAct(act)) barPressed(page, act);
  });

  /** A press on the bar, taken only from the bar's own window. */
  function barPressed(page: Page, act: RecordAct) {
    if (deps.barPage() !== page.id) return;
    follower.act(act).catch((error: unknown) => {
      deps.log(`The recording couldn’t be told to ${act}:`, error);
      // The core's words are the person's to read: none holds a path.
      follower.failed(
        error instanceof Error ? error.message : 'That didn’t work',
      );
    });
  }
}
