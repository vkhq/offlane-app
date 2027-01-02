// SPDX-License-Identifier: GPL-3.0-or-later
// What Quit Offlane does, and what it asks first. Quit Offlane ends all of
// Offlane: the core, the app and the launcher. The core is asked first,
// and says how many jobs and downloads would stop; while any would, the
// person is asked, with Cancel the default, and only then is the core told
// to quit regardless. ⌘Q is not a quit, nor is Quit in the Dock's menu: they
// close the app's windows, and the core, the launcher and their work carry
// on. No Electron import, so unit tests can load it.

/** How many tool jobs are under way or waiting their turn. */
export const tasksRunning = (jobs: readonly { status: string }[]): number =>
  jobs.filter(({ status }) => status === 'queued' || status === 'running')
    .length;

/** A download's statuses while it is waiting its turn or being worked on. */
const DOWNLOADING: readonly string[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
];

/** How many downloads are queued or going. */
export const downloadsRunning = (
  downloads: readonly { status: string }[],
): number =>
  downloads.filter(({ status }) => DOWNLOADING.includes(status)).length;

/** A dialog as macOS's message box takes it. */
export type QuitWords = {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
};

/** What the core answers `core.quit`: quitting, or refused while work is
 *  under way, with how much. */
export type QuitAnswer =
  | { stopped: true }
  | { stopped: false; jobs: number; downloads: number };

/** The menu item, in the app's menu and the menu bar icon's. */
export const QUIT_OFFLANE = 'Quit Offlane';

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

/** The core's answer to `core.quit`, as the app reads it. Anything but a
 *  refusal it can read counts as quitting, as Settings › Background reads
 *  the core's other answers. */
export function quitAnswerOf(raw: unknown): QuitAnswer {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { stopped: true };
  }
  const answer = raw as Record<string, unknown>;
  if (answer.stopped !== false) return { stopped: true };
  return {
    stopped: false,
    jobs: count(answer.jobs),
    downloads: count(answer.downloads),
  };
}

/** The same answer, decided by the app with the core in its own process
 *  (the way back): refused while work is under way, unless `force`. */
export function quitAnswerHere(
  toolJobs: readonly { status: string }[],
  downloads: readonly { status: string }[],
  force: boolean,
): QuitAnswer {
  const jobs = tasksRunning(toolJobs);
  const going = downloadsRunning(downloads);
  if (force || jobs + going === 0) return { stopped: true };
  return { stopped: false, jobs, downloads: going };
}

const plural = (n: number, one: string) =>
  n === 1 ? `1 ${one}` : `${n} ${one}s`;

/** "2 jobs and 1 download will stop.", naming only what there is. */
export function willStopWords(jobs: number, downloads: number): string {
  const parts = [
    jobs > 0 && plural(jobs, 'job'),
    downloads > 0 && plural(downloads, 'download'),
  ].filter(Boolean);
  // Refused with nothing counted: the core still had something going.
  if (parts.length === 0) return 'Work under way will stop.';
  return `${parts.join(' and ')} will stop.`;
}

/** What to ask before quitting with work under way, as macOS's dialog takes
 *  it: Cancel first, and chosen by default. */
export function quitQuestion(jobs: number, downloads: number): QuitWords {
  return {
    message: 'Quit Offlane?',
    detail: willStopWords(jobs, downloads),
    buttons: ['Cancel', 'Quit'],
    defaultId: 0,
    cancelId: 0,
  };
}

/** Whether the answer to `quitQuestion` was to quit. */
export const quitChosen = (response: number) => response === 1;

/** The file, in the app's data folder, that once said a notice about
 *  quitting had been seen. The notice is gone, so the file is removed. */
export const QUIT_NOTICE_FILE = 'quit-notice.json';

/** What the quit flow is given. */
export interface QuitFlowDeps {
  /** Asks the core to quit (`core.quit`), or decides it here with the core
   *  in this process; answers what the core answered. The page's last
   *  changes are saved first. Fails when the core can't be reached in time. */
  ask(force: boolean): Promise<unknown>;
  /** While true, the app starts no core, so a quit never brings one back. */
  holdStarts(on: boolean): void;
  /** Asks the person; true to quit. */
  confirm(words: QuitWords): Promise<boolean>;
  /** Lets go of the core at once, so nothing reaches for it again and
   *  starts another while it goes. */
  leave(): Promise<void>;
  /** Quits the native launcher, if it runs. */
  quitLauncher(): Promise<void>;
  /** Quits the app. */
  quitApp(): void;
  /** Waits, with a limit, until the core's process has gone; whether it
   *  has. */
  coreGone(): Promise<boolean>;
  /** Opens the native launcher again, if it is the one in use. */
  reopenLauncher(): Promise<void>;
  /** Lets every window close from now on, for an update; false when the app
   *  is quitting already. */
  readyForUpdate(): Promise<boolean>;
  log(line: string): void;
}

/** Why a quit for an update installed nothing. After the first four, Offlane
 *  carries on: nothing was stopped, or what was comes back. */
export type NotInstalled =
  /** The person chose Cancel: nothing at all has changed. */
  | 'cancelled'
  /** A quit is already being asked about. */
  | 'asking'
  /** The core couldn't be asked to quit, so nothing was changed. */
  | 'core-unreachable'
  /** The native launcher or the core was still running after being told to
   *  quit: an installer would wait for it, or replace it as it runs. */
  | 'still-running'
  /** Offlane is quitting anyway. */
  | 'quitting'
  /** The step that installs failed, and the app quits. */
  | 'install-failed';

/** What a quit for an update came to. */
export type UpdateQuit =
  | { installing: true }
  | { installing: false; why: NotInstalled };

/**
 * Quit Offlane, from the app's menu, the menu bar icon's menu or Settings ›
 * Background's Stop, and the quit that installs an update: one at a time,
 * however often it is chosen. The core also tells the app when it quits for
 * whatever reason (`coreQuitting`), and the app then goes without asking.
 */
export class QuitFlow {
  readonly #deps: QuitFlowDeps;
  #asking = false;
  #leaving = false;
  /** An update's quit is under way: it, and not the core's going, decides
   *  when the app goes. */
  #updating = false;
  /** The core said it is quitting. */
  #coreGoing = false;
  /** Told as the core says so, while the person is being asked. */
  #heardGoing: (() => void) | null = null;
  /** Quit Offlane was chosen while an update's quit was under way. */
  #chosenMeanwhile = false;
  /** The quit last chosen in a menu, done once the app goes or stays. */
  #chosen: Promise<void> = Promise.resolve();

  constructor(deps: QuitFlowDeps) {
    this.#deps = deps;
  }

  /** Whether Offlane is on its way out. */
  get leaving(): boolean {
    return this.#leaving;
  }

  /** Whether it is, or a quit is being asked about. */
  get underWay(): boolean {
    return this.#asking || this.#leaving;
  }

  /**
   * Asks the core to quit; with work under way, asks the person first, and
   * on Quit tells the core to quit regardless. Then the native launcher and
   * the app go. True once Offlane is quitting; false when the person chose
   * Cancel, or a quit was already being asked about.
   */
  async quit(): Promise<boolean> {
    if (this.#leaving) return true;
    if (this.#asking) return false;
    this.#begin();
    try {
      const quits = await this.#tellCore();
      // The core may have quit meanwhile, asked from elsewhere.
      if (this.#leaving) return true;
      if (!quits) return false;
      await this.#leave();
      return true;
    } finally {
      this.#end();
    }
  }

  /** Quit Offlane, chosen in a menu. If the core can't be asked in time,
   *  the app and the native launcher quit all the same, and the log says
   *  why. Chosen during an update's quit, it is done if nothing is installed
   *  after all, unless the person then chose Cancel. */
  choose(): Promise<void> {
    if (this.#updating) this.#chosenMeanwhile = true;
    if (this.#asking || this.#leaving) return this.#chosen;
    this.#chosen = this.quit().then(
      () => {},
      (error: unknown) => {
        this.#deps.log(
          `The core couldn’t be asked to quit, so the app quits without it: ${String(error)}`,
        );
        return this.#leave();
      },
    );
    return this.#chosen;
  }

  /** Waits for a quit chosen in a menu, if there is one, to be decided;
   *  whether Offlane is then on its way out. */
  async decided(): Promise<boolean> {
    await this.#chosen;
    return this.#leaving;
  }

  /**
   * Starts the core's work with `start`, which answers false when the person
   * chose to quit as the core couldn't be reached. That is Quit Offlane, as
   * one still starting must go too; if it came after all with work under way
   * and the person then chose Cancel, the app carries on starting with it,
   * rather than stay open with nothing in it. False once Offlane is on its
   * way out.
   */
  async startWith(start: () => Promise<boolean>): Promise<boolean> {
    for (;;) {
      const started = await start();
      // Quit Offlane may have been chosen meanwhile, and the core joined
      // only to be asked. Nothing more starts until that is decided.
      if (await this.decided()) return false;
      if (started) return true;
      await this.choose();
      if (this.#leaving) return false;
    }
  }

  /**
   * Quits Offlane to install an update, and calls `install` once, when
   * nothing of Offlane's but the app is left and every window may close. In
   * order: the page's changes are saved and the core asked to quit, the
   * person first if work is under way; the native launcher quits; the core's
   * process is waited for. Until then the app stays whole, so on Cancel, or
   * if something won't go, Offlane carries on and the answer says why.
   *
   * `install` is the step that closes the windows and ends the app. One that
   * fails later, by an event, leaves an app with nothing in it: whoever
   * listens for that event should quit the app then.
   */
  async quitForUpdate(install: () => void): Promise<UpdateQuit> {
    if (this.#leaving) return { installing: false, why: 'quitting' };
    if (this.#asking) return { installing: false, why: 'asking' };
    this.#chosenMeanwhile = false;
    const came = await this.#update(install);
    if (
      this.#chosenMeanwhile &&
      !came.installing &&
      (came.why === 'core-unreachable' || came.why === 'still-running')
    ) {
      void this.choose();
    }
    return came;
  }

  async #update(install: () => void): Promise<UpdateQuit> {
    const not = (why: NotInstalled): UpdateQuit => ({ installing: false, why });
    this.#begin();
    this.#updating = true;
    try {
      try {
        if (!(await this.#tellCore())) return not('cancelled');
      } catch (error) {
        this.#deps.log(
          `The core couldn’t be asked to quit, so nothing is installed: ${String(error)}`,
        );
        return not('core-unreachable');
      }
      if (!(await this.#othersGone())) {
        await this.#deps.reopenLauncher().catch((error: unknown) => {
          this.#deps.log(
            `The native launcher couldn’t be opened again: ${String(error)}`,
          );
        });
        return not('still-running');
      }
      if (!(await this.#deps.readyForUpdate())) return not('quitting');
      this.#leaving = true;
      try {
        install();
      } catch (error) {
        this.#deps.log(`The update couldn’t be installed: ${String(error)}`);
        this.#deps.quitApp();
        return not('install-failed');
      }
      return { installing: true };
    } finally {
      this.#updating = false;
      this.#end();
    }
  }

  /** The core said it is quitting (`core:quitting`): the app goes, without
   *  asking, and the native launcher with it. An update's quit goes on
   *  instead: the app goes as the update is installed, and not before. */
  coreQuitting(): void {
    this.#coreGoing = true;
    this.#heardGoing?.();
    if (this.#updating) return;
    this.#leave().catch((error: unknown) => {
      this.#deps.log(`Quitting failed: ${String(error)}`);
    });
  }

  #begin(): void {
    this.#asking = true;
    this.#coreGoing = false;
    this.#deps.holdStarts(true);
  }

  #end(): void {
    this.#asking = false;
    // On its way out, the app never starts a core again.
    if (!this.#leaving) this.#deps.holdStarts(false);
  }

  /** Tells the core to quit, asking the person first while work is under
   *  way; false when they chose Cancel. */
  async #tellCore(): Promise<boolean> {
    try {
      const answer = quitAnswerOf(await this.#deps.ask(false));
      if (answer.stopped) return true;
      const quit = await this.#confirmed(
        quitQuestion(answer.jobs, answer.downloads),
      );
      // Told to quit from elsewhere, the core needs no second telling.
      if (this.#coreGoing) return true;
      if (!quit) return false;
      await this.#deps.ask(true);
      return true;
    } catch (error) {
      if (this.#coreGoing) return true;
      throw error;
    }
  }

  /** The person's answer; or true as soon as the core says it is quitting,
   *  as there is then nothing left to ask about. */
  async #confirmed(words: QuitWords): Promise<boolean> {
    const going = new Promise<boolean>((resolve) => {
      if (this.#coreGoing) resolve(true);
      this.#heardGoing = () => resolve(true);
    });
    try {
      return await Promise.race([this.#deps.confirm(words), going]);
    } finally {
      this.#heardGoing = null;
    }
  }

  /** Whether the native launcher and the core, both told to quit, have
   *  gone. */
  async #othersGone(): Promise<boolean> {
    try {
      await this.#deps.quitLauncher();
    } catch (error) {
      this.#deps.log(
        `The native launcher couldn’t be quit, so nothing is installed: ${String(error)}`,
      );
      return false;
    }
    if (await this.#deps.coreGone()) return true;
    this.#deps.log('The core is still running, so nothing is installed.');
    return false;
  }

  async #leave(): Promise<void> {
    if (this.#leaving) return;
    this.#leaving = true;
    this.#deps.holdStarts(true);
    // Let go of first, before the core has gone, so the app never starts
    // it again on finding it away.
    this.#deps.leave().catch((error: unknown) => {
      this.#deps.log(`The core couldn’t be let go of: ${String(error)}`);
    });
    await this.#deps.quitLauncher().catch((error: unknown) => {
      this.#deps.log(`The native launcher couldn’t be quit: ${String(error)}`);
    });
    this.#deps.quitApp();
  }
}

/** What ⌘Q does: nothing in the launcher's panel, which only Esc puts
 *  away; anywhere else, the app's windows close and its Dock icon goes. The
 *  app itself, the launcher and the core all carry on. */
export function commandQ(given: {
  inLauncher: boolean;
}): 'nothing' | 'close-windows' {
  return given.inLauncher ? 'nothing' : 'close-windows';
}

/** A quit as macOS hands it to the app. */
export interface QuitEvent {
  /** The bundle ID of the app that sent it; '' when it can't be told. */
  sender: string;
  /** macOS's code for why, which it gives when the person logs out, restarts
   *  or shuts down; '' for one that can't be read, null for none. */
  reason: string | null;
}

const DOCK = 'com.apple.dock';

/** Whether a quit is Quit in the Dock's menu, which closes the windows as ⌘Q
 *  does. Only when that is certain: a quit for a logout, one from another
 *  app or a script, and one that can't be told all end the app. */
export const quitFromDock = (asked: QuitEvent | null): boolean =>
  asked?.sender === DOCK && asked.reason === null;

/**
 * How long quitting the app may take with the core in its own process: the
 * app only lets go of its connections, so whatever the core does (it may
 * have stopped answering, or be turning the app away), a quit, a SIGTERM's
 * included, is over within this. With the core in the app's process, its
 * shutdown is given the time it asks for instead, to write what it keeps.
 */
export const QUIT_WITHIN_MS = 5000;

/** The longest a quit may take, by where the core runs. */
export const quitWithinMs = (overSocket: boolean, shutdownMs: number): number =>
  overSocket ? QUIT_WITHIN_MS : shutdownMs;

/**
 * Waits for `work` for at most `ms`: 'done' when it settled in time, either
 * way, and 'late' when it didn't, so a quit waiting on the core never waits
 * longer than it may.
 */
export function waitAtMost(
  work: Promise<unknown>,
  ms: number,
): Promise<'done' | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms);
  });
  const done = work.then(
    () => 'done' as const,
    () => 'done' as const,
  );
  return Promise.race([done, late]).finally(() => clearTimeout(timer));
}
