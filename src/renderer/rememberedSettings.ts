import type { RememberedSettings } from 'offlane-core/shared/toolSettings';
import { liveStore } from './liveStore';

/**
 * What each tool was last run with, from the page or the launcher, as main
 * keeps it: read as the app starts, so a page has it before it first
 * shows, and again whenever the window comes forward (a run in the launcher
 * may have changed it) and after a page runs a tool.
 */
const store = liveStore<RememberedSettings>({}, (set) => {
  const load = () => {
    window.toolSettings
      ?.all()
      .then(set)
      .catch((error: unknown) =>
        console.warn('The settings tools last ran with were not read:', error),
      );
  };
  load();
  window.addEventListener('focus', load);
  refresh = load;
});

let refresh = () => {};

/** Starts reading them, as the app starts. */
export const loadRememberedSettings = () => void store.subscribe(() => {});

/** Reads them again: a tool has just been run. */
export const refreshRememberedSettings = () => refresh();

/** What a tool was last run with, of what it keeps, as known now. */
export const rememberedFor = (toolId: string) =>
  Object.hasOwn(store.get(), toolId) ? store.get()[toolId] : undefined;
