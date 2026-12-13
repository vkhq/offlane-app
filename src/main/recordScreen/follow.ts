// SPDX-License-Identifier: GPL-3.0-or-later
// Follows a screen recording for the app: how it stands, told by the core
// on its recording topic whoever started it (the Record Screen page, the
// launcher's commands or the native launcher), drawn in the bar while one
// is under way, and passed on to the Record Screen page. Pause, Resume and
// Stop from the bar or the page go to the core's methods; what the core
// hands back as a recording is kept (the recording shown with the tools for
// a video) is carried out by the launcher, as it is for the launcher's own
// Stop Recording.
//
// The bar's place is kept here for as long as the app runs, once the
// person has moved it. Nothing else is kept: the core owns the recording.
//
// No Electron import: what it needs is passed in, so unit tests drive it.
import type { Effect } from 'offlane-core/shared/launcher/effects';
import type { RecordOptions } from 'offlane-core/shared/capture/recording';
import {
  BAR_NOTE_MS,
  barShows,
  type BarView,
  IDLE,
  type RecordAct,
  type RecordingView,
  recordingViewOf,
  type RecordScreenState,
  type Rect,
  soundOf,
  underWay,
  unableOn,
} from '../../shared/recordScreen';

/** The bar's window, as the follower uses it. */
export interface BarWindow {
  /** Shows it, without taking the keys or the front, with this to draw. */
  show(view: BarView): void;
  /** Gone, until the next recording. */
  hide(): void;
}

export interface FollowDeps {
  /** Calls one of the core's methods as the app; rejects with its error. */
  call: (method: string, params?: unknown) => Promise<unknown>;
  /** Carries out what the core handed back; never rejects. */
  carryOut: (effects: Effect[]) => Promise<void>;
  /** Makes the bar's window, the first time one is needed. */
  makeBar: () => BarWindow;
  /** Tells the main window's page, if it is there. */
  tellPage: (view: RecordingView) => void;
  /** This Mac's macOS version, as "15.4". */
  macos: string;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** The effects in what the core answered to a stop; none for an answer
 *  that holds none. Each is carried out by the launcher's own executor,
 *  which knows every kind. */
function effectsOf(answer: unknown): Effect[] {
  if (typeof answer !== 'object' || answer === null) return [];
  const { effects } = answer as { effects?: unknown };
  if (!Array.isArray(effects)) return [];
  return effects.filter(
    (effect): effect is Effect =>
      typeof effect === 'object' &&
      effect !== null &&
      typeof (effect as { kind?: unknown }).kind === 'string',
  );
}

export class RecordingFollower {
  private view: RecordingView = IDLE;
  private bar: BarWindow | null = null;
  /** The timer that takes the bar away after saying why a recording
   *  ended. */
  private noteTimer: unknown = null;
  /** Where the person moved the bar to, while the app runs. */
  private moved: Rect | null = null;
  /** A stop asked for and not yet answered: a second press waits on it. */
  private stopping: Promise<void> | null = null;

  constructor(private readonly deps: FollowDeps) {}

  /** How a recording stands now. */
  current(): RecordingView {
    return this.view;
  }

  /** Where the person last moved the bar to, if they did. */
  barMoved(): Rect | null {
    return this.moved;
  }

  /** The person moved the bar: it goes back there for the next one. */
  movedTo(place: Rect): void {
    this.moved = place;
  }

  /** What the core told on its recording topic, or answered. What doesn't
   *  fit is ignored. */
  told(data: unknown): void {
    const view = recordingViewOf(data);
    if (!view) return;
    this.view = view;
    this.deps.tellPage(view);
    this.draw(view);
  }

  /** Asks the core how a recording stands: as the app starts, and when it
   *  is back after being away (a recording may have ended meanwhile). */
  async refresh(): Promise<void> {
    const answer = await this.deps.call('capture.record.state');
    this.told(stateIn(answer));
  }

  /** The core went away: whatever it was recording, the bar can't stop
   *  it, so it goes until the core is back and says. */
  away(): void {
    this.told(IDLE);
  }

  /** What the Record Screen page is told as it opens. */
  async pageState(): Promise<RecordScreenState> {
    const unable = unableOn(this.deps.macos);
    const [state, options] = await Promise.all([
      this.deps.call('capture.record.state'),
      this.deps.call('capture.record.options'),
    ]);
    const view = recordingViewOf(stateIn(state));
    if (view) this.view = view;
    const sound = soundOf((options as { options?: unknown } | null)?.options);
    if (!sound) throw new Error('The recording choices couldn’t be read');
    return { recording: this.view, sound, unable };
  }

  /** Changes the sound chosen; the choices as the core then has them. */
  async setSound(change: Partial<RecordOptions>): Promise<RecordOptions> {
    const answer = await this.deps.call('capture.record.setOptions', change);
    const sound = soundOf((answer as { options?: unknown } | null)?.options);
    if (!sound) throw new Error('The recording choices couldn’t be read');
    return sound;
  }

  /**
   * Starts a recording. The core asks the person to pick an area or a
   * window where that is what was asked, and answers once macOS records,
   * or with a null state where they pressed Esc. Refused here, without
   * asking, on a Mac too old to record.
   */
  async start(
    request: { target: string } & RecordOptions,
  ): Promise<RecordingView> {
    const unable = unableOn(this.deps.macos);
    if (unable) throw new Error(unable);
    if (underWay(this.view))
      throw new Error('A recording is under way already');
    const answer = await this.deps.call('capture.record.start', request);
    // Esc while picking: nothing started, and nothing to say.
    const view = recordingViewOf(stateIn(answer)) ?? IDLE;
    this.told(view);
    return this.view;
  }

  /** Gives up a start under way. */
  async cancel(): Promise<void> {
    await this.deps.call('capture.record.cancel');
  }

  /** Pause, Resume or Stop, from the bar or the page. */
  async act(act: RecordAct): Promise<RecordingView> {
    if (act === 'stop') {
      await this.stop();
      return this.view;
    }
    const answer = await this.deps.call(
      act === 'pause' ? 'capture.record.pause' : 'capture.record.resume',
    );
    this.told(stateIn(answer));
    return this.view;
  }

  /**
   * Stops and keeps the recording, then carries out what the core handed
   * back: the recording held in the launcher with the tools for a video. A
   * second Stop while the first is being saved waits for it rather than
   * asking the core again, which would say nothing is under way.
   */
  stop(): Promise<void> {
    this.stopping ??= (async () => {
      try {
        const answer = await this.deps.call('capture.record.stop');
        await this.deps.carryOut(effectsOf(answer));
      } finally {
        this.stopping = null;
      }
    })();
    return this.stopping;
  }

  /** Pause, Resume or Stop pressed on the bar didn't work: the bar says
   *  why for a moment, while the recording goes on. */
  failed(note: string): void {
    const view = this.view;
    if (view.state !== 'recording' && view.state !== 'paused') return;
    if (!this.bar) return;
    this.cancelNote();
    this.bar.show({ ...view, note });
    this.noteTimer = this.deps.setTimeout(() => {
      this.noteTimer = null;
      this.draw(this.view);
    }, BAR_NOTE_MS);
  }

  /** The app is quitting: the bar goes. The recording goes on in the
   *  core, which keeps it, and the bar is back when the app is. */
  close(): void {
    this.cancelNote();
    this.bar?.hide();
  }

  private draw(view: RecordingView): void {
    const shows = barShows(view);
    if (shows === 'hide') {
      this.cancelNote();
      this.bar?.hide();
      return;
    }
    this.cancelNote();
    this.bar ??= this.deps.makeBar();
    this.bar.show(view);
    if (shows === 'note') {
      this.noteTimer = this.deps.setTimeout(() => {
        this.noteTimer = null;
        if (!underWay(this.view)) this.bar?.hide();
      }, BAR_NOTE_MS);
    }
  }

  private cancelNote(): void {
    if (this.noteTimer === null) return;
    this.deps.clearTimeout(this.noteTimer);
    this.noteTimer = null;
  }
}

/** The state in one of the core's answers, `{ state }`: null where it holds
 *  none, as after Esc while picking. */
function stateIn(answer: unknown): unknown {
  if (typeof answer !== 'object' || answer === null) return null;
  return (answer as { state?: unknown }).state ?? null;
}
