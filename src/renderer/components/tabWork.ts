// What a tab's page holds, as the tab bar shows it and as opening a tool
// decides where to go: its name after the file it works on, whether it is
// empty enough to reuse, and the dot left on it when its run ends while
// another tab is in front. Plain logic, no React, so the unit tests load it.

/** The key a page keeps with its tab while it holds changes not yet
 *  saved: what they are changes to (a PDF's name), or null for none.
 *  Closing the tab asks first (see busyTabs.ts). */
export const UNSAVED_KEY = 'unsaved';

/** The most characters of a file's name a tab shows. */
export const TAB_NAME_CHARACTERS = 22;

/**
 * `name` at most `max` characters long, cut in the middle so its start and
 * its extension both show: "holiday-in-…ummer.mov".
 */
export function middleCut(name: string, max = TAB_NAME_CHARACTERS): string {
  const chars = [...name];
  if (chars.length <= max) return name;
  const dot = name.lastIndexOf('.');
  const ext =
    dot > 0 && name.length - dot <= 6 ? Array.from(name.slice(dot)) : [];
  const room = Math.max(2, max - 1 - ext.length);
  const head = Math.ceil(room / 2);
  const tail = room - head;
  const stem = chars.slice(0, chars.length - ext.length);
  return `${stem.slice(0, head).join('')}…${stem.slice(stem.length - tail).join('')}${ext.join('')}`;
}

/** What a page works on, by the values it keeps with its tab: its first
 *  file's name, or its link without the scheme; null when it has none. */
export function workOf(values: Record<string, unknown>): string | null {
  const plain = (link: string) => link.trim().replace(/^https?:\/\//i, '');
  const items = Array.isArray(values.items) ? values.items : [];
  const first: unknown = items[0];
  if (typeof first === 'string' && first.trim()) return plain(first);
  const name = (first as { name?: unknown } | null)?.name;
  if (typeof name === 'string' && name) return name;
  return typeof values.link === 'string' && values.link.trim()
    ? plain(values.link)
    : null;
}

/**
 * A tab's name while its page works on something: "demo.mov · Trim", the
 * file's name cut in the middle and the tool's first word; and its full
 * name, for the tab's tooltip.
 */
export function tabName(
  work: string,
  tool: string,
): { label: string; title: string } {
  const verb = tool.split(/\s+/)[0] || tool;
  return { label: `${middleCut(work)} · ${verb}`, title: `${work} · ${tool}` };
}

const isEmptyList = (value: unknown) =>
  value === undefined || (Array.isArray(value) && value.length === 0);

/**
 * Whether a tab's page is truly empty, so opening its tool again can use it
 * rather than add a tab: no files, link, results or steps, options never
 * changed, attachments none, and no session (a page with one is History's).
 */
export function isEmptyPage(values: Record<string, unknown>): boolean {
  const attachments = values.attachments;
  return (
    isEmptyList(values.items) &&
    (values.link === undefined || values.link === '') &&
    isEmptyList(values.jobs) &&
    isEmptyList(values.steps) &&
    values.edited !== true &&
    (values.session === undefined || values.session === null) &&
    (attachments === undefined ||
      (typeof attachments === 'object' &&
        attachments !== null &&
        Object.keys(attachments).length === 0))
  );
}

/**
 * The tab a tool opened with something (or from the launcher) goes into:
 * one showing just that page (`path`, with no session in it) whose page is
 * empty, the one in front first, else the first in the strip; null for a
 * new tab.
 */
export function reusableTab(
  tabs: readonly { id: string; path: string }[],
  path: string,
  activeId: string,
  empty: (id: string) => boolean,
): string | null {
  const fits = tabs.filter((tab) => tab.path === path && empty(tab.id));
  return (fits.find((tab) => tab.id === activeId) ?? fits[0])?.id ?? null;
}

/** How a tab's run ended, for its dot: failed is red. */
export type Finished = 'done' | 'failed';

/**
 * The tabs' dots once the work in them changes. A tab whose runs were
 * under way and no longer are gets one unless it is in front: red if any
 * failed, else plain if any finished (runs all cancelled leave none). The
 * tab in front, one at work again, and closed ones lose theirs.
 */
export function settleDots({
  dots,
  wasBusy,
  busyNow,
  activeId,
  open,
  outcome,
}: {
  dots: ReadonlyMap<string, Finished>;
  /** The runs under way in each tab before, by tab. */
  wasBusy: ReadonlyMap<string, readonly string[]>;
  busyNow: ReadonlySet<string>;
  activeId: string;
  open: ReadonlySet<string>;
  /** How these runs ended, now they have. */
  outcome: (runs: readonly string[]) => Finished | null;
}): Map<string, Finished> {
  const next = new Map(dots);
  for (const [tab, runs] of wasBusy) {
    if (busyNow.has(tab) || tab === activeId || !open.has(tab)) continue;
    const ended = outcome(runs);
    if (!ended) continue;
    // A failure stays red until seen, whatever ends after it.
    if (next.get(tab) !== 'failed') next.set(tab, ended);
  }
  for (const tab of next.keys()) {
    if (tab === activeId || busyNow.has(tab) || !open.has(tab)) {
      next.delete(tab);
    }
  }
  return next;
}

/** How a set of runs ended, from each one's status: tools' "done" and
 *  "failed", downloads' "completed" and "failed". */
export function outcomeOf(statuses: readonly (string | undefined)[]) {
  if (statuses.includes('failed')) return 'failed' as const;
  if (statuses.some((status) => status === 'done' || status === 'completed')) {
    return 'done' as const;
  }
  return null;
}

/**
 * What closing tabs asks first, when they are at work (`runs`, each what it
 * is doing and to what) or hold changes not yet saved (`unsaved`, what
 * each is a change to): a title, why, and the button that closes anyway.
 */
export function closeWords({
  runs,
  tabs,
  unsaved,
}: {
  runs: readonly { verb: string; name: string }[];
  /** How many of the tabs are at work or hold changes. */
  tabs: number;
  unsaved: readonly string[];
}): { title: string; body: string; confirm: string } {
  const one = tabs === 1;
  const title = one ? 'Close this tab?' : `Close ${tabs} tabs?`;
  const them = one ? 'the tab' : 'these tabs';
  const changes =
    unsaved.length === 1
      ? `Changes to “${unsaved[0]}” haven’t been saved`
      : `Changes to ${unsaved.length} files haven’t been saved`;
  if (runs.length === 0) {
    return {
      title,
      body: `${changes}. Closing ${them} will lose them.`,
      confirm: 'Close Without Saving',
    };
  }
  const [first] = runs;
  const working =
    runs.length === 1
      ? `It’s still ${first.verb.toLowerCase()} “${first.name}”. Closing ${them} will stop it, and what it has done so far will be lost.`
      : `${runs.length} tasks are still running${
          runs.every((run) => run.verb === first.verb)
            ? ` (${first.verb.toLowerCase()})`
            : ''
        }. Closing ${them} will stop them, and what they have done so far will be lost.`;
  return {
    title,
    body: unsaved.length > 0 ? `${working} ${changes} either.` : working,
    confirm: runs.length === 1 ? 'Stop & Close' : 'Stop All & Close',
  };
}

/** What Start Over asks first on a page holding changes to `work` not yet
 *  saved, as starting over loses them. */
export const startOverWords = (work: string) => ({
  title: 'Start over?',
  body: `Changes to “${work}” haven’t been saved. Starting over will lose them.`,
  confirm: 'Start Over',
  keep: 'Keep Editing',
});

/** The tokens of the files a page keeps with its tab (`values.items`):
 *  those saved by reference, as a link or the launcher adds them; a file
 *  dropped on the page has none yet. */
function savedTokens(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const { kind, token } = (item ?? {}) as { kind?: unknown; token?: unknown };
    return kind === 'saved-file' && typeof token === 'string' ? [token] : [];
  });
}

/**
 * The tab whose page `path` already holds just the files `tokens` (by
 * their saved files' tokens, which are the same each time a file is
 * added), for a link that opens a tool with them to show rather than add
 * another: the one in front first, else the first in the strip; null for
 * none. `itemsOf` gives a tab's files as its page keeps them.
 */
export function tabHolding(
  tabs: readonly { id: string; path: string }[],
  path: string,
  tokens: readonly string[],
  activeId: string,
  itemsOf: (id: string) => unknown,
): string | null {
  const wanted = new Set(tokens);
  if (wanted.size === 0) return null;
  const fits = tabs.filter((tab) => {
    if (tab.path.split('?')[0] !== path) return false;
    const held = itemsOf(tab.id);
    const have = new Set(savedTokens(held));
    return (
      Array.isArray(held) &&
      held.length === have.size &&
      have.size === wanted.size &&
      [...wanted].every((token) => have.has(token))
    );
  });
  return (fits.find((tab) => tab.id === activeId) ?? fits[0])?.id ?? null;
}

/**
 * Whether a page opened with files may show a tab already holding them
 * (see tabHolding): only for a link (`via`), and only one that sets no
 * options (`values`), which would change what that tab was set to, and
 * offers no way back to the app it came from (`handsBack`), which a tab
 * already open isn't given.
 */
export const reusesHoldingTab = (
  via: string | undefined,
  values: boolean,
  handsBack: boolean,
) => via === 'link' && !values && !handsBack;
