// What the page knows of engine downloads, kept in step with main: how
// each is going and what Settings › Engines lists; the sheet asked for,
// if one is; and, by tool, the engine a person asked to download from that
// tool's page, which the tool switches to once it is there.

import { useEffect, useSyncExternalStore } from 'react';

import {
  type EngineDownload,
  type EngineDownloadsView,
} from '../../shared/engineDownloads';
import type { EngineArea, EngineOffer } from '../../shared/engines';
import { liveStore } from '../liveStore';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** What main says of the downloads; null until it has. */
const store = liveStore<EngineDownloadsView | null>(null, (set) => {
  // A page with no way to ask (most bench stories) never knows.
  if (!window.engineDownloads) return;
  let changed = false;
  window.engineDownloads.onChanged((view) => {
    changed = true;
    set(view);
  });
  window.engineDownloads
    .view()
    .then((view) => changed || set(view))
    .catch((error: unknown) =>
      console.warn('The engine downloads were not read:', error),
    );
});

export const useEngineDownloads = () =>
  useSyncExternalStore(store.subscribe, store.get);

/** Sets what main said, for a bench story with no main. */
export const setEngineDownloadsView = (view: EngineDownloadsView) =>
  store.set(view);

// The sheet.

/** An engine to show the sheet for, and who asked. */
export type SheetTarget = {
  area: EngineArea;
  id: string;
  /** The tool whose page asked: it switches to the engine once it is
   *  downloaded. */
  toolId?: string;
};

type SheetAsk = SheetTarget & {
  /** Told whether its download started. */
  done: (started: boolean) => void;
};

let asked: SheetAsk | null = null;
const sheetListeners = new Set<() => void>();
const setAsked = (next: SheetAsk | null) => {
  asked = next;
  sheetListeners.forEach((listener) => listener());
};

/** The sheet asked for, if one is. */
export const useSheetAsked = () =>
  useSyncExternalStore(
    (listener) => {
      sheetListeners.add(listener);
      return () => sheetListeners.delete(listener);
    },
    () => asked,
  );

/**
 * Shows the download sheet for an engine; resolves with whether its
 * download started (false on Cancel). Nothing downloads before the sheet's
 * Download is pressed. While one sheet is showing, another isn't opened
 * over it: a second press resolves false.
 */
export function openDownloadSheet(target: SheetTarget): Promise<boolean> {
  if (asked) return Promise.resolve(false);
  return new Promise((resolve) => {
    setAsked({
      ...target,
      done: (started) => {
        setAsked(null);
        if (started && target.toolId) {
          setPending(target.toolId, { engine: target.id, seen: false });
        }
        resolve(started);
      },
    });
  });
}

// Downloads asked for from a tool's page.

/** The engine a tool's page asked to download, and whether its download
 *  has been seen under way yet (until it has, its absence means only that
 *  main hasn't said so). */
type Pending = { engine: string; seen: boolean };

const pending = liveStore<Record<string, Pending>>({}, () => {});

function setPending(toolId: string, value: Pending | null) {
  const next = { ...pending.get() };
  if (value) next[toolId] = value;
  else delete next[toolId];
  pending.set(next);
}

/**
 * The download a tool's page shows in place of its button: the one asked
 * for from that tool, until it is done (when `use` switches the tool's
 * Engine option to it), stopped, or its failure is put aside; else, while
 * the tool can't run (`blocked`), any engine of its area under way. Null
 * when there is none.
 */
export function useToolDownload(
  toolId: string,
  area: EngineArea | null,
  offers: readonly EngineOffer[] | null,
  blocked: boolean,
  use: (engine: string) => void,
): { offer: EngineOffer; download: EngineDownload | null } | null {
  const view = useEngineDownloads();
  const asks = useSyncExternalStore(pending.subscribe, pending.get);
  const ask = asks[toolId] ?? null;
  const offer = ask && offers?.find((one) => one.id === ask.engine);
  const download = ask && view ? (view.downloads[ask.engine] ?? null) : null;
  // Done: the tool runs on it from now on. Seen going and now gone without
  // being done: stopped, so nothing more is shown.
  const ready = !!offer?.ready;
  const gone = !!ask?.seen && !download && !ready;
  useEffect(() => {
    if (!ask) return;
    if (ready) {
      use(ask.engine);
      setPending(toolId, null);
    } else if (gone) setPending(toolId, null);
    else if (download && !ask.seen) {
      setPending(toolId, { ...ask, seen: true });
    }
  });
  if (ask && offer && !ready && !gone) return { offer, download };
  if (!blocked || !view || !offers) return null;
  for (const candidate of offers) {
    const going = view.downloads[candidate.id];
    if (going && going.state !== 'error') {
      return { offer: candidate, download: going };
    }
  }
  return null;
}

/** Puts aside what a tool's page shows of a download that failed. */
export const dismissToolDownload = (toolId: string) => setPending(toolId, null);

// Actions. Each resolves with why it failed, in words, or null.

async function act(action: () => Promise<void>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    return errorText(error);
  }
}

export const startEngineDownload = (area: EngineArea, id: string) =>
  act(() => window.engineDownloads.start(area, id));

export const cancelEngineDownload = (area: EngineArea, id: string) =>
  act(() => window.engineDownloads.cancel(area, id));

export const removeEnginePart = (id: string) =>
  act(() => window.engineDownloads.remove(id));

export const updateEngineFamily = (program: string) =>
  act(() => window.engineDownloads.update(program));
