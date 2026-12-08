// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Support, for the main window's page: Send Diagnostics and Send
// Feedback. Both are the core's to do (`diagnostics.send`, `feedback.send`):
// it reads the logs, takes out what could name the person or their files,
// saves the file and opens Finder or the email app. Main asks it as the
// app, on the app's own connection, and hands the page the file's name
// alone.
//
// What the page wrote is checked here, before the core is asked, and is
// never logged: it is the person's own words and email address.
//
// Electron values are passed in, so tests load this without it.
import type { IpcMain } from 'electron';

import { feedbackParams } from 'offlane-core/shared/diagnostics/feedback';

import { fileNameOf, SUPPORT_IPC } from '../shared/support';
import { screenHandlers } from './ipc/adapter';

export type SupportIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  appOrigin: string;
  /** Calls one of the core's methods as the app. */
  call: (method: string, params?: unknown) => Promise<unknown>;
};

/** Words for a file the core didn't say it made. */
export const NO_DIAGNOSTICS =
  'The diagnostics file couldn’t be made. Try again in a moment.';

/** Words for an email the core didn't say it opened. */
export const NO_FEEDBACK =
  'The email couldn’t be opened. Try again in a moment.';

/** Words for a second Send Feedback while the first is still opening. */
export const FEEDBACK_UNDER_WAY = 'The email is already being opened.';

/** Makes the diagnostics file and has Finder show it, answering its name. */
export async function sendDiagnostics(
  call: SupportIpcDeps['call'],
): Promise<string> {
  const name = fileNameOf(await call('diagnostics.send'));
  if (name === null) throw new Error(NO_DIAGNOSTICS);
  return name;
}

/**
 * Opens the feedback as an email, answering the name of the diagnostics
 * file made to go with it, or null. `raw` is the page's, so untrusted: it
 * is checked before the core is asked, which checks it again.
 */
export async function sendFeedback(
  call: SupportIpcDeps['call'],
  raw: unknown,
): Promise<string | null> {
  const feedback = feedbackParams(raw);
  const answer = await call('feedback.send', feedback);
  // No answer at all is the app going, its connection already let go of.
  if (typeof answer !== 'object' || answer === null) {
    throw new Error(NO_FEEDBACK);
  }
  return fileNameOf(answer);
}

export function registerSupportIpc(deps: SupportIpcDeps): void {
  const { handle } = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  handle(SUPPORT_IPC.diagnostics, () => sendDiagnostics(deps.call));
  // One email at a time: a second asked while the first is being opened
  // would open the same message twice.
  let sending = false;
  handle(SUPPORT_IPC.feedback, async (raw: unknown) => {
    if (sending) throw new Error(FEEDBACK_UNDER_WAY);
    sending = true;
    try {
      return await sendFeedback(deps.call, raw);
    } finally {
      sending = false;
    }
  });
}
