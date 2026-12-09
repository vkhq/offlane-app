// SPDX-License-Identifier: GPL-3.0-or-later
// Record Meeting, as its window and the app's main speak of it. The core
// records the meeting: it mixes the two streams into one take, writes the
// transcript, and keeps both in the Recordings Library as the meeting ends.
// The window takes the sound (the microphone and the Mac's own), sends each
// stream's samples with where they start, and shows the lines the core
// writes. What is here is what only the app decides: what the window may
// ask, what it is told, where a stream's piece starts on the meeting's
// timeline, how the lines it shows follow what it is told, and the words.
//
// No Electron, Node or React here: both sides load it.
import {
  type MeetingLine,
  type MeetingLinePage,
  type MeetingState,
  NO_MEETING,
} from 'offlane-core/shared/meetings/api';
import {
  isMeetingRate,
  isMeetingSource,
  MEETING_SOURCES,
  type MeetingSource,
} from 'offlane-core/shared/meetings/mix';
import {
  MAX_MEETING_LINES_PAGE,
  MEETING_LINES_PAGE,
} from 'offlane-core/shared/meetings/transcript';
import type { LibraryRecording } from 'offlane-core/shared/recordings/library';
import type { SavedFile } from 'offlane-core/shared/types';

/** The window's route on the main window's page, which draws it alone. */
export const MEETING_ROUTE = '/meeting';

export const MEETING_IPC = {
  state: 'meetings:state',
  lines: 'meetings:lines',
  begin: 'meetings:begin',
  append: 'meetings:append',
  finish: 'meetings:finish',
  discard: 'meetings:discard',
  /** Opens the window, or brings it forward. */
  open: 'meetings:open',
  /** Shows what the last meeting became, in the main window. */
  show: 'meetings:show',
  /** main → window: how the meeting stands, whenever it changes. */
  changed: 'meetings:changed',
  /** main → window: a line of the transcript, written or grown. */
  line: 'meetings:line',
} as const;

/** What ending a meeting became, as the window is told it: the recording
 *  by its title, and whether what couldn't be kept was handed back. The
 *  files themselves stay in main. */
export type MeetingDone = {
  /** The recording it became; null where it couldn't be made. */
  recording: { id: string; title: string } | null;
  /** The take, where it couldn't be made a recording, waits in main to be
   *  opened in another tool. */
  take: boolean;
  /** Whether a transcript was kept beside the recording. */
  transcriptKept: boolean;
  /** Why something couldn't be kept, in a plain sentence. */
  problem: string | null;
};

/** What `show` shows: the recording in the Recordings Library, or the take
 *  that couldn't be made one, in a tool that can save it. */
export type MeetingShown = 'recording' | 'take';

/** `window.meetings`: Record Meeting's window, and opening it. */
export interface MeetingsApi {
  state(): Promise<MeetingState>;
  /** The transcript's lines after line `after`, a page at a time. */
  lines(after: number): Promise<MeetingLinePage>;
  /** Starts a meeting recorded at `rate` from `sources`. */
  begin(rate: number, sources: MeetingSource[]): Promise<MeetingState>;
  /** Adds a piece of one stream: 16-bit mono samples, little-endian, that
   *  start `at` samples into the meeting. */
  append(
    id: string,
    source: MeetingSource,
    at: number,
    data: ArrayBuffer,
  ): Promise<void>;
  /** Ends it: the last words are written, and both are kept. */
  finish(id: string): Promise<MeetingDone>;
  /** Throws it away: its sound and its transcript. */
  discard(id: string): Promise<void>;
  open(): Promise<void>;
  show(what: MeetingShown): Promise<void>;
  onChanged(cb: (state: MeetingState) => void): () => void;
  onLine(cb: (line: MeetingLine) => void): () => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Thrown for a request no window of ours sends. */
const invalid = () => new Error('Invalid request');

/** The longest id a meeting has: the core's ids are far shorter. */
const MAX_ID = 128;

/** The most bytes one piece may hold: ten seconds of the fastest rate, far
 *  more than the second the window sends at a time. */
export const MAX_PIECE_BYTES = 10 * 96_000 * 2;

/** The furthest into a meeting a piece may start: a day at the fastest
 *  rate. The core refuses one past the meeting's own length. */
const MAX_AT = 24 * 60 * 60 * 96_000;

function idOf(raw: unknown): string {
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_ID) {
    throw invalid();
  }
  return raw;
}

/** Whether `value` is a whole number from nought to `most`. */
const isCount = (value: unknown, most: number): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= most;

/** A meeting's id, as finishing or throwing one away takes it. */
export const meetingIdParams = (id: unknown) => ({ id: idOf(id) });

/** A page of lines after line `after`, of the core's usual size. */
export function linesParams(after: unknown) {
  if (!isCount(after, Number.MAX_SAFE_INTEGER)) throw invalid();
  return { after, limit: MEETING_LINES_PAGE };
}

/** Starting a meeting: the rate the window records at, and from what,
 *  each named once. */
export function beginParams(rate: unknown, sources: unknown) {
  if (!isMeetingRate(rate)) throw invalid();
  if (
    !Array.isArray(sources) ||
    sources.length === 0 ||
    sources.length > MEETING_SOURCES.length ||
    !sources.every(isMeetingSource) ||
    new Set(sources).size !== sources.length
  ) {
    throw invalid();
  }
  return { rate, sources: [...sources] as MeetingSource[] };
}

/** A piece's bytes as the window sent them: an ArrayBuffer or a view of
 *  one, of whole samples and not too many. */
function pieceOf(data: unknown): Uint8Array {
  let bytes: Uint8Array;
  if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else throw invalid();
  if (bytes.byteLength % 2 !== 0 || bytes.byteLength > MAX_PIECE_BYTES) {
    throw invalid();
  }
  return bytes;
}

/** A piece of one stream, and where it starts. */
export function appendParams(
  id: unknown,
  source: unknown,
  at: unknown,
  data: unknown,
) {
  if (!isMeetingSource(source) || !isCount(at, MAX_AT)) throw invalid();
  return { id: idOf(id), source, at, data: pieceOf(data) };
}

const textOr = (value: unknown, most: number): string | null =>
  typeof value === 'string' ? value.slice(0, most) : null;

/**
 * How the meeting stands, from what the core said. A damaged answer is
 * taken as no meeting, never an error: the window then offers to start
 * one, and the core refuses it if one is under way.
 */
export function meetingStateOf(answer: unknown): MeetingState {
  if (!isRecord(answer)) return NO_MEETING;
  const { id } = answer;
  if (id === null) return NO_MEETING;
  if (typeof id !== 'string' || id === '' || id.length > MAX_ID) {
    return NO_MEETING;
  }
  const sources = Array.isArray(answer.sources)
    ? MEETING_SOURCES.filter((one) =>
        (answer.sources as unknown[]).includes(one),
      )
    : [];
  return {
    id,
    recording: answer.recording === true,
    saving: answer.saving === true,
    started: isCount(answer.started, Number.MAX_SAFE_INTEGER)
      ? answer.started
      : null,
    sources,
    engine: textOr(answer.engine, 200),
    note: textOr(answer.note, 500),
    lines: isCount(answer.lines, Number.MAX_SAFE_INTEGER) ? answer.lines : 0,
    waiting: isCount(answer.waiting, Number.MAX_SAFE_INTEGER)
      ? answer.waiting
      : 0,
  };
}

/** The longest a line's words may be as the window is told them. */
const MAX_LINE_TEXT = 20_000;

/** A line of the transcript, or null for one that isn't. */
export function meetingLineOf(answer: unknown): MeetingLine | null {
  if (!isRecord(answer)) return null;
  const { id, source, start, end, text } = answer;
  if (
    !isCount(id, Number.MAX_SAFE_INTEGER) ||
    id < 1 ||
    !isMeetingSource(source) ||
    !isCount(start, Number.MAX_SAFE_INTEGER) ||
    !isCount(end, Number.MAX_SAFE_INTEGER) ||
    end < start ||
    typeof text !== 'string'
  ) {
    return null;
  }
  return { id, source, start, end, text: text.slice(0, MAX_LINE_TEXT) };
}

/**
 * A page of lines, from what the core said: the lines that are lines, no
 * more than a page holds, and where the next page starts, which must be
 * past every line given, so asking for it always moves on.
 */
export function linePageOf(answer: unknown): MeetingLinePage {
  if (!isRecord(answer) || !Array.isArray(answer.lines)) {
    return { lines: [], next: null };
  }
  const lines = answer.lines
    .slice(0, MAX_MEETING_LINES_PAGE)
    .map(meetingLineOf)
    .filter((line): line is MeetingLine => line !== null);
  const last = Math.max(0, ...lines.map(({ id }) => id));
  const next =
    isCount(answer.next, Number.MAX_SAFE_INTEGER) && answer.next >= last
      ? answer.next
      : null;
  return { lines, next: lines.length === 0 ? null : next };
}

/** What finishing a meeting answered, kept apart: what the window is told,
 *  and the take main holds on to, where one was handed back. */
export function meetingDoneOf(answer: unknown): {
  done: MeetingDone;
  take: SavedFile | null;
} {
  const saved = isRecord(answer) ? answer : {};
  const recording = isRecord(saved.recording)
    ? (saved.recording as Partial<LibraryRecording>)
    : null;
  const kept =
    recording &&
    typeof recording.id === 'string' &&
    typeof recording.title === 'string'
      ? { id: recording.id, title: recording.title }
      : null;
  const take =
    isRecord(saved.take) &&
    saved.take.kind === 'saved-file' &&
    typeof saved.take.token === 'string' &&
    typeof saved.take.name === 'string'
      ? (saved.take as SavedFile)
      : null;
  const problem =
    textOr(saved.problem, 500) ??
    (kept || take ? null : 'The meeting couldn’t be kept.');
  return {
    done: {
      recording: kept,
      take: take !== null,
      transcriptKept: kept !== null && saved.transcriptKept === true,
      problem,
    },
    take,
  };
}

/** What the window may ask to be shown. */
export function shownParam(raw: unknown): MeetingShown {
  if (raw !== 'recording' && raw !== 'take') throw invalid();
  return raw;
}

// What the window records from.

/** The choices of what to record, as the window offers them. */
export const MEETING_CHOICES = {
  both: {
    label: 'Microphone and Mac Sound',
    sources: ['microphone', 'system'],
  },
  microphone: { label: 'Microphone Only', sources: ['microphone'] },
  system: { label: 'Mac Sound Only', sources: ['system'] },
} as const satisfies Record<
  string,
  { label: string; sources: readonly MeetingSource[] }
>;

export type MeetingChoice = keyof typeof MEETING_CHOICES;

export const MEETING_CHOICE_ORDER: readonly MeetingChoice[] = [
  'both',
  'microphone',
  'system',
];

export const isMeetingChoice = (value: unknown): value is MeetingChoice =>
  typeof value === 'string' && Object.hasOwn(MEETING_CHOICES, value);

/** Whether `choice` records the Mac's own sound, which some Macs can't. */
export const needsSystemSound = (choice: MeetingChoice) =>
  (MEETING_CHOICES[choice].sources as readonly MeetingSource[]).includes(
    'system',
  );

// Where each piece goes.

/**
 * Where a stream's piece goes on the meeting's timeline, in samples: both
 * streams are taken in one audio graph, whose clock each piece is stamped
 * with, so the same moment has the same place in each, whichever arrives
 * first. `time` is when the piece starts and `origin` when the meeting
 * began, in that clock's seconds. A piece that starts before the meeting
 * did has its start passed over (`skip` samples); one wholly before it is
 * null.
 */
export function placePiece(
  time: number,
  origin: number,
  rate: number,
  length: number,
): { at: number; skip: number } | null {
  if (!Number.isFinite(time) || !Number.isFinite(origin)) return null;
  const at = Math.round((time - origin) * rate);
  if (at >= 0) return { at, skip: 0 };
  return -at >= length ? null : { at: 0, skip: -at };
}

/** One sample a frame: the channels of a piece taken together, as the
 *  meeting hears each stream as one voice. */
export function monoOf(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const frames = channels.length ? channels[0].length : 0;
  const mono = new Float32Array(frames);
  for (const channel of channels) {
    for (let at = 0; at < frames; at++) mono[at] += channel[at] ?? 0;
  }
  for (let at = 0; at < frames; at++) mono[at] /= channels.length;
  return mono;
}

/** A run of one stream's samples, from `at`. */
export type HeldRun = { at: number; samples: Int16Array };

/**
 * A stream's samples held between sends. Pieces that follow on from one
 * another are sent as one; where one doesn't (the graph skipped, or the
 * window was held up), a new run starts, so each keeps its own place.
 */
export class HeldPieces {
  private runs: { at: number; parts: Int16Array[]; length: number }[] = [];

  /** How many samples are held. */
  get length(): number {
    return this.runs.reduce((sum, run) => sum + run.length, 0);
  }

  push(at: number, samples: Int16Array): void {
    if (samples.length === 0) return;
    const last = this.runs[this.runs.length - 1];
    if (last && last.at + last.length === at) {
      last.parts.push(samples);
      last.length += samples.length;
      return;
    }
    this.runs.push({ at, parts: [samples], length: samples.length });
  }

  /** Every run held, each in one piece, in the order they came; none is
   *  held after. */
  take(): HeldRun[] {
    const runs = this.runs;
    this.runs = [];
    return runs.map(({ at, parts, length }) => {
      if (parts.length === 1) return { at, samples: parts[0] };
      const samples = new Int16Array(length);
      let filled = 0;
      for (const part of parts) {
        samples.set(part, filled);
        filled += part.length;
      }
      return { at, samples };
    });
  }
}

// The lines the window shows.

/**
 * The lines with `line` in them: one told of again (it grew) takes the
 * place of the one with its number; a new one goes in by its number, so
 * the lines stay in the order they were first written.
 */
export function withLine(
  lines: readonly MeetingLine[],
  line: MeetingLine,
): MeetingLine[] {
  const at = lines.findIndex(({ id }) => id >= line.id);
  if (at === -1) return [...lines, line];
  if (lines[at].id === line.id) {
    return [...lines.slice(0, at), line, ...lines.slice(at + 1)];
  }
  return [...lines.slice(0, at), line, ...lines.slice(at)];
}

/** The number of the last line held with none missing before it: where
 *  reading the lines again starts from. */
export function linesUpTo(lines: readonly MeetingLine[]): number {
  let upTo = 0;
  for (const { id } of lines) {
    if (id !== upTo + 1) break;
    upTo = id;
  }
  return upTo;
}

/** Whether lines were missed: one is held past a gap, or the core has
 *  written more than are held. */
export const linesMissed = (lines: readonly MeetingLine[], written: number) =>
  linesUpTo(lines) < Math.max(written, lines.at(-1)?.id ?? 0);

// The words.

/** How long the meeting has gone on: "4:05", or "1:02:03" past an hour. */
export function elapsedWords(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${minutes}:${rest}`;
}

/** What the window says of the meeting under the clock. */
export function stateWords(state: MeetingState): string {
  if (state.saving) {
    return state.waiting > 0
      ? 'Writing down the last words…'
      : 'Saving the meeting…';
  }
  if (!state.recording) {
    return 'Records the microphone and the Mac’s sound together, and writes down what is said.';
  }
  return state.engine
    ? `Recording. Transcript by ${state.engine}.`
    : 'Recording.';
}

/** What the window says once a meeting has been kept. */
export function doneWords(done: MeetingDone): string {
  if (!done.recording) {
    return done.problem ?? 'The meeting couldn’t be kept.';
  }
  const kept = `Saved “${done.recording.title}” in Recordings`;
  return done.transcriptKept
    ? `${kept}, with its transcript beside it.`
    : `${kept}.`;
}
