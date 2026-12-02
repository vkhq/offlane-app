import {
  app,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';

import type { IpcResult } from '../../shared/ipc';
import {
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
  type PasteAnswer,
  type LauncherSettingsState,
  type LauncherState,
} from '../../shared/launcher/types';
import {
  type ActionDeps,
  enabledExternal,
  holdItems,
  filesToDrag,
  listActions,
  runItem,
  runJobAction,
} from './actions';
import { parseScope } from '../../shared/launcher/query';
import { byScore } from '../../shared/launcher/rank';
import {
  checkRelease,
  heldItem,
  type HeldState,
} from '../../shared/launcher/held';
import {
  checkTypedRequest,
  type TypedAnswer,
} from '../../shared/launcher/params';
import { checkSearch } from './search';
import { confirmTime } from '../../shared/launcher/confirm';
import type { PanelHandle } from './window';

export interface LauncherIpcDeps extends ActionDeps {
  panel: PanelHandle;
  /** The page has asked how things stand: it listens by now. */
  asked: () => void;
  /** What every URL of the launcher page starts with. */
  launcherOrigin: string;
  /** Stops every hotkey while a new one is pressed, or starts them again. */
  recordHotkey: (recording: boolean) => void;
  /** Lets go of what is held, or of the file added last. */
  letGo: (last: boolean) => void;
  /** Holds what was dropped, or adds it; `paths` is untrusted. */
  holdFiles: (paths: unknown, add: boolean) => Promise<HeldState | null>;
  /** Holds a dropped link; untrusted. */
  holdLink: (url: unknown) => void;
  /** Holds what is on the clipboard, read now. */
  paste: () => Promise<PasteAnswer>;
  /** Icons by key, as data URLs; `keys` is untrusted and checked. */
  icons: (keys: unknown) => Promise<Record<string, string>>;
  /** Something was searched and used; `text` is untrusted. */
  searched?: (text: unknown) => void;
  /** What was searched lately, the newest first. */
  pastSearches?: () => string[];
}

/**
 * Handlers that take messages only from pages whose URL starts with
 * `origin`. As in ../ipc.ts, every request is answered with an IpcResult
 * and never throws across IPC; arguments are checked by each handler.
 */
export function fromOrigin(origin: string) {
  const allowed = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    (event.senderFrame?.url ?? '').startsWith(origin);

  /** As `handle`, given first the page that asked, for answers that
   *  belong to one window. */
  function handleFrom<A extends unknown[], R>(
    channel: string,
    fn: (sender: WebContents, ...args: A) => R | Promise<R>,
  ) {
    ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<Awaited<R>>> => {
        if (!allowed(event)) {
          return { ok: false, error: { message: 'Forbidden' } };
        }
        try {
          return { ok: true, value: await fn(event.sender, ...(args as A)) };
        } catch (error) {
          return {
            ok: false,
            error: {
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      },
    );
  }

  /** A request the page awaits: answered with an IpcResult. */
  function handle<A extends unknown[], R>(
    channel: string,
    fn: (...args: A) => R | Promise<R>,
  ) {
    handleFrom(channel, (_sender, ...args: A) => fn(...args));
  }

  /** A one-way message: no answer, and anything not from the page ignored. */
  function on(channel: string, fn: (...args: unknown[]) => void) {
    ipcMain.on(channel, (event, ...args: unknown[]) => {
      if (!allowed(event)) return;
      try {
        fn(...args);
      } catch (error) {
        console.error(`[launcher] ${channel} failed:`, error);
      }
    });
  }

  return { handle, handleFrom, on };
}

/** The launcher page's messages to main; only the launcher page may send
 *  them, checked by its URL. */
export function registerLauncherIpc(deps: LauncherIpcDeps): void {
  const { handle, on } = fromOrigin(deps.launcherOrigin);

  handle(LAUNCHER_IPC.hide, () => deps.panel.hide());
  // Runs what the page picked, named only by item id and action; checked
  // before anything is done (see actions.ts).
  handle(LAUNCHER_IPC.run, (request: unknown) => runItem(request, deps));
  // Every action for the selected item, for the ⌘K panel; checked the same.
  handle(LAUNCHER_IPC.actions, (request: unknown) =>
    listActions(request, deps),
  );
  // Apps matching what was typed (or, for nothing typed, those used most),
  // ranked as the page ranks its tools; each is kept in the item cache.
  // Files take longer, and follow with `launcher:results`.
  handle(LAUNCHER_IPC.search, (request: unknown) => {
    const { requestId, query, kinds } = checkSearch(request);
    // For a tool picked first: its files only, those Offlane made lately
    // first, and no apps.
    if (kinds) {
      deps.files.search({ requestId, query, kinds });
      return {
        requestId,
        items: [],
        outputs: deps.outputs.search(query, kinds),
      };
    }
    const { scope, text } = parseScope(query, {
      clipboard: deps.store.getSettings().clipboardHistory.enabled,
    });
    const only = (one: typeof scope) => scope === null || scope === one;
    // An empty search, if not asked for, still ends the one before.
    deps.files.search({ requestId, query: only('files') ? text : '' });
    // Not those a run that ended lately made: its own row offers them.
    const made = query.trim()
      ? new Set<string>()
      : deps.quickRuns.finishedFiles();
    const outputs =
      scope === 'outputs'
        ? deps.outputs.search(text)
        : query.trim()
          ? []
          : deps.outputs
              .suggested()
              .filter(({ id }) => !made.has(id.slice('output:'.length)));
    if (scope === 'clipboard') {
      return { requestId, items: [], clips: deps.clipboard.search(text) };
    }
    if (!only('apps')) return { requestId, items: [], outputs };
    const found = deps.apps.search({ requestId, query: text });
    // Snippets and scripts too, ranked as the rest; not under "a ".
    const more =
      scope === null
        ? [...deps.snippets.search(text), ...deps.scripts.search(text)]
        : [];
    return {
      ...found,
      items: [...found.items, ...more].sort(byScore),
      outputs,
    };
  });
  on(LAUNCHER_IPC.cancel, () => deps.files.cancel());
  // Holds the files behind rows main listed this show (⇥), by their ids.
  handle(LAUNCHER_IPC.holdItems, (request: unknown) =>
    holdItems(request, deps),
  );
  // Lets go of what is held: all of it, or the file added last.
  handle(LAUNCHER_IPC.release, (request: unknown) =>
    deps.letGo(checkRelease(request)),
  );
  // What is dropped: files by the paths the preload found for them, or a
  // link; and what is pasted or chosen, which main finds itself.
  handle(LAUNCHER_IPC.holdFiles, (paths: unknown, add: unknown) =>
    deps.holdFiles(paths, add === true),
  );
  handle(LAUNCHER_IPC.holdLink, (url: unknown) => deps.holdLink(url));
  handle(LAUNCHER_IPC.paste, () => deps.paste());
  handle(LAUNCHER_IPC.choose, () => deps.chooseFiles());
  on(LAUNCHER_IPC.dragOut, (id) => {
    deps.panel
      .dragOut(filesToDrag(id, deps))
      .catch((error) => console.error('[launcher] drag failed:', error));
  });
  on(LAUNCHER_IPC.keepOpen, (keep) => deps.panel.keepOpen(keep === true));
  // Rows for a view that main searches; only one main opened this show.
  handle(
    LAUNCHER_IPC.viewSearch,
    (viewId: unknown, query: unknown, filter: unknown) =>
      deps.views.search(viewId, query, filter),
  );
  // A form filled in; only one main opened this show.
  handle(LAUNCHER_IPC.formSubmit, (viewId: unknown, values: unknown) =>
    deps.views.submit(viewId, values),
  );
  handle(LAUNCHER_IPC.formResolve, (viewId: unknown, text: unknown) =>
    deps.views.resolveForm(viewId, text),
  );
  handle(LAUNCHER_IPC.formTool, (viewId: unknown, tool: unknown) =>
    deps.views.formTool(viewId, tool),
  );
  // What is typed while files are held, read as settings: rows for this
  // hold and this text alone, whose values main keeps.
  handle(LAUNCHER_IPC.typed, (request: unknown): TypedAnswer => {
    const { requestId, text } = checkTypedRequest(request);
    const holdId = deps.held.state()?.id ?? null;
    const { rows, note } = deps.held.typed(text);
    return {
      requestId,
      holdId,
      text,
      rows: rows.map(({ row, replaces }) => ({
        item: heldItem(row),
        ...(replaces && { replaces }),
      })),
      ...(note && { note }),
    };
  });
  // ⌘Z with nothing typed: the newest run, if it has just ended.
  handle(LAUNCHER_IPC.undo, () => deps.quickRuns.undoLatest());
  // A button of a quick conversion's card.
  handle(LAUNCHER_IPC.jobAction, (id: unknown, action: unknown) =>
    runJobAction(id, action, deps),
  );
  // Icons for the rows on screen, at most 30 a call, each an app in the
  // index (see providers/icons.ts).
  handle(LAUNCHER_IPC.icons, (keys: unknown) => deps.icons(keys));
  // Asked on every show: which hidden-until-enabled tools to list, what use
  // has taught the launcher, for ranking, and how to write numbers.
  handle(LAUNCHER_IPC.state, (): LauncherState => {
    deps.asked();
    const { frecency, affinity } = deps.store.snapshot();
    return {
      enabledExternal: enabledExternal(deps.externalTools),
      ready: [...deps.ready],
      cantRun: Object.fromEntries(
        [...deps.ready].flatMap((id) => {
          const why = deps.cantRun?.(id);
          return why ? [[id, why]] : [];
        }),
      ),
      frecency,
      affinity,
      aliases: deps.bindings.aliases(),
      quicklinks: deps.quicklinks.summaries(),
      locale: app.getSystemLocale(),
      clipboardHistory: deps.store.getSettings().clipboardHistory.enabled,
      pins: deps.pins?.state() ?? { pinned: [], hidden: [] },
      returnOnFile: deps.store.getSettings().returnOnFile,
      confirmMs: confirmTime(),
      past: deps.pastSearches?.() ?? [],
      hints: deps.hints?.state() ?? [],
    };
  });
  on(LAUNCHER_IPC.recordHotkey, (recording) =>
    deps.recordHotkey(recording === true),
  );
  on(LAUNCHER_IPC.menuHeight, (height) => deps.panel.sizeMenu(height));
  on(LAUNCHER_IPC.menuReady, () => deps.panel.showMenu());
  on(LAUNCHER_IPC.ready, () => deps.panel.ready());
  on(LAUNCHER_IPC.searched, (text) => deps.searched?.(text));
  on(LAUNCHER_IPC.painted, () => deps.panel.painted());
}

/** What Settings › Launcher can do, as the launcher carries it out. */
export interface LauncherSettingsDeps {
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  get: () => LauncherSettingsState;
  /** `patch` is untrusted: the launcher checks it. */
  set: (
    patch: unknown,
  ) => LauncherSettingsState | Promise<LauncherSettingsState>;
  startRecording: () => void;
  stopRecording: () => void;
  resetLearning: () => void;
  /** `itemId` is untrusted. */
  removeBinding: (itemId: unknown) => LauncherSettingsState;
  /** `id` is untrusted. */
  removePin: (id: unknown) => LauncherSettingsState;
  openLoginItems: () => Promise<void>;
  /** Deletes what in the launcher's database can't be read, and starts it
   *  afresh. */
  resetDatabase: () => Promise<LauncherSettingsState>;
  addExcludedApp: () => Promise<LauncherSettingsState>;
  /** `bundleId` is untrusted, and `name` below. */
  removeExcludedApp: (bundleId: unknown) => LauncherSettingsState;
  requestPermission: (name: unknown) => Promise<void>;
  openScriptsFolder: () => Promise<LauncherSettingsState>;
  chooseScriptsFolder: () => Promise<LauncherSettingsState>;
  turnOffScripts: () => Promise<LauncherSettingsState>;
}

/** Settings › Launcher's messages to main; only the main window's page may
 *  send them, checked by its URL. */
export function registerLauncherSettingsIpc(deps: LauncherSettingsDeps): void {
  const { handle } = fromOrigin(deps.appOrigin);
  handle(LAUNCHER_SETTINGS_IPC.get, () => deps.get());
  handle(LAUNCHER_SETTINGS_IPC.set, (patch: unknown) => deps.set(patch));
  handle(LAUNCHER_SETTINGS_IPC.startRecording, () => deps.startRecording());
  handle(LAUNCHER_SETTINGS_IPC.stopRecording, () => deps.stopRecording());
  handle(LAUNCHER_SETTINGS_IPC.resetLearning, () => deps.resetLearning());
  handle(LAUNCHER_SETTINGS_IPC.removeBinding, (itemId: unknown) =>
    deps.removeBinding(itemId),
  );
  handle(LAUNCHER_SETTINGS_IPC.removePin, (id: unknown) => deps.removePin(id));
  handle(LAUNCHER_SETTINGS_IPC.openLoginItems, () => deps.openLoginItems());
  handle(LAUNCHER_SETTINGS_IPC.resetDatabase, () => deps.resetDatabase());
  handle(LAUNCHER_SETTINGS_IPC.addExcludedApp, () => deps.addExcludedApp());
  handle(LAUNCHER_SETTINGS_IPC.removeExcludedApp, (bundleId: unknown) =>
    deps.removeExcludedApp(bundleId),
  );
  handle(LAUNCHER_SETTINGS_IPC.requestPermission, (name: unknown) =>
    deps.requestPermission(name),
  );
  handle(LAUNCHER_SETTINGS_IPC.openScriptsFolder, () =>
    deps.openScriptsFolder(),
  );
  handle(LAUNCHER_SETTINGS_IPC.chooseScriptsFolder, () =>
    deps.chooseScriptsFolder(),
  );
  handle(LAUNCHER_SETTINGS_IPC.turnOffScripts, () => deps.turnOffScripts());
}
