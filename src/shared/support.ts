// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Support: Send Diagnostics and Send Feedback, as the main
// window's page and the app's main speak of them. The core makes the
// diagnostics file and opens the email (`diagnostics.send`,
// `feedback.send`); main asks it on the app's own connection and hands the
// page only the file's name, never where it is.
//
// No Electron, Node or React here: both sides load it.
import {
  type Feedback,
  FEEDBACK_LONGEST,
  FeedbackError,
  feedbackParams,
} from 'offlane-core/shared/diagnostics/feedback';

export const SUPPORT_IPC = {
  diagnostics: 'support:send-diagnostics',
  feedback: 'support:send-feedback',
} as const;

/** `window.support`: Settings › Support. */
export interface SupportApi {
  /** Makes the diagnostics file and shows it in Finder, answering its
   *  name. */
  sendDiagnostics(): Promise<string>;
  /** Opens the feedback as an email in the person's email app, answering
   *  the name of the diagnostics file made to go with it, or null. */
  sendFeedback(feedback: Feedback): Promise<string | null>;
}

/** The longest file name passed on; the core's own are far shorter. */
const MAX_NAME = 200;

/** How close to the longest message the form starts counting. */
const COUNT_FROM = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The diagnostics file's name in the core's answer, or null where there is
 * none. Only a plain name is passed on: anything with a folder in it is
 * left out, so a damaged answer can't tell a page where things are kept.
 */
export function fileNameOf(answer: unknown): string | null {
  if (!isRecord(answer)) return null;
  const { name } = answer;
  if (typeof name !== 'string' || name === '' || name.length > MAX_NAME) {
    return null;
  }
  // No folder, and no character a name can't hold.
  // oxlint-disable-next-line no-control-regex
  return /[/\\\u0000-\u001f]/.test(name) ? null : name;
}

/**
 * What is wrong with the form as it stands, in words for the form to show,
 * or null when it can be sent. The same check the core makes, so the person
 * is told before anything is asked of it.
 */
export function feedbackProblem(text: string, email: string): string | null {
  try {
    feedbackParams({ text, email, diagnostics: false });
    return null;
  } catch (error) {
    if (error instanceof FeedbackError) return error.message;
    throw error;
  }
}

/** How much room the message has left, said only near the end of it:
 *  "120 characters left", "Too long by 30 characters". */
export function roomWords(text: string): string {
  const left = FEEDBACK_LONGEST - text.length;
  if (left > COUNT_FROM) return '';
  const letters = (n: number) => (n === 1 ? '1 character' : `${n} characters`);
  return left >= 0 ? `${letters(left)} left` : `Too long by ${letters(-left)}`;
}

/** What Send Diagnostics did. */
export const diagnosticsDoneWords = (name: string): string =>
  `Saved in Downloads as “${name}”. Finder is showing it.`;

/** What Send Feedback did, with the diagnostics file's name if one was
 *  made: a link can't attach a file, so the person is asked to. */
export const feedbackDoneWords = (name: string | null): string =>
  name === null
    ? 'Your email app has the message, ready to send.'
    : `Your email app has the message. Attach “${name}”, which Finder is showing, then send it.`;
