// SPDX-License-Identifier: GPL-3.0-or-later
// Record Meeting's window, for main. The meeting is the core's to record
// (`meetings.*`): it mixes the streams, writes the transcript and keeps both
// in the Recordings Library. Each channel here is one of its methods, asked
// as the window's page; what the page sent is checked for shape before the
// core is asked, which checks it again, and what the core answers is
// checked before the page is told it.
//
// A meeting outlives its window. A window that goes, or loads afresh, while
// its meeting is being recorded ends it as Stop would, and it is kept: the
// core does so too when the page's own connection closes, and asking twice
// gives the same answer. A take that couldn't be made a recording is held
// here, never handed to the page, and opened in a tool only when the page
// asks.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import type { SavedFile } from 'offlane-core/shared/types';
import {
  appendParams,
  beginParams,
  linePageOf,
  linesParams,
  MEETING_IPC,
  type MeetingDone,
  meetingDoneOf,
  meetingIdParams,
  meetingStateOf,
  shownParam,
} from '../shared/meetings';
import {
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** The tool a take that couldn't be kept is offered to, so it isn't lost:
 *  the one the Recordings Library offers too. */
export const MEETING_RESCUE_TOOL = 'convert-audio';

/** The page a message came from, as far as a meeting needs it: its number,
 *  and word of it going or loading afresh. */
export interface MeetingPage {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(event: 'did-navigate', listener: () => void): unknown;
}

export type MeetingsIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** Opens the window, or brings it forward. */
  open: () => void;
  /** Opens a page in the main window, as the launcher does. */
  show: (request: OpenRequest) => Promise<void>;
  /** Lets go of everything a page that went held of the core's, once its
   *  meeting has been ended. */
  letGo?: (page: number) => void;
  log?: (line: string) => void;
};

export interface MeetingsIpc {
  /** The meeting a page is recording, for tests. */
  recording(page: number): string | null;
}

export function registerMeetingsIpc(deps: MeetingsIpcDeps): MeetingsIpc {
  const { ipcHandle, registry, log = (line) => console.error(line) } = deps;
  const { handleFrom, handle } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  /** The meeting each page started and hasn't ended, by its id. */
  const meetings = new Map<number, string>();
  /** What each page's last meeting became: its take where one was handed
   *  back, and whether a recording was made. */
  const ended = new Map<
    number,
    { recording: boolean; take: SavedFile | null }
  >();
  /** The pages already followed, to end their meeting as they go. */
  const followed = new Set<number>();

  /** Ends the meeting `page` is recording, keeping it. Never rejects. */
  const endFor = async (page: number): Promise<void> => {
    const id = meetings.get(page);
    if (id === undefined) return;
    meetings.delete(page);
    try {
      await callForPage(registry, { id: page }, 'meetings.finish', { id });
    } catch (error) {
      log(
        `[meeting] The meeting couldn’t be ended as its window went: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const follow = (page: MeetingPage) => {
    if (followed.has(page.id)) return;
    followed.add(page.id);
    const { id } = page;
    page.once('destroyed', () => {
      followed.delete(id);
      ended.delete(id);
      void endFor(id)
        .then(() => deps.letGo?.(id))
        .catch((error: unknown) => {
          log(
            `[meeting] A window’s page couldn’t be let go of: ${String(error)}`,
          );
        });
    });
    page.on('did-navigate', () => void endFor(id));
  };

  ipcHandle(MEETING_IPC.state, 'meetings.state', undefined, meetingStateOf);
  ipcHandle(MEETING_IPC.lines, 'meetings.lines', linesParams, linePageOf);
  ipcHandle(MEETING_IPC.append, 'meetings.append', appendParams);

  handleFrom(MEETING_IPC.begin, async (sender, rate: unknown, sources) => {
    const page = sender as unknown as MeetingPage;
    const params = beginParams(rate, sources);
    follow(page);
    const state = meetingStateOf(
      await callForPage(registry, page, 'meetings.begin', params),
    );
    if (state.id !== null) meetings.set(page.id, state.id);
    ended.delete(page.id);
    return state;
  });

  handleFrom(
    MEETING_IPC.finish,
    async (page, id: unknown): Promise<MeetingDone> => {
      const params = meetingIdParams(id);
      const answer = await callForPage(
        registry,
        page,
        'meetings.finish',
        params,
      );
      if (meetings.get(page.id) === params.id) meetings.delete(page.id);
      const { done, take } = meetingDoneOf(answer);
      ended.set(page.id, { recording: done.recording !== null, take });
      return done;
    },
  );

  handleFrom(MEETING_IPC.discard, async (page, id: unknown) => {
    const params = meetingIdParams(id);
    await callForPage(registry, page, 'meetings.discard', params);
    if (meetings.get(page.id) === params.id) meetings.delete(page.id);
  });

  handle(MEETING_IPC.open, () => deps.open());

  // What the page's last meeting became, in the main window: the Recordings
  // Library, or the take in a tool that can save it. Only what this page
  // ended is shown, and nothing it names.
  handleFrom(MEETING_IPC.show, async (page, what: unknown) => {
    const shown = shownParam(what);
    const last = ended.get(page.id);
    if (shown === 'recording' && last?.recording) {
      await deps.show({ path: '/recordings' });
      return;
    }
    if (shown === 'take' && last?.take) {
      await deps.show({
        path: `/${MEETING_RESCUE_TOOL}`,
        items: [last.take],
      });
      return;
    }
    throw new Error('There’s nothing to show.');
  });

  return { recording: (page) => meetings.get(page) ?? null };
}
