// SPDX-License-Identifier: GPL-3.0-or-later
// What quitting the app does, and what it asks or tells first. With the
// core in its own process, quitting the app never stops the core: its jobs,
// downloads and installs carry on, so nothing is asked, and the first time
// the app goes with work under way it says so once. With the core in this
// process (the way back), quitting stops the core's work, so it asks first
// while tool jobs are under way, as it always has. No Electron import, so
// unit tests can load it.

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

/** How much work is under way: tool jobs, and downloads, queued or going. */
export const workUnderWay = (
  toolJobs: readonly { status: string }[],
  downloads: readonly { status: string }[],
): number =>
  tasksRunning(toolJobs) +
  downloads.filter(({ status }) => DOWNLOADING.includes(status)).length;

/** A dialog as macOS's message box takes it. */
export type QuitWords = {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  checkboxLabel?: string;
  checkboxChecked?: boolean;
};

/** What to ask, as macOS's dialog takes it, Cancel first and chosen by
 *  default; null when nothing is under way, and quitting needs no asking. */
export function quitQuestion(running: number): QuitWords | null {
  if (running <= 0) return null;
  const tasks = running === 1 ? '1 task' : `${running} tasks`;
  return {
    message: `Quit and stop ${tasks}?`,
    detail:
      running === 1
        ? 'It is cancelled, and what it made so far is deleted.'
        : 'They are cancelled, and what they made so far is deleted.',
    buttons: ['Cancel', 'Quit'],
    defaultId: 0,
    cancelId: 0,
  };
}

/** Whether the answer to `quitQuestion` was to quit. */
export const quitChosen = (response: number) => response === 1;

/** The file, in the app's data folder, that says the notice was seen. */
export const QUIT_NOTICE_FILE = 'quit-notice.json';

/** What the file holds once the notice has been seen. */
export const NOTICE_SEEN_TEXT = '{"seen":true}\n';

/** Whether the file's text (null when there is none) says it was seen.
 *  Anything else, a damaged file among them, hasn't. */
export function noticeSeen(text: string | null): boolean {
  if (text === null) return false;
  try {
    const parsed: unknown = JSON.parse(text);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { seen?: unknown }).seen === true
    );
  } catch {
    return false;
  }
}

/** The notice shown as the app goes with work under way, once. Its box is
 *  ticked, so it isn't shown again unless the person unticks it. */
export const QUIT_NOTICE: QuitWords = Object.freeze({
  message: 'Offlane keeps working in the background.',
  detail: 'You can stop it in Settings › Background.',
  buttons: ['OK'],
  defaultId: 0,
  cancelId: 0,
  checkboxLabel: 'Don’t Show Again',
  checkboxChecked: true,
});

/** What quitting the app by choice does. */
export type QuitPlan = {
  /** Asked first; quitting goes ahead only if `quitChosen`. */
  question: QuitWords | null;
  /** Told first; quitting goes ahead whatever the answer. */
  notice: QuitWords | null;
  /** Whether the core's work stops with the app. */
  stopsCore: boolean;
};

/**
 * What quitting the app's process by choice (⌘⌥Q, or ⌘Q with the launcher
 * off) does. With the core in this process its work stops with the app,
 * so it asks while tool jobs are under way. Otherwise the core carries on,
 * whatever is running: nothing is asked, and the core is never stopped;
 * the notice says so, the first time there is work under way.
 */
export function quitPlan(given: {
  coreInApp: boolean;
  /** Whether the app asks about tool jobs at all (⌘Q with the launcher
   *  off quits without asking, as it always has). */
  ask: boolean;
  toolJobs: readonly { status: string }[];
  downloads: readonly { status: string }[];
  noticeSeen: boolean;
}): QuitPlan {
  if (given.coreInApp) {
    return {
      question: given.ask ? quitQuestion(tasksRunning(given.toolJobs)) : null,
      notice: null,
      stopsCore: true,
    };
  }
  const underWay = workUnderWay(given.toolJobs, given.downloads);
  return {
    question: null,
    notice: underWay > 0 && !given.noticeSeen ? { ...QUIT_NOTICE } : null,
    stopsCore: false,
  };
}

/** What ⌘Q does: puts the launcher away when it shows; closes the window,
 *  keeping the app (and the launcher's hotkey) when the launcher can be
 *  reached; quits the app's process otherwise. */
export function commandQ(launcher: {
  dismissed: boolean;
  reachable: boolean;
}): 'launcher-away' | 'close-window' | 'quit' {
  if (launcher.dismissed) return 'launcher-away';
  return launcher.reachable ? 'close-window' : 'quit';
}
