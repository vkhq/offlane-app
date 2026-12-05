// History's list, as the page has always had it: every session, newest
// first. The core hands it out a page at a time (`sessions.page`), as the
// whole list, each session with its picture, is soon more than one answer
// over the core's socket may carry; the pages are put together here.
//
// No Electron import, so the unit tests load it as it is.
import { errorCodes } from 'offlane-core/shared/core/errors';
import type { SessionSummary } from 'offlane-core/shared/types';

/** The most sessions History shows, as the core's whole list did. */
export const HISTORY_LIMIT = 500;

/** The most pages asked for, so a core that never says "last" is not
 *  asked forever. */
const MAX_PAGES = HISTORY_LIMIT;

type Page = { sessions: SessionSummary[]; next: string | null };

/**
 * Every session, newest first, gathered page by page with `call`. A core
 * older than the app's, which has no pages yet (it is asked to make way
 * for the app's own, which may not have happened yet), is asked for its
 * whole list instead.
 */
export async function historyList(
  call: (method: string, params?: unknown) => Promise<unknown>,
  codeOf: (error: unknown) => number | undefined,
): Promise<SessionSummary[]> {
  const sessions: SessionSummary[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    let page: Page;
    try {
      page = (await call('sessions.page', after ? { after } : {})) as Page;
    } catch (error) {
      if (pages === 0 && codeOf(error) === errorCodes.noMethod) {
        return (await call('sessions.list')) as SessionSummary[];
      }
      throw error;
    }
    // A session saved again while the pages are read moves to the top,
    // past where they have got to; saving it tells the page to read the
    // list again, which finds it. Kept once, should one come twice.
    for (const session of page.sessions) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      sessions.push(session);
    }
    if (!page.next || sessions.length >= HISTORY_LIMIT) break;
    after = page.next;
  }
  return sessions.slice(0, HISTORY_LIMIT);
}
