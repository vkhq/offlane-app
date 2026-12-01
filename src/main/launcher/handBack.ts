// SPDX-License-Identifier: GPL-3.0-or-later
// Back to the app a tool was opened from: Offlane hides, and macOS brings
// back the app that was in front before it. Only while the person is in
// Offlane's window: never from an app they have gone to meanwhile. No
// Electron import, so unit tests can load it.

export interface HandBackDeps {
  /** Whether the main window has the keyboard: the person is in it. */
  focused: () => boolean;
  /** Hides Offlane, as ⌘H does; macOS brings back the app before. */
  hide: () => void;
  /** Whether a tool job is one main knows, with something it made. */
  knownJob: (jobId: string) => boolean;
  /** Takes a run's result back with it; a fake in tests. */
  copyResult?: (jobId: string) => Promise<void>;
}

/** A tool job's id, as the queue makes them. */
const JOB_ID = /^[0-9a-f-]{36}$/i;

/**
 * Where the result of the run being handed back is to be put on the
 * clipboard, as a file, so it can be pasted in the app gone back to. Not
 * done yet: copying results as files comes with its own work.
 */
export async function copyHandedBackResult(_jobId: string): Promise<void> {}

/** Hides Offlane for the page's Back button; `jobId` is untrusted. */
export async function handBack(
  jobId: unknown,
  deps: HandBackDeps,
): Promise<void> {
  if (!deps.focused()) return;
  if (typeof jobId === 'string' && JOB_ID.test(jobId) && deps.knownJob(jobId)) {
    await (deps.copyResult ?? copyHandedBackResult)(jobId);
  }
  // Gone elsewhere while that was done: left where they are.
  if (deps.focused()) deps.hide();
}
