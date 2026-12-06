// SPDX-License-Identifier: GPL-3.0-or-later
// What Settings › Privacy and the question say. Pure, so it is tested
// without a page.
import type { UsageSent, UsageState } from 'offlane-core/shared/usage/api';

/** The question, put once. */
export const ASK_TEXT =
  'Help improve Offlane by sharing anonymous usage data? Only what you do in Offlane is counted, never your files, names or what you type.';

/** Under the switch: what is and isn't sent. */
export const SHARING_NOTE =
  'Sends which tools and parts of Offlane you use, to help improve it. Never your files, names or what you type.';

/** Under the switch, in a build with nowhere to send to. */
export const NOT_AVAILABLE = 'Not available in this build.';

/** One event as it was sent: its name, then every value that went with
 *  it, exactly as they went. */
export function sentLine(sent: UsageSent): { name: string; details: string } {
  const values = Object.entries(sent.params).map(
    ([key, value]) => `${key}: ${value}`,
  );
  return {
    name: sent.name,
    details: [`face: ${sent.face}`, ...values].join(' · '),
  };
}

/** When it was sent: "10:42", "Yesterday, 18:05", "3 Dec, 18:05". */
export function sentTime(
  at: number,
  now = Date.now(),
  locale?: string,
): string {
  const when = new Date(at);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const time = when.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (same(when, today)) return time;
  if (same(when, yesterday)) return `Yesterday, ${time}`;
  const day = when.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(when.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  });
  return `${day}, ${time}`;
}

/** Beside the Recent Events heading: how many wait to be sent. */
export function waitingWords(state: UsageState): string {
  if (!state.on) return '';
  if (state.queued === 0) return 'Nothing waiting to be sent';
  return state.queued === 1
    ? '1 event waiting to be sent'
    : `${state.queued} events waiting to be sent`;
}

/** In place of the list when it is empty. */
export function emptyWords(state: UsageState): string {
  if (!state.on) return 'Nothing is sent while sharing is off.';
  return 'Nothing has been sent yet.';
}
