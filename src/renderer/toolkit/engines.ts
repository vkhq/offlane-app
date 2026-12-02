import { useMemo, useSyncExternalStore } from 'react';

import {
  type EngineOffer,
  type EngineView,
  resolveEngine,
} from '../../shared/engines';
import type { Reason } from '../../shared/helper/reasons';
import type { CantRun } from '../../shared/launcher/cantRun';
import { type EngineFiles, offersForFiles } from '../../shared/media/engines';
import { engineOption, type Options } from '../../shared/tools';
import { liveStore } from '../liveStore';
import { openSettings } from '../settingsModal';
import { outOfReach } from './readiness';
import { useMacView } from './ready';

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

/** No files: what a tool offers before it is given any. */
const noFiles: EngineFiles = { inputs: [], attachments: {} };

/**
 * The engines tool `toolId` offers, kept up to date; null until known.
 * With `files`, as they stand for those files: macOS's is held back where
 * it can't read one, as main holds it back for the run.
 */
export function useEngineOffers(
  toolId: string,
  files: EngineFiles = noFiles,
): readonly EngineOffer[] | null {
  const view = useSyncExternalStore(store.subscribe, store.get);
  const offers = view ? (view[toolId] ?? []) : null;
  // Worked out again only when the names change, not at each render.
  const key = JSON.stringify(files);
  return useMemo(
    () => offers && offersForFiles(toolId, offers, JSON.parse(key)),
    [toolId, offers, key],
  );
}

/** Why no engine of `tool` can run on this Mac, kept up to date; null
 *  while one can, or it isn't known (see outOfReach). */
export function useOutOfReach(tool: { id: string }): CantRun | null {
  const offers = useEngineOffers(tool.id);
  const view = useMacView();
  return useMemo(
    () => outOfReach(tool.id, offers, view),
    [tool.id, offers, view],
  );
}

/** The names of `inputs` and of the file chosen for each file option, as
 *  useEngineOffers takes them. */
export function engineFiles(
  inputs: readonly ({ name: string } | string | null | undefined)[],
  attachments: Readonly<Record<string, { name: string } | undefined>>,
): EngineFiles {
  return {
    inputs: inputs.flatMap((input) =>
      input && typeof input !== 'string' ? [input.name] : [],
    ),
    attachments: Object.fromEntries(
      Object.entries(attachments).flatMap(([key, file]) =>
        file ? [[key, file.name]] : [],
      ),
    ),
  };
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
