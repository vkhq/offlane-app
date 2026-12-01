// What each open tab is called, and the dot on one whose run ended while
// another tab was in front, for the tab bar. A tab on a tool is named after
// what its page works on ("demo.mov · Trim"), so several tabs of one tool
// can be told apart. The dots are kept in memory only, until each tab is
// seen.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { TabWork } from './busyTabs';
import { pagePath, pathOf, type Tab } from './components/tabs';
import {
  type Finished,
  outcomeOf,
  settleDots,
  tabName,
  workOf,
} from './components/tabWork';
import { useDownloads } from './downloads';
import { onTabStateChange, readTabValue } from './tabState';
import { useAllJobs } from './toolkit/jobs';
import { tools } from './tools';

// Bumped when a tab's files or link change, told once things settle, as
// busyTabs does for runs.
let version = 0;
const subscribe = (notify: () => void) => {
  let queued = false;
  return onTabStateChange((_tab, slot) => {
    if (!/:(items|link)$/.test(slot)) return;
    version += 1;
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      notify();
    });
  });
};

/** Each tool tab's name while it works on something, by tab id. */
export function useTabNames(
  tabs: Tab[],
): Map<string, { label: string; title: string }> {
  useSyncExternalStore(subscribe, () => version);
  const names = new Map<string, { label: string; title: string }>();
  for (const tab of tabs) {
    const path = pagePath(pathOf(tab));
    const tool = tools.find((candidate) => `/${candidate.id}` === path);
    if (!tool) continue;
    const work = workOf({
      items: readTabValue(tab.id, path, 'items'),
      link: readTabValue(tab.id, path, 'link'),
    });
    if (work) names.set(tab.id, tabName(work, tool.name));
  }
  return names;
}

const same = (
  a: ReadonlyMap<string, Finished>,
  b: ReadonlyMap<string, Finished>,
) => a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);

/**
 * The tabs whose runs ended while another tab was in front, and how (see
 * settleDots): each keeps its dot until it is shown.
 */
export function useFinishedTabs(
  tabs: Tab[],
  activeId: string,
  busy: Map<string, TabWork>,
): ReadonlyMap<string, Finished> {
  const toolJobs = useAllJobs();
  const downloads = useDownloads();
  const [dots, setDots] = useState<ReadonlyMap<string, Finished>>(new Map());
  const was = useRef(new Map<string, string[]>());
  useEffect(() => {
    const statusOf = (id: string): string | undefined =>
      toolJobs.find((job) => job.id === id)?.status ??
      downloads.find((job) => job.id === id)?.status;
    const next = settleDots({
      dots,
      wasBusy: was.current,
      busyNow: new Set(busy.keys()),
      activeId,
      open: new Set(tabs.map((tab) => tab.id)),
      outcome: (runs) => outcomeOf(runs.map(statusOf)),
    });
    was.current = new Map(
      [...busy].map(([id, work]) => [id, work.runs.map((run) => run.id)]),
    );
    if (!same(next, dots)) setDots(next);
  });
  return dots;
}
