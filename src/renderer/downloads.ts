import { useSyncExternalStore } from 'react';

import { sizeText } from 'offlane-core/shared/launcher/held';
import type { Job } from 'offlane-core/shared/types';
import { liveStore } from './liveStore';

// Ids of the downloads there are now, and whether the first full list has
// arrived: until then, one not seen yet may simply not have been heard of.
const present = new Set<string>();
let listed = false;

/**
 * Whether download `id` is gone: removed from the list (or never kept), as
 * opposed to just started and not yet heard of.
 */
export const isDownloadGone = (id: string) => listed && !present.has(id);

/** Lets the store take in jobs before their events arrive (see below). */
let take: ((list: Job[]) => void) | null = null;

const jobs = liveStore<Job[]>([], (set) => {
  const byId = new Map<string, Job>();
  const publish = () => {
    present.clear();
    for (const id of byId.keys()) present.add(id);
    // Newest first, as the list shows them.
    set([...byId.values()].sort((a, b) => b.createdAt - a.createdAt));
  };
  window.downloader.onJobUpdated((job) => {
    byId.set(job.id, job);
    publish();
  });
  window.downloader.onJobRemoved((id) => {
    byId.delete(id);
    publish();
  });
  void window.downloader.listJobs().then((list) => {
    // An event may have arrived first; it is the fresher copy.
    for (const job of list) if (!byId.has(job.id)) byId.set(job.id, job);
    listed = true;
    publish();
  });
  take = (list) => {
    for (const job of list) if (!byId.has(job.id)) byId.set(job.id, job);
    publish();
  };
});

/** Every download, newest first. */
export const useDownloads = () =>
  useSyncExternalStore(jobs.subscribe, jobs.get);

/** The same, for what isn't drawn. */
export const downloadsNow = jobs.get;

/** A file's size as every page of Offlane says it: "259 KB", "4.2 MB". A
 *  kilobyte is 1000 bytes, as Finder counts them and as the launcher and
 *  its list of captures say sizes, so one file has one size everywhere. */
export function formatBytes(bytes: number) {
  return sizeText(bytes);
}

/**
 * What the core noted of a finished download ("Saved as 3 files, …"), or
 * undefined for none. The core's types don't name it yet, and an older core
 * never sends it, so it is taken only where it is text.
 */
export function downloadNote(job: Job): string | undefined {
  if (job.status !== 'completed') return undefined;
  const { note } = job as { note?: unknown };
  return typeof note === 'string' ? note.trim() || undefined : undefined;
}

/**
 * Takes in downloads just started, as the queue handed them back, so the list
 * knows them before their first event: until then a page would take them
 * for gone (see above).
 */
export function noteDownloads(list: Job[]) {
  take?.(list);
}
