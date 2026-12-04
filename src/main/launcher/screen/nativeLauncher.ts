// SPDX-License-Identifier: GPL-3.0-or-later
// The native launcher: a Swift app shipped inside Offlane.app, at
// Contents/Library/LoginItems/Offlane Launcher.app, which the person may
// choose in Settings › Launcher in place of the panel the app draws itself.
// It is a client of the core of its own, as the app is: the app never talks
// to it. All the app does is open it, quit it, and keep its own panel and
// hotkeys out of the way while it is in use, so that exactly one launcher
// holds the hotkey.
//
// The choice is the app's to keep (a file in its data folder), as only the
// app acts on it: when the core opens the app in the background at login,
// the app opens the native launcher if it is chosen, and goes.
//
// No Electron import: what runs programs and signals them is passed in, so
// unit tests drive this with fakes.
import {
  closeSync,
  constants,
  openSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_LAUNCHER_KIND,
  type LauncherKind,
  type LauncherKindView,
} from '../../../shared/launcherKind';

/** The native launcher's name, as its bundle and its program are named. */
export const NATIVE_LAUNCHER_NAME = 'Offlane Launcher';

/** Its bundle identifier, which its signature must carry. */
export const NATIVE_LAUNCHER_ID = 'app.offlane.launcher';

/** Where it is in Offlane.app, from the bundle's Contents folder. The core
 *  looks for it in the same place, to let it read the launcher's secret. */
export const NATIVE_LAUNCHER_IN_CONTENTS = path.join(
  'Library',
  'LoginItems',
  `${NATIVE_LAUNCHER_NAME}.app`,
);

/** Its program, inside its bundle. */
const EXECUTABLE_IN_BUNDLE = path.join(
  'Contents',
  'MacOS',
  NATIVE_LAUNCHER_NAME,
);

/** The file in the app's data folder that keeps the choice. */
export const LAUNCHER_KIND_FILE = 'launcher-kind';

/** The longest the file is read: a word is all it holds. */
const MAX_KIND_TEXT = 32;

/**
 * The native launcher in the Offlane.app whose program is `execPath`, if it
 * is there; null in development (where `execPath` is Electron's own, not
 * inside an Offlane.app) and in a build without it.
 */
export function nativeLauncherIn(
  execPath: string,
  isDirectory: (folder: string) => boolean,
): string | null {
  const macos = path.dirname(execPath);
  const contents = path.dirname(macos);
  const bundle = path.dirname(contents);
  if (
    !path.isAbsolute(execPath) ||
    path.basename(macos) !== 'MacOS' ||
    path.basename(contents) !== 'Contents' ||
    !bundle.endsWith('.app')
  ) {
    return null;
  }
  const launcher = path.join(contents, NATIVE_LAUNCHER_IN_CONTENTS);
  return isDirectory(launcher) ? launcher : null;
}

/** The choice as the file holds it: anything but "native" is Classic, so a
 *  missing, damaged or strange file leaves the app's own launcher on. */
export function storedKindOf(text: string | null): LauncherKind {
  return text?.trim() === 'native' ? 'native' : DEFAULT_LAUNCHER_KIND;
}

/** Reads the choice; Classic when there is none, or it can't be read. Not
 *  through a link, which would make it someone else's file. */
export function readLauncherKind(file: string): LauncherKind {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return DEFAULT_LAUNCHER_KIND;
  }
  try {
    const buffer = Buffer.alloc(MAX_KIND_TEXT);
    const read = readSync(fd, buffer, 0, MAX_KIND_TEXT, 0);
    return storedKindOf(buffer.subarray(0, read).toString('utf8'));
  } catch {
    return DEFAULT_LAUNCHER_KIND;
  } finally {
    closeSync(fd);
  }
}

/** Keeps the choice, readable by the person alone. Throws when it can't. */
export function writeLauncherKind(file: string, kind: LauncherKind): void {
  writeFileSync(file, kind, { mode: 0o600, flag: 'w' });
}

/** Which launcher this run of the app uses, and whether it goes at once. */
export type StartPlan = {
  /** The native launcher is used: the app's panel stands down. */
  native: boolean;
  /** Started only to make the launcher ready (by the core at login), and
   *  the native one is used: once it is open, the app has nothing to do. */
  quitApp: boolean;
};

/** What a start of the app does about the launcher. The native launcher is
 *  used only when chosen and in this copy of Offlane; else the app's own,
 *  whatever the file says. */
export function startPlanOf(given: {
  kind: LauncherKind;
  offered: boolean;
  background: boolean;
}): StartPlan {
  const native = given.offered && given.kind === 'native';
  return { native, quitApp: native && given.background };
}

/** The choice as Settings › Launcher shows it: the one in use. */
export function kindViewOf(
  inUse: LauncherKind,
  offered: boolean,
): LauncherKindView {
  return { kind: offered ? inUse : DEFAULT_LAUNCHER_KIND, offered };
}

/** What a program run answered. */
export type RunResult = { code: number | null; stdout: string };

export interface NativeLauncherDeps {
  /** The native launcher's bundle, inside Offlane.app. */
  bundle: string;
  /** Runs a program with these arguments (never through a shell). */
  run: (file: string, args: string[]) => Promise<RunResult>;
  /** Signals a process. */
  kill: (pid: number, signal: 'SIGTERM') => void;
  /** The person's user id: only their own processes are looked at. */
  uid: number;
  wait: (ms: number) => Promise<void>;
}

/** How long, at most, opening or quitting it is waited for. */
export const OPEN_WAIT_MS = 5000;
export const QUIT_WAIT_MS = 3000;
/** How often meanwhile it is looked for. */
const POLL_MS = 100;

/** The largest process id taken from pgrep's answer. */
const MAX_PID = 2 ** 31 - 1;

/** `text` as a regular expression that matches it, and only it. */
const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** The process ids in pgrep's answer: whole lines of digits only. */
export function pidsOf(stdout: string): number[] {
  const pids: number[] = [];
  for (const line of stdout.split('\n')) {
    const word = line.trim();
    if (!/^\d{1,10}$/.test(word)) continue;
    const pid = Number(word);
    if (pid > 1 && pid <= MAX_PID) pids.push(pid);
  }
  return pids;
}

/** The native launcher shipped in this Offlane.app: whether it runs, and
 *  opening and quitting it. */
export class NativeLauncher {
  readonly bundle: string;
  readonly #deps: NativeLauncherDeps;

  constructor(deps: NativeLauncherDeps) {
    this.bundle = deps.bundle;
    this.#deps = deps;
  }

  /** Its program, in this bundle. */
  get executable(): string {
    return path.join(this.bundle, EXECUTABLE_IN_BUNDLE);
  }

  /**
   * The person's processes running this bundle's program: matched by its
   * whole path, so another copy of it, or another app of the same name, is
   * never taken for it (nor quit).
   */
  async pids(): Promise<number[]> {
    const { code, stdout } = await this.#deps.run('/usr/bin/pgrep', [
      '-U',
      String(this.#deps.uid),
      '-f',
      `^${literal(this.executable)}( |$)`,
    ]);
    // pgrep answers 1 when nothing matched.
    if (code === 1) return [];
    if (code !== 0)
      throw new Error('Offlane couldn’t see whether the native launcher runs.');
    return pidsOf(stdout);
  }

  async running(): Promise<boolean> {
    return (await this.pids()).length > 0;
  }

  /** Opens it, unless it runs already, and waits until it does. In the
   *  background: the app in front stays in front. Throws, saying so, when
   *  it doesn't start. */
  async open(): Promise<void> {
    if (await this.running()) return;
    const { code } = await this.#deps.run('/usr/bin/open', ['-g', this.bundle]);
    if (code !== 0) throw new Error('The native launcher couldn’t be opened.');
    if (!(await this.#until(true, OPEN_WAIT_MS))) {
      throw new Error('The native launcher didn’t start.');
    }
  }

  /** Quits it, if it runs, and waits until it has gone. Throws, saying so,
   *  when it is still there. */
  async quit(): Promise<void> {
    const pids = await this.pids();
    if (pids.length === 0) return;
    for (const pid of pids) {
      try {
        this.#deps.kill(pid, 'SIGTERM');
      } catch {
        // Gone meanwhile.
      }
    }
    if (!(await this.#until(false, QUIT_WAIT_MS))) {
      throw new Error('The native launcher didn’t quit.');
    }
  }

  /** Waits until it runs, or doesn't, for at most `ms`; whether it came. */
  async #until(runs: boolean, ms: number): Promise<boolean> {
    for (let waited = 0; ; waited += POLL_MS) {
      if ((await this.running()) === runs) return true;
      if (waited >= ms) return false;
      await this.#deps.wait(POLL_MS);
    }
  }
}

/** The app's own launcher, as the switch needs it. */
export interface StandingScreen {
  /** Lets go of its panel, menu bar icon and hotkeys, and stops being the
   *  launcher's screen. */
  standDown(): void;
  /** Becomes the launcher's screen again. Never rejects. */
  stepIn(): Promise<void>;
}

export interface SwitchDeps {
  /** The native launcher in this copy of Offlane; null when there is none,
   *  or the core runs in the app's process, where it can't reach it. */
  native: Pick<NativeLauncher, 'open' | 'quit'> | null;
  screen: StandingScreen;
  /** The one in use now. */
  inUse(): LauncherKind;
  /** Keeps the choice for the next start, and as the one in use. */
  save(kind: LauncherKind): void;
  log: (line: string) => void;
}

/**
 * Switches the launcher to `to`, so that exactly one holds the hotkey: the
 * one going lets go of it before the other takes it. The choice is kept
 * first, so that one that can't be kept changes nothing; and put back if
 * the native launcher won't start, with the app's own back in its place.
 */
export async function switchLauncher(
  to: LauncherKind,
  deps: SwitchDeps,
): Promise<void> {
  const { native, screen } = deps;
  if (to === 'native') {
    if (!native) {
      throw new Error('This copy of Offlane doesn’t have the native launcher.');
    }
    if (deps.inUse() === 'native') {
      // Chosen already: only made sure of.
      await native.open();
      return;
    }
    deps.save('native');
    screen.standDown();
    try {
      await native.open();
    } catch (error) {
      try {
        deps.save('classic');
      } catch (failure) {
        deps.log(
          `[launcher] The choice couldn’t be put back: ${String(failure)}`,
        );
      }
      await native.quit().catch((failure: unknown) => {
        deps.log(
          `[launcher] The native launcher couldn’t be quit: ${String(failure)}`,
        );
      });
      await screen.stepIn();
      throw error;
    }
    return;
  }
  if (deps.inUse() === 'classic') return;
  deps.save('classic');
  // Quit first, so that its hotkey is free before the app's panel asks for
  // it. One that won't go is still replaced: the core tells it so when the
  // app's screen joins.
  if (native) {
    await native.quit().catch((error: unknown) => {
      deps.log(
        `[launcher] The native launcher couldn’t be quit: ${String(error)}`,
      );
    });
  }
  await screen.stepIn();
}
