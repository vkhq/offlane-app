// SPDX-License-Identifier: GPL-3.0-or-later
// Make Notes, as the app draws it: its switch in Settings › Engines, the
// reminder to tell the others before the first meeting is recorded, and
// the notes made from a recording, in Record Meeting's window and on the
// Recordings page. How notes are written, checked against the transcript
// and kept is the core's (offlane-core/shared/meetings/notes.ts and its
// `meetingNotes.*` methods); here are only the page's messages, what main
// checks of what the page and the core send, and the words.
//
// No Electron, Node or React here: main, the preload, the page and the
// unit tests load it.
import type {
  MeetingNotes,
  MeetingNotesState,
  NotePoint,
  NotePointKind,
  RecordingReminder,
} from 'offlane-core/shared/meetings/notes';
import {
  MEETING_NOTES_LIMITS,
  NOTES_HEADINGS,
  NOTES_WORDS,
} from 'offlane-core/shared/meetings/notes';
import { meetingTime } from 'offlane-core/shared/meetings/transcript';
import { isPadId } from 'offlane-core/shared/launcher/pad';

/** The main window's messages for Make Notes. Record Meeting's window is
 *  the main window's page too, on a route of its own. */
export const MEETING_NOTES_IPC = {
  /** Whether it is on, the engine it would use, why it can't now, and
   *  notes being made. */
  state: 'meeting-notes:state',
  /** Turns it on or off, from Settings. */
  set: 'meeting-notes:set',
  /** Makes notes from a recording of the Recordings Library, by its id. */
  make: 'meeting-notes:make',
  /** Stops the notes this page is making. */
  cancel: 'meeting-notes:cancel',
  /** Makes one point a reminder. */
  remind: 'meeting-notes:remind',
  /** Adds the notes to the day's note in the Notes Folder. */
  addToFolder: 'meeting-notes:add-to-folder',
  /** Opens the notes as a new page of Pad, and shows it. */
  openInPad: 'meeting-notes:open-in-pad',
  /** Plays a recording from a moment, in the Recordings page. */
  play: 'meeting-notes:play',
  /** The reminder to tell the others, and whether it is still to show. */
  reminder: 'meeting-notes:reminder',
  /** The reminder was shown, and isn't shown again. */
  reminderSeen: 'meeting-notes:reminder-seen',
} as const;

export type { MeetingNotes, MeetingNotesState, NotePoint, RecordingReminder };

/** What adding the notes to the Notes Folder answers: the note's name. */
export interface NotesAdded {
  name: string;
}

/** What making a point a reminder answers: its title, and the list it
 *  went to. */
export interface PointReminded {
  title: string;
  where: string;
}

/** What the main window's preload exposes as `window.meetingNotes`. */
export interface MeetingNotesApi {
  state(): Promise<MeetingNotesState>;
  set(on: boolean): Promise<MeetingNotesState>;
  /** Resolves with the notes, or rejects in the core's words, "Cancelled."
   *  among them. */
  make(recording: string): Promise<MeetingNotes>;
  cancel(): Promise<void>;
  remind(notes: string, point: number): Promise<PointReminded>;
  addToFolder(notes: string): Promise<NotesAdded>;
  openInPad(notes: string): Promise<void>;
  play(recording: string, at: number): Promise<void>;
  reminder(): Promise<RecordingReminder>;
  reminderSeen(): Promise<RecordingReminder>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalid = () => new Error('Invalid request');

/** A recording's id, as the core makes them. */
const RECORDING_ID = /^[0-9a-f-]{36}$/i;

/** Notes' id, as the core makes them. */
const NOTES_ID = /^[0-9a-f]{32}$/;

/** The highest point number the core takes. */
const MAX_POINT = 1000;

/** The latest moment played from, in seconds: far past any recording. */
const MAX_AT = 1e7;

/** The switch the page sent, checked. */
export function onParam(raw: unknown): { on: boolean } {
  if (typeof raw !== 'boolean') throw invalid();
  return { on: raw };
}

/** A recording of the Recordings Library, by the id the page was given. */
export function recordingParam(raw: unknown): { recording: string } {
  if (typeof raw !== 'string' || !RECORDING_ID.test(raw)) throw invalid();
  return { recording: raw };
}

/** Notes made earlier, by their id. */
export function notesParam(raw: unknown): { notes: string } {
  if (typeof raw !== 'string' || !NOTES_ID.test(raw)) throw invalid();
  return { notes: raw };
}

/** One point of some notes, by both numbers. */
export function remindParams(
  notes: unknown,
  point: unknown,
): { notes: string; point: number } {
  if (
    typeof point !== 'number' ||
    !Number.isSafeInteger(point) ||
    point < 1 ||
    point > MAX_POINT
  ) {
    throw invalid();
  }
  return { ...notesParam(notes), point };
}

/** A recording and a moment in it to play from. */
export function playParams(
  recording: unknown,
  at: unknown,
): { recording: string; at: number } {
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > MAX_AT) {
    throw invalid();
  }
  return { ...recordingParam(recording), at };
}

/** The Pad page the core made, as main opens it; null if it isn't one. */
export function padPageOf(answer: unknown): string | null {
  if (!isRecord(answer)) return null;
  return typeof answer.page === 'string' && isPadId(answer.page)
    ? answer.page
    : null;
}

/** What a reminder made from a point says to the page. */
export function remindedOf(answer: unknown): PointReminded {
  const added = isRecord(answer) && isRecord(answer.added) ? answer.added : {};
  return {
    title: typeof added.title === 'string' ? added.title : '',
    where: typeof added.where === 'string' ? added.where : '',
  };
}

/** What adding to the Notes Folder says to the page. */
export function addedOf(answer: unknown): NotesAdded {
  const added = isRecord(answer) && isRecord(answer.added) ? answer.added : {};
  return { name: typeof added.name === 'string' ? added.name : '' };
}

/** The kinds of point, in the order the notes show them. */
export const POINT_KINDS: readonly {
  kind: NotePointKind;
  key: 'summary' | 'decisions' | 'actions';
}[] = [
  { kind: 'summary', key: 'summary' },
  { kind: 'decision', key: 'decisions' },
  { kind: 'action', key: 'actions' },
];

/** The most points of each kind the core keeps. */
const MOST: Record<NotePointKind, number> = {
  summary: MEETING_NOTES_LIMITS.summary,
  decision: MEETING_NOTES_LIMITS.decisions,
  action: MEETING_NOTES_LIMITS.actions,
};

/** The longest text kept from the core for a title, a note or Markdown. */
const LONGEST = {
  title: 500,
  engine: 100,
  note: 2000,
  markdown: 200_000,
} as const;

const textOf = (value: unknown, most: number): string | null =>
  typeof value === 'string' && value.length <= most ? value : null;

/** One point as the core gave it, or null where it isn't one. */
function pointOf(raw: unknown, kind: NotePointKind): NotePoint | null {
  if (!isRecord(raw)) return null;
  const { id, text, at, lines } = raw;
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    id > MAX_POINT ||
    raw.kind !== kind ||
    typeof text !== 'string' ||
    text.length === 0 ||
    text.length > MEETING_NOTES_LIMITS.point ||
    typeof at !== 'number' ||
    !Number.isFinite(at) ||
    at < 0 ||
    at > MAX_AT
  ) {
    return null;
  }
  const cited = Array.isArray(lines)
    ? lines
        .filter(
          (n): n is number => typeof n === 'number' && Number.isSafeInteger(n),
        )
        .slice(0, MEETING_NOTES_LIMITS.cites)
    : [];
  return { id, kind, text, at, lines: cited };
}

/**
 * The notes the core made, checked before the page is given them: every
 * field of its shape, each point of the kind it is listed under, no more
 * than the core keeps. Null where the answer isn't notes at all.
 */
export function meetingNotesOf(answer: unknown): MeetingNotes | null {
  if (!isRecord(answer)) return null;
  const id = typeof answer.id === 'string' ? answer.id : '';
  const recording =
    typeof answer.recording === 'string' ? answer.recording : '';
  const title = textOf(answer.title, LONGEST.title);
  const engine = textOf(answer.engine, LONGEST.engine);
  const note = textOf(answer.note, LONGEST.note);
  const markdown = textOf(answer.markdown, LONGEST.markdown);
  const made = answer.made;
  if (
    !NOTES_ID.test(id) ||
    !RECORDING_ID.test(recording) ||
    title === null ||
    engine === null ||
    note === null ||
    markdown === null ||
    typeof made !== 'number' ||
    !Number.isFinite(made)
  ) {
    return null;
  }
  const notes: MeetingNotes = {
    id,
    recording,
    title,
    made,
    engine,
    summary: [],
    decisions: [],
    actions: [],
    note,
    markdown,
  };
  for (const { kind, key } of POINT_KINDS) {
    const raw = answer[key];
    if (!Array.isArray(raw)) return null;
    notes[key] = raw
      .map((one) => pointOf(one, kind))
      .filter((one): one is NotePoint => one !== null)
      .slice(0, MOST[kind]);
  }
  return notes;
}

/** How Make Notes stands, as the core answered, checked. */
export function notesStateOf(answer: unknown): MeetingNotesState {
  const raw = isRecord(answer) ? answer : {};
  const making = isRecord(raw.making) ? raw.making : null;
  const count = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? value
      : 0;
  return {
    on: raw.on === true,
    engine: textOf(raw.engine, LONGEST.engine),
    problem: textOf(raw.problem, LONGEST.note),
    making:
      making && typeof making.recording === 'string'
        ? {
            recording: making.recording,
            done: count(making.done),
            total: Math.max(1, count(making.total)),
          }
        : null,
  };
}

/** The reminder before the first recording, as the core answered. */
export function reminderOf(answer: unknown): RecordingReminder {
  const raw = isRecord(answer) ? answer : {};
  return {
    show: raw.show === true,
    title: textOf(raw.title, LONGEST.title) ?? '',
    text: textOf(raw.text, LONGEST.note) ?? '',
  };
}

/** A kind of point's heading: Summary, Decisions, To Do. */
export const headingOf = (kind: NotePointKind) => NOTES_HEADINGS[kind];

/** Where a point was said, as the notes show it: "0:12:03". */
export const pointTime = (at: number) => meetingTime(at * 1000);

/** Every point of the notes, in the order shown. */
export const pointsOf = (notes: MeetingNotes): NotePoint[] => [
  ...notes.summary,
  ...notes.decisions,
  ...notes.actions,
];

/** "Making notes… 2 of 5" while they are made; a share once it is known. */
export function makingWords(making: MeetingNotesState['making']): string {
  if (!making || making.total <= 1) return 'Making notes…';
  return `Making notes… part ${Math.min(making.done + 1, making.total)} of ${making.total}`;
}

/** How far notes being made have got, from 0 to 1. */
export function makingShare(making: MeetingNotesState['making']): number {
  if (!making || making.total <= 0) return 0;
  return Math.min(1, Math.max(0, making.done / making.total));
}

/** What Settings says under the switch: the engine that would write the
 *  notes, or what is missing, in the core's words. The core names the
 *  engine whether or not Make Notes is on; while it is off, its problem is
 *  only that, so what is missing is said in the core's general words. */
export function engineWords(state: MeetingNotesState): string {
  if (state.engine) {
    return `Notes would be written by ${state.engine}, on this Mac.`;
  }
  if (state.on && state.problem) return state.problem;
  return NOTES_WORDS.noEngine;
}

/** Said once a point is a reminder. */
export const remindedWords = (added: PointReminded) =>
  added.where ? `Added to ${added.where}.` : 'Reminder added.';

/** Said once the notes are in the day's note. */
export const addedWords = (added: NotesAdded) =>
  added.name ? `Added to ${added.name}.` : 'Added to today’s note.';
