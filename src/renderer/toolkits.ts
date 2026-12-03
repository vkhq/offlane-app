import { useSyncExternalStore } from 'react';

import {
  type ToolkitId,
  type ToolkitStatus,
  missingToolkits,
} from 'offlane-core/shared/toolkits';
import { liveStore } from './liveStore';
import { useEngineOffers } from './toolkit/engines';
import { pageToolkits } from './toolkit/readiness';
import type { Tool } from './toolkit/types';

// Every toolkit's status, kept in step with the main process: what is
// installed, what is offered, and how each install is going. Tool pages,
// Home, the sidebar, quick search, Settings and the first-launch screen all
// read it from here.

const store = liveStore<ToolkitStatus[] | null>(null, (set) => {
  // A page with no way to ask (a bench story) never knows.
  if (!window.toolkits) return;
  window.toolkits.onChanged(set);
  void window.toolkits.list().then(set);
});

/** Every toolkit, or null until the first answer arrives. */
export const useToolkits = () =>
  useSyncExternalStore(store.subscribe, store.get);

/** One toolkit's status, or null until known. */
export const useToolkit = (id: ToolkitId) =>
  useToolkits()?.find((toolkit) => toolkit.id === id) ?? null;

/**
 * The toolkits a tool requires that aren't installed: empty when it is
 * ready to use. For a tool with an Engine option, only those the engine it
 * would run on needs (see pageToolkits): macOS's media engine needs no
 * FFmpeg. Null until the statuses and the engines arrive, so a page
 * doesn't flash a prompt for a toolkit that turns out to be there, or not
 * needed.
 */
export function useMissingToolkits(
  tool: Pick<Tool, 'id' | 'requires'> | undefined,
): ToolkitStatus[] | null {
  const list = useToolkits();
  const offers = useEngineOffers(tool?.id ?? '');
  if (!tool?.requires?.length) return [];
  // Where engines can't be asked at all, no tool has one.
  if (!list || (offers === null && window.engines)) return null;
  return missingToolkits(pageToolkits(tool.requires, offers ?? []), list);
}

/** "Needs the Media toolkit", for tooltips and quiet labels. */
export const needsText = (missing: readonly ToolkitStatus[]) =>
  missing.length === 0
    ? ''
    : `Needs the ${missing.map((toolkit) => toolkit.name).join(' and ')} toolkit${missing.length > 1 ? 's' : ''}`;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Installs (or updates, or switches the variant of) a toolkit. Resolves
 * with an error message, or null on success or cancel: progress and errors
 * also arrive in the toolkit's status, which every view shows.
 */
export async function installToolkit(
  id: ToolkitId,
  variant?: string,
): Promise<string | null> {
  try {
    store.set(await window.toolkits.install(id, variant));
    return null;
  } catch (error) {
    // Canceling isn't a failure worth showing.
    return /canceled/i.test(errorText(error)) ? null : errorText(error);
  }
}

export async function removeToolkit(id: ToolkitId): Promise<string | null> {
  try {
    store.set(await window.toolkits.remove(id));
    return null;
  } catch (error) {
    return errorText(error);
  }
}

export const cancelToolkit = (id: ToolkitId) => void window.toolkits.cancel(id);

export async function checkToolkitUpdates(): Promise<string | null> {
  try {
    store.set(await window.toolkits.checkForUpdates());
    return null;
  } catch (error) {
    return errorText(error);
  }
}
