// SPDX-License-Identifier: GPL-3.0-or-later
// Make Notes, for the main window's page and Record Meeting's window, which
// is the same page on a route of its own. The core writes the notes, keeps
// them a while and does what is asked with them (`meetingNotes.*`); each
// channel here is one of its methods, asked as the page, with what the
// page sent checked first and again by the core, and what the core
// answered checked before the page is told it.
//
// Making notes can take minutes, so it is the one call a page can stop:
// main holds the call's signal for the page that asked, and Cancel, the
// page going, or it loading afresh stops it. Open in Pad shows the page the
// core made in Pad's window; a moment of a recording plays in the
// Recordings page, as one Search Recordings found does.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import {
  addedOf,
  type MeetingNotes,
  MEETING_NOTES_IPC,
  meetingNotesOf,
  notesParam,
  notesStateOf,
  onParam,
  padPageOf,
  playParams,
  recordingParam,
  remindedOf,
  remindParams,
  reminderOf,
} from '../shared/meetingNotes';
import {
  appContext,
  callForPage,
  type ipcAdapter,
  type MethodTable,
  screenHandlers,
} from './ipc/adapter';

/** The page a message came from, as far as making notes needs it: its
 *  number, and word of it going or loading afresh. */
export interface NotesPage {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(event: 'did-navigate', listener: () => void): unknown;
}

export type MeetingNotesIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** Answers a channel with the method the table of channels names. */
  ipcHandle: ReturnType<typeof ipcAdapter>;
  registry: MethodTable;
  appOrigin: string;
  /** Shows Pad's window at one of its pages. */
  openPad: (page: string) => void;
  /** Opens a page in the main window, as the launcher does. */
  show: (request: OpenRequest) => Promise<void>;
};

export interface MeetingNotesIpc {
  /** Whether a page is making notes now, for tests. */
  making(page: number): boolean;
}

export function registerMeetingNotesIpc(
  deps: MeetingNotesIpcDeps,
): MeetingNotesIpc {
  const { ipcHandle, registry } = deps;
  const { handleFrom } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  /** The notes each page is making, by the page's number. */
  const making = new Map<number, AbortController>();
  /** The pages already followed, to stop their notes as they go. */
  const followed = new Set<number>();

  const stopFor = (page: number) => {
    making.get(page)?.abort();
    making.delete(page);
  };

  const follow = (page: NotesPage) => {
    if (followed.has(page.id)) return;
    followed.add(page.id);
    const { id } = page;
    page.once('destroyed', () => {
      followed.delete(id);
      stopFor(id);
    });
    page.on('did-navigate', () => stopFor(id));
  };

  ipcHandle(
    MEETING_NOTES_IPC.state,
    'meetingNotes.state',
    undefined,
    notesStateOf,
  );
  // Off, the core stops notes being made and forgets every set it made.
  ipcHandle(MEETING_NOTES_IPC.set, 'meetingNotes.set', onParam, notesStateOf);
  ipcHandle(
    MEETING_NOTES_IPC.reminder,
    'meetings.recordingReminder',
    undefined,
    reminderOf,
  );
  ipcHandle(
    MEETING_NOTES_IPC.reminderSeen,
    'meetings.recordingReminderSeen',
    undefined,
    reminderOf,
  );
  // A first reminder may have macOS ask for Reminders: only ever as the
  // person pressed Remind Me.
  ipcHandle(
    MEETING_NOTES_IPC.remind,
    'meetingNotes.remind',
    remindParams,
    remindedOf,
  );
  ipcHandle(
    MEETING_NOTES_IPC.addToFolder,
    'meetingNotes.addToFolder',
    notesParam,
    addedOf,
  );

  // One set of notes at a time for each page; the core refuses a second
  // anywhere, in its own words.
  handleFrom(
    MEETING_NOTES_IPC.make,
    async (sender, recording: unknown): Promise<MeetingNotes> => {
      const params = recordingParam(recording);
      const page = sender as unknown as NotesPage;
      follow(page);
      stopFor(page.id);
      const stop = new AbortController();
      making.set(page.id, stop);
      try {
        const outcome = await registry.call(
          'meetingNotes.make',
          { ...appContext(page), signal: stop.signal },
          params,
        );
        if ('error' in outcome) throw new Error(outcome.error.message);
        const notes = meetingNotesOf(outcome.result);
        if (!notes) throw new Error('Notes couldn’t be made. Try again.');
        return notes;
      } finally {
        if (making.get(page.id) === stop) making.delete(page.id);
      }
    },
  );

  handleFrom(MEETING_NOTES_IPC.cancel, (sender) => {
    stopFor(sender.id);
  });

  handleFrom(MEETING_NOTES_IPC.openInPad, async (sender, notes: unknown) => {
    const answer = await callForPage(
      registry,
      sender,
      'meetingNotes.openInPad',
      notesParam(notes),
    );
    const page = padPageOf(answer);
    if (page === null) throw new Error('Pad couldn’t open these notes.');
    deps.openPad(page);
  });

  // Only a recording of the library, by its id, and a time: the page never
  // names a page to open.
  handleFrom(MEETING_NOTES_IPC.play, async (_sender, recording, at) => {
    const moment = playParams(recording, at);
    await deps.show({ path: '/recordings', moment });
  });

  return { making: (page) => making.has(page) };
}
