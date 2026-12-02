import { useSyncExternalStore } from 'react';

import {
  type EngineOffer,
  type EngineView,
  resolveEngine,
} from '../../shared/engines';
import type { Reason } from '../../shared/helper/reasons';
import { engineOption, type Options } from '../../shared/tools';
import { liveStore } from '../liveStore';
import { openSettings } from '../settingsModal';

/** What main says each tool's engines are (see EngineView); null until it
 *  has. */
const store = liveStore<EngineView | null>(null, (set) => {
  if (!window.engines) return;
  // Its changes from now on, then how it stands, unless a change came first.
  let changed = false;
  window.engines.onChanged((view) => {
    changed = true;
    set(view);
  });
  window.engines
    .view()
    .then((view) => changed || set(view))
    .catch((error: unknown) =>
      console.warn('The engines tools offer were not read:', error),
    );
});

/** The engines tool `toolId` offers, kept up to date; null until known. */
export function useEngineOffers(toolId: string): readonly EngineOffer[] | null {
  const view = useSyncExternalStore(store.subscribe, store.get);
  return view ? (view[toolId] ?? []) : null;
}

/** The engine `values` run on, of `offers`; null for a tool without an
 *  Engine option, or while its engines aren't known. */
export function chosenEngine(
  options: Options,
  values: Readonly<Record<string, unknown>>,
  offers: readonly EngineOffer[] | null,
): EngineOffer | null {
  const found = engineOption(options);
  if (!found || !offers) return null;
  return resolveEngine(offers, String(values[found[0]] ?? ''));
}

/**
 * Why a tool with an Engine option can't run on the engine chosen: macOS's
 * reason, if that is the one; null if it can run. Undefined for a tool
 * without one, or while its engines aren't known, when the Mac's reason
 * for the tool holds instead.
 */
export function engineReason(
  options: Options,
  values: Readonly<Record<string, unknown>>,
  offers: readonly EngineOffer[] | null,
): Reason | null | undefined {
  const offer = chosenEngine(options, values, offers);
  if (!offer) return undefined;
  return offer.ready ? null : offer.reason;
}

/** Engines are downloaded and removed in Settings: Settings › Toolkits for
 *  now, where the Media toolkit is. */
export const manageEngines = () => openSettings('toolkits');
