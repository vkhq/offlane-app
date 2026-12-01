// SPDX-License-Identifier: GPL-3.0-or-later
// What is asked before quitting by choice while tool jobs are under way:
// quitting cancels them, and deletes what they had made so far. No Electron
// import, so unit tests can load it.

/** How many tool jobs are under way or waiting their turn. */
export const tasksRunning = (jobs: readonly { status: string }[]): number =>
  jobs.filter(({ status }) => status === 'queued' || status === 'running')
    .length;

/** What to ask, as macOS's dialog takes it, Cancel first and chosen by
 *  default; null when nothing is under way, and quitting needs no asking. */
export function quitQuestion(running: number): {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
} | null {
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
