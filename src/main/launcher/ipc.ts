import {
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';

import type { IpcResult } from '../../shared/ipc';
import type { Acted, Effect } from '../../shared/launcher/effects';
import {
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
} from '../../shared/launcher/types';
import type { LauncherService } from './service';
import type { PanelHandle } from './screen/window';

export interface LauncherIpcDeps {
  /** What decides: every request is passed to it as it came. */
  service: LauncherService;
  /** The panel, for what only it does (hiding, its menu, dragging). */
  panel: PanelHandle;
  /** Carries out what the service decided, in order. */
  carryOut: (effects: Effect[]) => Promise<boolean>;
  /** What every URL of the launcher page starts with. */
  launcherOrigin: string;
  /** Stops every hotkey while a new one is pressed, or starts them again. */
  recordHotkey: (recording: boolean) => void;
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

/** Carries out what a call of the service decided, then answers it. */
export function acting(carryOut: (effects: Effect[]) => Promise<boolean>) {
  return async <T>(call: Acted<T> | Promise<Acted<T>>): Promise<T> => {
    const { value, effects } = await call;
    await carryOut(effects);
    return value;
  };
}

/** The launcher page's messages to main; only the launcher page may send
 *  them, checked by its URL. Each is passed to the service, whose answer
 *  is carried out here. */
export function registerLauncherIpc({
  service,
  panel,
  carryOut,
  launcherOrigin,
  recordHotkey,
}: LauncherIpcDeps): void {
  const { handle, on } = fromOrigin(launcherOrigin);
  const act = acting(carryOut);

  handle(LAUNCHER_IPC.hide, () => panel.hide());
  // Runs what the page picked, named only by item id and action; checked
  // before anything is done (see service/actions.ts).
  handle(LAUNCHER_IPC.run, (request: unknown) => act(service.run(request)));
  // Every action for the selected item, for the ⌘K panel; checked the same.
  handle(LAUNCHER_IPC.actions, (request: unknown) => service.actions(request));
  handle(LAUNCHER_IPC.search, (request: unknown) => service.search(request));
  on(LAUNCHER_IPC.cancel, () => service.cancelSearch());
  // Holds the files behind rows listed this show (⇥), by their ids.
  handle(LAUNCHER_IPC.holdItems, (request: unknown) =>
    service.holdItems(request),
  );
  // Lets go of what is held: all of it, or the file added last.
  handle(LAUNCHER_IPC.release, (request: unknown) => service.release(request));
  // What is dropped: files by the paths the preload found for them, or a
  // link; and what is pasted or chosen, which main finds itself.
  handle(LAUNCHER_IPC.holdFiles, (paths: unknown, add: unknown) => {
    panel.droppedOn();
    return service.holdFiles(paths, add === true, 'drop');
  });
  handle(LAUNCHER_IPC.holdLink, (url: unknown) => {
    panel.droppedOn();
    service.holdLink(url);
  });
  handle(LAUNCHER_IPC.paste, () => service.paste());
  handle(LAUNCHER_IPC.choose, () => service.chooseFiles());
  on(LAUNCHER_IPC.dragOut, (id) => {
    act(service.dragOut(id)).catch((error) =>
      console.error('[launcher] drag failed:', error),
    );
  });
  on(LAUNCHER_IPC.keepOpen, (keep) => panel.keepOpen(keep === true));
  // Rows for a view the service searches; only one opened this show.
  handle(
    LAUNCHER_IPC.viewSearch,
    (viewId: unknown, query: unknown, filter: unknown) =>
      service.viewSearch(viewId, query, filter),
  );
  // A form filled in; only one opened this show.
  handle(LAUNCHER_IPC.formSubmit, (viewId: unknown, values: unknown) =>
    service.formSubmit(viewId, values),
  );
  handle(LAUNCHER_IPC.formResolve, (viewId: unknown, text: unknown) =>
    service.formResolve(viewId, text),
  );
  handle(LAUNCHER_IPC.formTool, (viewId: unknown, tool: unknown) =>
    service.formTool(viewId, tool),
  );
  // What is typed while files are held, read as settings.
  handle(LAUNCHER_IPC.typed, (request: unknown) => service.typed(request));
  // ⌘Z with nothing typed: the newest run, if it has just ended.
  handle(LAUNCHER_IPC.undo, () => service.undo());
  // A button of a quick conversion's card.
  handle(LAUNCHER_IPC.jobAction, (id: unknown, action: unknown) =>
    act(service.jobAction(id, action)),
  );
  // Icons for the rows on screen, at most 30 a call, each an app in the
  // index (see service/providers/icons.ts).
  handle(LAUNCHER_IPC.icons, (keys: unknown) => service.icons(keys));
  // Asked on every show.
  handle(LAUNCHER_IPC.state, () => service.state());
  on(LAUNCHER_IPC.recordHotkey, (recording) =>
    recordHotkey(recording === true),
  );
  on(LAUNCHER_IPC.menuHeight, (height) => panel.sizeMenu(height));
  on(LAUNCHER_IPC.menuReady, () => panel.showMenu());
  on(LAUNCHER_IPC.ready, () => panel.ready());
  on(LAUNCHER_IPC.searched, (text) => service.searched(text));
  on(LAUNCHER_IPC.painted, () => panel.painted());
}

/** What Settings › Launcher can do that only the screen does. */
export interface LauncherSettingsDeps {
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  service: LauncherService;
  carryOut: (effects: Effect[]) => Promise<boolean>;
  startRecording: () => void;
  stopRecording: () => void;
  openLoginItems: () => Promise<void>;
}

/** Settings › Launcher's messages to main; only the main window's page may
 *  send them, checked by its URL. */
export function registerLauncherSettingsIpc({
  appOrigin,
  service,
  carryOut,
  startRecording,
  stopRecording,
  openLoginItems,
}: LauncherSettingsDeps): void {
  const { handle } = fromOrigin(appOrigin);
  const act = acting(carryOut);
  const { settings } = service;
  handle(LAUNCHER_SETTINGS_IPC.get, () => settings.state());
  handle(LAUNCHER_SETTINGS_IPC.set, (patch: unknown) => settings.set(patch));
  handle(LAUNCHER_SETTINGS_IPC.startRecording, () => startRecording());
  handle(LAUNCHER_SETTINGS_IPC.stopRecording, () => stopRecording());
  handle(LAUNCHER_SETTINGS_IPC.resetLearning, () => settings.resetLearning());
  handle(LAUNCHER_SETTINGS_IPC.removeBinding, (itemId: unknown) =>
    settings.removeBinding(itemId),
  );
  handle(LAUNCHER_SETTINGS_IPC.removePin, (id: unknown) =>
    settings.removePin(id),
  );
  handle(LAUNCHER_SETTINGS_IPC.openLoginItems, () => openLoginItems());
  handle(LAUNCHER_SETTINGS_IPC.resetDatabase, () => settings.resetDatabase());
  handle(LAUNCHER_SETTINGS_IPC.addExcludedApp, () => settings.addExcludedApp());
  handle(LAUNCHER_SETTINGS_IPC.removeExcludedApp, (bundleId: unknown) =>
    settings.removeExcludedApp(bundleId),
  );
  handle(LAUNCHER_SETTINGS_IPC.requestPermission, (name: unknown) =>
    act(settings.requestPermission(name)),
  );
  handle(LAUNCHER_SETTINGS_IPC.openScriptsFolder, () =>
    act(settings.openScriptsFolder()),
  );
  handle(LAUNCHER_SETTINGS_IPC.chooseScriptsFolder, () =>
    settings.chooseScriptsFolder(),
  );
  handle(LAUNCHER_SETTINGS_IPC.turnOffScripts, () => settings.turnOffScripts());
}
