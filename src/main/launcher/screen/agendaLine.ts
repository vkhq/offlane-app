// SPDX-License-Identifier: GPL-3.0-or-later
// The next event and its countdown beside the menu bar icon, as the core
// words it ("Standup · in 5 min"), where the person turned it on in
// Settings › Launcher › Agenda. The core reads the calendars and words the
// line; this asks for it again every half minute while it is on, and not at
// all while it is off: a change in Settings says which.
//
// No Electron import, so unit tests can load it.
import { menuLineOf } from '../../../shared/agenda';

/** How often the line is asked for while it is on: as often as the core
 *  looks at the week. */
export const AGENDA_LINE_MS = 30_000;

export interface AgendaLineDeps {
  /** The core's `agenda.alerts`: its settings and the line now. */
  read: () => Promise<unknown>;
  /** Told each time the line changes, to draw it again. */
  changed: () => void;
  every?: (fn: () => void, ms: number) => { stop(): void };
  log?: (message: string) => void;
}

const defaultEvery = (fn: () => void, ms: number) => {
  const timer = setInterval(fn, ms);
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
};

/** Whether the core's answer says the menu bar line is on. */
const lineOn = (answer: unknown): boolean =>
  typeof answer === 'object' &&
  answer !== null &&
  (answer as { settings?: { menuBar?: unknown } }).settings?.menuBar === true;

export class AgendaLine {
  private line: string | null = null;
  private timer: { stop(): void } | null = null;
  private stopped = false;

  constructor(private readonly deps: AgendaLineDeps) {}

  /** The line now; null while it is off or nothing is soon. */
  now(): string | null {
    return this.line;
  }

  /** Asks the core once, and keeps asking while the line is on. */
  start(): void {
    this.stopped = false;
    this.ask();
  }

  /** Stops asking and forgets the line: the launcher is off. */
  stop(): void {
    this.stopped = true;
    this.timer?.stop();
    this.timer = null;
    this.set(null);
  }

  /** What the core answered, from here or from Settings as it changed. */
  heard(answer: unknown): void {
    if (this.stopped) return;
    const on = lineOn(answer);
    if (on && !this.timer) {
      this.timer = (this.deps.every ?? defaultEvery)(
        () => this.ask(),
        AGENDA_LINE_MS,
      );
    } else if (!on && this.timer) {
      this.timer.stop();
      this.timer = null;
    }
    this.set(on ? menuLineOf(answer) : null);
  }

  private ask(): void {
    this.deps.read().then(
      (answer) => this.heard(answer),
      (error: unknown) =>
        this.deps.log?.(
          `The next event couldn’t be read: ${
            error instanceof Error ? error.message : String(error)
          }`,
        ),
    );
  }

  private set(line: string | null): void {
    if (line === this.line) return;
    this.line = line;
    this.deps.changed();
  }
}
