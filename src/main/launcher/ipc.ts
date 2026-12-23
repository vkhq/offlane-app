import type {
  IpcMain,
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents,
} from 'electron';

import type { LauncherMethodName } from 'offlane-core/shared/core/launcherApi';
import type { IpcResult } from 'offlane-core/shared/ipc';
import type { Acted, Effect } from 'offlane-core/shared/launcher/effects';
import {
  type ActionDescriptor,
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
  type LauncherSettingsState,
  type RunResult,
} from 'offlane-core/shared/launcher/types';
import type { KeysChanged } from 'offlane-core/shared/launcher/keysPage';
import type { FileAccessAnswer } from 'offlane-core/shared/launcher/fileAccess';
import {
  FILE_ACCESS_IPC,
  fileAccessRequest,
} from '../../shared/launcher/filesView';
import {
  FILE_SEARCH_IPC,
  folderToRemove,
} from '../../shared/launcher/fileSearch';
import { GRID_IPC } from '../../shared/launcher/gridView';
import { KEYS_IPC, keysRequest } from '../../shared/launcher/keysPage';
import { LAST_WINDOW_IPC } from '../../shared/launcher/macSwitches';
import {
  deleteListRequest,
  historyRequest,
  WORK_SESSIONS_IPC,
} from '../../shared/launcher/workSessions';
import { EDGE_TRAY_IPC } from '../../shared/launcher/edgeTray';
import {
  historyRequest as speakHistoryRequest,
  removeRequest as speakRemoveRequest,
  SPEAK_HISTORY_IPC,
} from '../../shared/launcher/speakHistory';
import { SPEAK_TO_TYPE_IPC } from '../../shared/launcher/speakSettings';
import { OVERLAY_IPC } from '../../shared/launcher/overlay';
import { PANEL_IPC } from '../../shared/launcher/size';
import { heldSavesParams } from '../../shared/launcher/heldSavesTo';
import { SAVES_TO_IPC } from '../../shared/savesTo';
import { savesToAnswerHere } from '../savesToPlace';
import { type MainTrace, TRACE_IPC } from '../../shared/launcher/trace';
import type { ShowTrace } from './showTrace';
import {
  hotkeyAnswer,
  hotkeyPatch,
  WALKTHROUGH_IPC,
} from '../../shared/launcher/walkthrough';
import { callForPage, ipcAdapter, type MethodTable } from '../ipc/adapter';
import type { PanelHandle } from './screen/window';

/** What registers a page's messages: Electron's `ipcMain`, or a fake. */
export type ChannelIpc = Pick<IpcMain, 'handle' | 'on'>;

/** The page a message came from, by its window's number. */
type Page = Pick<WebContents, 'id'>;

/**
 * Handlers that take messages only from pages whose URL starts with
 * `origin`. As in ../ipc.ts, every request is answered with an IpcResult
 * and never throws across IPC; arguments are checked by each handler.
 * `ipc` is the app's guarded ipcMain (see pageGuard in ../ipc/adapter.ts),
 * never Electron's own, so the table of channels is always in the way.
 */
export function fromOrigin(origin: string, ipc: ChannelIpc) {
  const allowed = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    (event.senderFrame?.url ?? '').startsWith(origin);

  /** As `handle`, given first the page that asked, for answers that
   *  belong to one window. */
  function handleFrom<A extends unknown[], R>(
    channel: string,
    fn: (sender: WebContents, ...args: A) => R | Promise<R>,
  ) {
    ipc.handle(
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

  /** A one-way message, given first the page that sent it: no answer, and
   *  anything not from the page ignored. What `fn` gives back, if it is a
   *  promise, is waited on only to log its failure. */
  function onFrom(
    channel: string,
    fn: (sender: WebContents, ...args: unknown[]) => unknown,
  ) {
    ipc.on(channel, (event: IpcMainEvent, ...args: unknown[]) => {
      if (!allowed(event)) return;
      const failed = (error: unknown) =>
        console.error(`[launcher] ${channel} failed:`, error);
      try {
        const done = fn(event.sender, ...args);
        if (done instanceof Promise) done.catch(failed);
      } catch (error) {
        failed(error);
      }
    });
  }

  /** A one-way message: no answer, and anything not from the page ignored. */
  function on(channel: string, fn: (...args: unknown[]) => void) {
    onFrom(channel, (_sender, ...args) => fn(...args));
  }

  return { handle, handleFrom, on, onFrom };
}

/** Carries out what a call of the service decided, then answers it. */
export function acting(carryOut: (effects: Effect[]) => Promise<boolean>) {
  return async <T>(call: Acted<T> | Promise<Acted<T>>): Promise<T> => {
    const { value, effects } = await call;
    await carryOut(effects);
    return value;
  };
}

type LauncherChannel = (typeof LAUNCHER_IPC)[keyof typeof LAUNCHER_IPC];
type SettingsChannel =
  (typeof LAUNCHER_SETTINGS_IPC)[keyof typeof LAUNCHER_SETTINGS_IPC];

/** The launcher page's messages that the service answers, each by the one
 *  method it calls. */
export const LAUNCHER_PAGE_METHODS = {
  [LAUNCHER_IPC.state]: 'launcher.state',
  [LAUNCHER_IPC.search]: 'launcher.search',
  [LAUNCHER_IPC.cancel]: 'launcher.cancel',
  [LAUNCHER_IPC.searched]: 'launcher.searched',
  [LAUNCHER_IPC.actions]: 'launcher.actions',
  [LAUNCHER_IPC.run]: 'launcher.run',
  [LAUNCHER_IPC.undo]: 'launcher.undo',
  [LAUNCHER_IPC.icons]: 'launcher.icons',
  [LAUNCHER_IPC.viewSearch]: 'launcher.viewSearch',
  [LAUNCHER_IPC.formResolve]: 'launcher.resolveForm',
  [LAUNCHER_IPC.formSubmit]: 'launcher.submitForm',
  [LAUNCHER_IPC.formTool]: 'launcher.formTool',
  [LAUNCHER_IPC.holdItems]: 'launcher.hold',
  [LAUNCHER_IPC.holdFiles]: 'launcher.holdFiles',
  [LAUNCHER_IPC.holdLink]: 'launcher.holdLink',
  [LAUNCHER_IPC.paste]: 'launcher.paste',
  [LAUNCHER_IPC.choose]: 'launcher.choose',
  [LAUNCHER_IPC.release]: 'launcher.release',
  [LAUNCHER_IPC.dragOut]: 'launcher.dragOut',
  [LAUNCHER_IPC.typed]: 'launcher.typed',
  [LAUNCHER_IPC.jobAction]: 'launcher.jobAction',
} as const satisfies Partial<Record<LauncherChannel, LauncherMethodName>>;

/** The launcher page's messages for a grid view, each by the one method it
 *  calls. */
export const LAUNCHER_GRID_METHODS = {
  [GRID_IPC.search]: 'launcher.gridSearch',
} as const satisfies Record<
  (typeof GRID_IPC)[keyof typeof GRID_IPC],
  LauncherMethodName
>;

/** The launcher page's message for the view that asks for access to
 *  files, by the one method it calls. */
export const LAUNCHER_FILE_ACCESS_METHODS = {
  [FILE_ACCESS_IPC.choose]: 'launcher.fileAccess',
} as const satisfies Record<
  (typeof FILE_ACCESS_IPC)['choose'],
  LauncherMethodName
>;

/** The launcher page's message for where a held row's run would save its
 *  results, by the one method it calls. */
export const LAUNCHER_SAVES_TO_METHODS = {
  [SAVES_TO_IPC.launcher]: 'launcher.saveTargets',
} as const satisfies Record<
  (typeof SAVES_TO_IPC)['launcher'],
  LauncherMethodName
>;

/** The launcher page's messages only its screen answers: the panel's own
 *  work, which no other face would ask for. */
export const LAUNCHER_PAGE_SCREEN: readonly LauncherChannel[] = [
  LAUNCHER_IPC.hide,
  LAUNCHER_IPC.keepOpen,
  LAUNCHER_IPC.recordHotkey,
  LAUNCHER_IPC.menuHeight,
  LAUNCHER_IPC.menuReady,
  LAUNCHER_IPC.ready,
  LAUNCHER_IPC.painted,
];

/** The launcher page's messages for its first-run walkthrough, each by the
 *  one method it calls. The hotkey's reaches the settings, but only with
 *  a hotkey; Accessibility's asks for that permission and no other. */
export const LAUNCHER_WALKTHROUGH_METHODS = {
  [WALKTHROUGH_IPC.next]: 'launcher.walkthrough.next',
  [WALKTHROUGH_IPC.skip]: 'launcher.walkthrough.skip',
  [WALKTHROUGH_IPC.hotkey]: 'launcher.settings.set',
  [WALKTHROUGH_IPC.allow]: 'launcher.permissions.request',
} as const satisfies Record<
  (typeof WALKTHROUGH_IPC)[keyof typeof WALKTHROUGH_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's messages that the service answers. */
export const LAUNCHER_SETTINGS_METHODS = {
  [LAUNCHER_SETTINGS_IPC.get]: 'launcher.settings.get',
  [LAUNCHER_SETTINGS_IPC.set]: 'launcher.settings.set',
  [LAUNCHER_SETTINGS_IPC.resetLearning]: 'launcher.settings.resetLearning',
  [LAUNCHER_SETTINGS_IPC.resetDatabase]: 'launcher.settings.resetDatabase',
  [LAUNCHER_SETTINGS_IPC.removeBinding]: 'launcher.bindings.remove',
  [LAUNCHER_SETTINGS_IPC.removePin]: 'launcher.pins.remove',
  [LAUNCHER_SETTINGS_IPC.addExcludedApp]: 'launcher.excludedApps.add',
  [LAUNCHER_SETTINGS_IPC.removeExcludedApp]: 'launcher.excludedApps.remove',
  [LAUNCHER_SETTINGS_IPC.requestPermission]: 'launcher.permissions.request',
  [LAUNCHER_SETTINGS_IPC.openScriptsFolder]: 'launcher.scripts.openFolder',
  [LAUNCHER_SETTINGS_IPC.chooseScriptsFolder]: 'launcher.scripts.chooseFolder',
  [LAUNCHER_SETTINGS_IPC.turnOffScripts]: 'launcher.scripts.turnOff',
} as const satisfies Partial<Record<SettingsChannel, LauncherMethodName>>;

/** Settings › Launcher › File Search's messages that the service answers,
 *  each by the one method it calls. Opening System Settings is main's. */
export const LAUNCHER_FILE_SEARCH_METHODS = {
  [FILE_SEARCH_IPC.addFolder]: 'launcher.fileIndex.addFolder',
  [FILE_SEARCH_IPC.removeFolder]: 'launcher.fileIndex.removeFolder',
  [FILE_SEARCH_IPC.lookAgain]: 'launcher.fileIndex.lookAgain',
  [FILE_SEARCH_IPC.deleteIndex]: 'launcher.fileIndex.delete',
} as const satisfies Record<
  Exclude<
    (typeof FILE_SEARCH_IPC)[keyof typeof FILE_SEARCH_IPC],
    (typeof FILE_SEARCH_IPC)['openFullDisk' | 'changed']
  >,
  LauncherMethodName
>;

/** Settings › Keys and Names' messages, each by the one method it calls. */
export const LAUNCHER_KEYS_METHODS = {
  [KEYS_IPC.get]: 'launcher.keys.get',
  [KEYS_IPC.set]: 'launcher.keys.set',
} as const satisfies Record<
  (typeof KEYS_IPC)[keyof typeof KEYS_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's messages for the apps that stay open as their last
 *  window closes, each by the one method it calls. */
export const LAUNCHER_LAST_WINDOW_METHODS = {
  [LAST_WINDOW_IPC.add]: 'launcher.lastWindowApps.add',
  [LAST_WINDOW_IPC.remove]: 'launcher.lastWindowApps.remove',
} as const satisfies Record<
  (typeof LAST_WINDOW_IPC)[keyof typeof LAST_WINDOW_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's messages for Work Sessions, each by the one
 *  method it calls. */
export const LAUNCHER_WORK_SESSIONS_METHODS = {
  [WORK_SESSIONS_IPC.state]: 'launcher.workSessions.state',
  [WORK_SESSIONS_IPC.history]: 'launcher.workSessions.history',
  [WORK_SESSIONS_IPC.deleteList]: 'launcher.workSessions.deleteList',
  [WORK_SESSIONS_IPC.clearHistory]: 'launcher.workSessions.clearHistory',
} as const satisfies Record<
  (typeof WORK_SESSIONS_IPC)[keyof typeof WORK_SESSIONS_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's messages for Speak to Type's history and
 *  statistics, each by the one method it calls. */
export const LAUNCHER_SPEAK_HISTORY_METHODS = {
  [SPEAK_HISTORY_IPC.history]: 'launcher.speakToType.history',
  [SPEAK_HISTORY_IPC.remove]: 'launcher.speakToType.remove',
  [SPEAK_HISTORY_IPC.clearHistory]: 'launcher.speakToType.clearHistory',
  [SPEAK_HISTORY_IPC.stats]: 'launcher.speakToType.stats',
  [SPEAK_HISTORY_IPC.clearStats]: 'launcher.speakToType.clearStats',
} as const satisfies Record<
  (typeof SPEAK_HISTORY_IPC)[keyof typeof SPEAK_HISTORY_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's message for the microphones Speak to Type can
 *  hear, which its Microphone menu lists. */
export const LAUNCHER_SPEAK_TO_TYPE_METHODS = {
  [SPEAK_TO_TYPE_IPC.microphones]: 'launcher.microphones',
} as const satisfies Record<
  (typeof SPEAK_TO_TYPE_IPC)[keyof typeof SPEAK_TO_TYPE_IPC],
  LauncherMethodName
>;

/** Settings › Launcher's messages only the app answers: hotkeys held off
 *  while one is pressed, and System Settings. */
export const LAUNCHER_SETTINGS_SCREEN: readonly SettingsChannel[] = [
  LAUNCHER_SETTINGS_IPC.startRecording,
  LAUNCHER_SETTINGS_IPC.stopRecording,
  LAUNCHER_SETTINGS_IPC.openLoginItems,
];

/** Items main answers itself rather than the core: the launcher's list of
 *  captures, whose command and rows are the app's own. What the page sends
 *  about them is untrusted, and checked there. */
export interface OwnItems {
  /** Whether an item, by its id, is main's own. */
  owns: (itemId: unknown) => boolean;
  run: (request: unknown) => Promise<Acted<RunResult>>;
  actions: (request: unknown) => Promise<ActionDescriptor[]>;
  /** Whether a picture's key is for one of main's own rows. */
  ownsPicture: (key: unknown) => boolean;
  pictures: (keys: readonly string[]) => Promise<Record<string, string>>;
}

/** The item a request names, if it names one. */
const itemIdOf = (request: unknown): unknown =>
  typeof request === 'object' && request !== null
    ? (request as { itemId?: unknown }).itemId
    : undefined;

export interface LauncherIpcDeps {
  ipcMain: ChannelIpc;
  /** The methods, the launcher's among them, which every request calls. */
  registry: MethodTable;
  /** The panel, for what only it does (hiding, its menu, dragging). */
  panel: PanelHandle;
  /** Carries out what the service decided, in order. */
  carryOut: (effects: Effect[]) => Promise<boolean>;
  /** What every URL of the launcher page starts with. */
  launcherOrigin: string;
  /** Stops every hotkey while a new one is pressed, or starts them again. */
  recordHotkey: (recording: boolean) => void;
  /** An overlay's page says it was pressed, on a row (by its id) or not:
   *  untrusted, and checked by the overlays themselves. */
  overlayPressed: (page: Page, itemId: unknown) => void;
  /** A grid overlay's page says a key or a drag was done on it: untrusted,
   *  and checked by the overlays themselves. */
  overlayInput: (page: Page, input: unknown) => void;
  /** The tray's page says files were let go of on it, by the paths its
   *  preload found: untrusted, and checked by the tray itself. */
  edgeTrayDropped: (page: Page, paths: unknown) => void;
  /** The tray's page asks something of its rows: untrusted, and checked
   *  by the tray itself. */
  edgeTrayAct: (page: Page, act: unknown) => void;
  /** Main's half of each query's timing trace; does nothing when off. */
  trace: MainTrace;
  /** Main's half of each show's timing trace; does nothing when off. */
  showTrace: Pick<ShowTrace, 'asked' | 'report'>;
  /** Main's half of the frame trace: the page's report of a view's first
   *  frame or a scroll's, untrusted; does nothing when off. */
  frameTrace: (report: unknown) => void;
  /** The items main answers itself. */
  own: OwnItems;
  /** Told of each press of a form's button before the core is asked, as
   *  the page names it (untrusted), and once the core has answered. */
  formTool?: {
    pressed: (viewId: unknown, tool: unknown) => void;
    answered: () => void;
  };
}

/** The launcher page's messages to main; only the launcher page may send
 *  them, checked by its URL. Each names one method of the service, called
 *  as the app for that page; what the service decided the screen must do
 *  is carried out here before the page is answered. */
export function registerLauncherIpc({
  ipcMain,
  registry,
  panel,
  carryOut,
  launcherOrigin,
  recordHotkey,
  overlayPressed,
  overlayInput,
  edgeTrayDropped,
  edgeTrayAct,
  trace,
  showTrace,
  frameTrace,
  own,
  formTool,
}: LauncherIpcDeps): void {
  const ipcHandle = ipcAdapter({
    ipcMain,
    registry,
    appOrigin: launcherOrigin,
  });
  const { handle, handleFrom, on, onFrom } = fromOrigin(
    launcherOrigin,
    ipcMain,
  );
  const act = acting(carryOut);
  const methods = LAUNCHER_PAGE_METHODS;
  const call = <T>(page: Page, method: LauncherMethodName, params?: unknown) =>
    callForPage<T>(registry, page, method, params);
  const given = (request: unknown) => request;

  handle(LAUNCHER_IPC.hide, () => panel.hide());
  // Runs what the page picked, named only by item id and action; checked
  // before anything is done (see the core's launcher/actions.ts, or main's
  // own items).
  handleFrom(LAUNCHER_IPC.run, (page, request: unknown) =>
    act(
      own.owns(itemIdOf(request))
        ? own.run(request)
        : call<Acted<RunResult>>(page, methods[LAUNCHER_IPC.run], request),
    ),
  );
  // Every action for the selected item, for the ⌘K panel; checked the same.
  handleFrom(LAUNCHER_IPC.actions, (page, request: unknown) =>
    own.owns(itemIdOf(request))
      ? own.actions(request)
      : call<ActionDescriptor[]>(page, methods[LAUNCHER_IPC.actions], request),
  );
  // A search, timed on its way to the core and back when the trace is on.
  // The page's trace id goes to the core with the request, which repeats
  // it in its own line.
  ipcHandle(
    LAUNCHER_IPC.search,
    methods[LAUNCHER_IPC.search],
    (request) => {
      trace.toCore(request);
      showTrace.asked();
      return request;
    },
    (answer) => {
      trace.fromCore(answer);
      return answer;
    },
  );
  onFrom(TRACE_IPC.report, (_page, report) => trace.report(report));
  onFrom(TRACE_IPC.show, (_page, report) => showTrace.report(report));
  onFrom(TRACE_IPC.frames, (_page, report) => frameTrace(report));
  onFrom(LAUNCHER_IPC.cancel, (page) =>
    call(page, methods[LAUNCHER_IPC.cancel]),
  );
  // Holds the files behind rows listed this show (⇥), by their ids.
  ipcHandle(LAUNCHER_IPC.holdItems, methods[LAUNCHER_IPC.holdItems], given);
  // Lets go of what is held: all of it, or the file added last.
  ipcHandle(LAUNCHER_IPC.release, methods[LAUNCHER_IPC.release], given);
  // What is dropped: files by the paths the preload found for them, or a
  // link; and what is pasted or chosen, which main finds itself.
  handleFrom(LAUNCHER_IPC.holdFiles, (page, paths: unknown, add: unknown) => {
    panel.droppedOn();
    return call(page, methods[LAUNCHER_IPC.holdFiles], {
      paths,
      add: add === true,
    });
  });
  handleFrom(LAUNCHER_IPC.holdLink, async (page, url: unknown) => {
    panel.droppedOn();
    await call(page, methods[LAUNCHER_IPC.holdLink], { url });
  });
  ipcHandle(LAUNCHER_IPC.paste, methods[LAUNCHER_IPC.paste]);
  ipcHandle(LAUNCHER_IPC.choose, methods[LAUNCHER_IPC.choose]);
  onFrom(LAUNCHER_IPC.dragOut, (page, id) =>
    act(call<Acted<void>>(page, methods[LAUNCHER_IPC.dragOut], { id })),
  );
  on(LAUNCHER_IPC.keepOpen, (keep) => panel.keepOpen(keep === true));
  // Rows for a view the service searches; only one opened this show.
  ipcHandle(
    LAUNCHER_IPC.viewSearch,
    methods[LAUNCHER_IPC.viewSearch],
    (viewId, query, filter) => ({ viewId, query, filter }),
  );
  // Cells for a grid the service searches; only one opened this show.
  ipcHandle(
    GRID_IPC.search,
    LAUNCHER_GRID_METHODS[GRID_IPC.search],
    (viewId, query, filter) => ({ viewId, query, filter }),
  );
  // A form filled in; only one opened this show.
  ipcHandle(
    LAUNCHER_IPC.formSubmit,
    methods[LAUNCHER_IPC.formSubmit],
    (viewId, values) => ({ viewId, values }),
  );
  ipcHandle(
    LAUNCHER_IPC.formResolve,
    methods[LAUNCHER_IPC.formResolve],
    (viewId, text) => ({ viewId, text }),
  );
  // A form's button; main is told of the press first, as a panel the
  // core opens for it is asked for before the core answers, and of the
  // answer, which ends what the press opened.
  handleFrom(LAUNCHER_IPC.formTool, async (page, viewId, tool) => {
    formTool?.pressed(viewId, tool);
    try {
      return await call(page, methods[LAUNCHER_IPC.formTool], {
        viewId,
        tool,
      });
    } finally {
      formTool?.answered();
    }
  });
  // What is typed while files are held, read as settings.
  ipcHandle(LAUNCHER_IPC.typed, methods[LAUNCHER_IPC.typed], given);
  // ⌘Z with nothing typed: the newest run, if it has just ended.
  ipcHandle(LAUNCHER_IPC.undo, methods[LAUNCHER_IPC.undo]);
  // A button of a quick conversion's card.
  handleFrom(LAUNCHER_IPC.jobAction, (page, id: unknown, action: unknown) =>
    act(
      call<Acted<{ ask?: string; job?: string }>>(
        page,
        methods[LAUNCHER_IPC.jobAction],
        { id, action },
      ),
    ),
  );
  // Icons for the rows on screen, at most 30 a call, each an app in the
  // index (see the core's launcher/providers/icons.ts), or a picture of one
  // of main's own rows, which main makes.
  handleFrom(LAUNCHER_IPC.icons, async (page, keys: unknown) => {
    const icons = methods[LAUNCHER_IPC.icons];
    if (!Array.isArray(keys) || !keys.some(own.ownsPicture)) {
      return call<Record<string, string>>(page, icons, { keys });
    }
    const mine = keys.filter(own.ownsPicture) as string[];
    const rest = keys.filter((key) => !own.ownsPicture(key));
    const [theirs, ours] = await Promise.all([
      rest.length > 0
        ? call<Record<string, string>>(page, icons, { keys: rest })
        : {},
      own.pictures(mine),
    ]);
    return { ...theirs, ...ours };
  });
  // A button of the view that asks for access to files, named only by which
  // of the three it is: what it needs done (System Settings opened, the
  // panel kept) is carried out before the page is told what to show.
  handleFrom(FILE_ACCESS_IPC.choose, (page, choice: unknown) => {
    const request = fileAccessRequest(choice);
    if (!request) throw new Error('Not one of its buttons');
    return act(
      call<Acted<FileAccessAnswer>>(
        page,
        LAUNCHER_FILE_ACCESS_METHODS[FILE_ACCESS_IPC.choose],
        request,
      ),
    );
  });
  // Where ↵ on a held row, or ⌘K's Run and Save Elsewhere, would save its
  // results, said before it runs: the core decides, by the rules the run
  // follows. The page names only the row, or, for a file listed under a
  // tool picked first, the tool and the file's row. The core's answer
  // names each file again, which the page is not given: only where each
  // goes and why.
  ipcHandle(
    SAVES_TO_IPC.launcher,
    LAUNCHER_SAVES_TO_METHODS[SAVES_TO_IPC.launcher],
    heldSavesParams,
    savesToAnswerHere,
  );
  // Asked on every show.
  ipcHandle(LAUNCHER_IPC.state, methods[LAUNCHER_IPC.state]);
  on(LAUNCHER_IPC.recordHotkey, (recording) =>
    recordHotkey(recording === true),
  );
  on(LAUNCHER_IPC.menuHeight, (height) => panel.sizeMenu(height));
  on(LAUNCHER_IPC.menuReady, () => panel.showMenu());
  on(LAUNCHER_IPC.ready, () => panel.ready());
  onFrom(LAUNCHER_IPC.searched, (page, text) =>
    call(page, methods[LAUNCHER_IPC.searched], { text }),
  );
  on(LAUNCHER_IPC.painted, (seq) => panel.painted(seq));
  // Only the search field shows, or no longer: the panel checks what it is
  // told, and whether Slim Start is on.
  on(PANEL_IPC.slim, (slim) => panel.slim(slim));
  onFrom(OVERLAY_IPC.press, (page, itemId) => overlayPressed(page, itemId));
  onFrom(OVERLAY_IPC.input, (page, input) => overlayInput(page, input));
  onFrom(EDGE_TRAY_IPC.drop, (page, paths) => edgeTrayDropped(page, paths));
  onFrom(EDGE_TRAY_IPC.act, (page, act) => edgeTrayAct(page, act));

  // The first-run walkthrough: its buttons, which the service keeps count
  // of, and the two things its steps change.
  const walk = LAUNCHER_WALKTHROUGH_METHODS;
  ipcHandle(WALKTHROUGH_IPC.next, walk[WALKTHROUGH_IPC.next], (from) => ({
    from,
  }));
  ipcHandle(WALKTHROUGH_IPC.skip, walk[WALKTHROUGH_IPC.skip]);
  // A new hotkey, tried at once. The page is told only whether it was set:
  // the settings themselves are the main window's to see.
  handleFrom(WALKTHROUGH_IPC.hotkey, async (page, accelerator: unknown) =>
    hotkeyAnswer(
      await call<LauncherSettingsState>(
        page,
        walk[WALKTHROUGH_IPC.hotkey],
        hotkeyPatch(accelerator),
      ),
    ),
  );
  // Accessibility, asked for as Settings › Launcher asks: the page names
  // no permission, so it can ask for no other.
  handleFrom(WALKTHROUGH_IPC.allow, (page) =>
    act(
      call<Acted<void>>(page, walk[WALKTHROUGH_IPC.allow], {
        name: 'accessibility',
      }),
    ),
  );
}

/** What Settings › Launcher can do that only the screen does. */
export interface LauncherSettingsDeps {
  ipcMain: ChannelIpc;
  /** The methods, the launcher's among them, which every request calls. */
  registry: MethodTable;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  carryOut: (effects: Effect[]) => Promise<boolean>;
  startRecording: () => void;
  stopRecording: () => void;
  openLoginItems: () => Promise<void>;
  /** Shows System Settings › Privacy & Security › Full Disk Access. */
  openFullDisk: () => Promise<void>;
}

/** Settings › Launcher's messages to main; only the main window's page may
 *  send them, checked by its URL. Each names one method of the service, as
 *  the launcher page's do. */
export function registerLauncherSettingsIpc({
  ipcMain,
  registry,
  appOrigin,
  carryOut,
  startRecording,
  stopRecording,
  openLoginItems,
  openFullDisk,
}: LauncherSettingsDeps): void {
  const ipcHandle = ipcAdapter({ ipcMain, registry, appOrigin });
  const { handle, handleFrom } = fromOrigin(appOrigin, ipcMain);
  const act = acting(carryOut);
  const methods = LAUNCHER_SETTINGS_METHODS;

  ipcHandle(LAUNCHER_SETTINGS_IPC.get, methods[LAUNCHER_SETTINGS_IPC.get]);
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.set,
    methods[LAUNCHER_SETTINGS_IPC.set],
    (patch) => patch,
  );
  handle(LAUNCHER_SETTINGS_IPC.startRecording, () => startRecording());
  handle(LAUNCHER_SETTINGS_IPC.stopRecording, () => stopRecording());
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.resetLearning,
    methods[LAUNCHER_SETTINGS_IPC.resetLearning],
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.removeBinding,
    methods[LAUNCHER_SETTINGS_IPC.removeBinding],
    (itemId) => ({ itemId }),
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.removePin,
    methods[LAUNCHER_SETTINGS_IPC.removePin],
    (id) => ({ id }),
  );
  handle(LAUNCHER_SETTINGS_IPC.openLoginItems, () => openLoginItems());
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.resetDatabase,
    methods[LAUNCHER_SETTINGS_IPC.resetDatabase],
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.addExcludedApp,
    methods[LAUNCHER_SETTINGS_IPC.addExcludedApp],
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.removeExcludedApp,
    methods[LAUNCHER_SETTINGS_IPC.removeExcludedApp],
    (bundleId) => ({ bundleId }),
  );
  handleFrom(LAUNCHER_SETTINGS_IPC.requestPermission, (page, name: unknown) =>
    act(
      callForPage<Acted<void>>(
        registry,
        page,
        methods[LAUNCHER_SETTINGS_IPC.requestPermission],
        { name },
      ),
    ),
  );
  handleFrom(LAUNCHER_SETTINGS_IPC.openScriptsFolder, (page) =>
    act(
      callForPage<Acted<LauncherSettingsState>>(
        registry,
        page,
        methods[LAUNCHER_SETTINGS_IPC.openScriptsFolder],
      ),
    ),
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.chooseScriptsFolder,
    methods[LAUNCHER_SETTINGS_IPC.chooseScriptsFolder],
  );
  ipcHandle(
    LAUNCHER_SETTINGS_IPC.turnOffScripts,
    methods[LAUNCHER_SETTINGS_IPC.turnOffScripts],
  );

  // The apps that stay open as their last window closes: one chosen in the
  // core's own app picker, or one taken off by its bundle id, which the
  // service checks.
  const lastWindow = LAUNCHER_LAST_WINDOW_METHODS;
  ipcHandle(LAST_WINDOW_IPC.add, lastWindow[LAST_WINDOW_IPC.add]);
  ipcHandle(
    LAST_WINDOW_IPC.remove,
    lastWindow[LAST_WINDOW_IPC.remove],
    (bundleId) => ({ bundleId }),
  );
  // File Search: a folder chosen in the core's own dialog, or one taken off
  // by the folder as the settings list it, which the service looks for in
  // its list; every folder looked through again; and the index deleted,
  // which the page asks the person about first. Full Disk Access is turned
  // on by the person in System Settings, which main only opens.
  const fileSearch = LAUNCHER_FILE_SEARCH_METHODS;
  ipcHandle(FILE_SEARCH_IPC.addFolder, fileSearch[FILE_SEARCH_IPC.addFolder]);
  ipcHandle(
    FILE_SEARCH_IPC.removeFolder,
    fileSearch[FILE_SEARCH_IPC.removeFolder],
    (folder) => {
      const checked = folderToRemove(folder);
      if (checked === null) throw new Error('Invalid request');
      return { folder: checked };
    },
  );
  ipcHandle(FILE_SEARCH_IPC.lookAgain, fileSearch[FILE_SEARCH_IPC.lookAgain]);
  ipcHandle(
    FILE_SEARCH_IPC.deleteIndex,
    fileSearch[FILE_SEARCH_IPC.deleteIndex],
  );
  handle(FILE_SEARCH_IPC.openFullDisk, () => openFullDisk());
  // Work Sessions: the one under way, the lists and the time kept; a page
  // of the history; a list deleted by its name; and the history forgotten,
  // which the page asks the person about first. What the page sends is
  // checked here and again by the service.
  const work = LAUNCHER_WORK_SESSIONS_METHODS;
  ipcHandle(WORK_SESSIONS_IPC.state, work[WORK_SESSIONS_IPC.state]);
  ipcHandle(
    WORK_SESSIONS_IPC.history,
    work[WORK_SESSIONS_IPC.history],
    historyRequest,
  );
  ipcHandle(
    WORK_SESSIONS_IPC.deleteList,
    work[WORK_SESSIONS_IPC.deleteList],
    deleteListRequest,
  );
  ipcHandle(
    WORK_SESSIONS_IPC.clearHistory,
    work[WORK_SESSIONS_IPC.clearHistory],
  );
  // Speak to Type: a page of what was said, searched; one thing said
  // deleted by its id; all of it deleted, and how much was spoken
  // forgotten, each of which the page asks the person about first. What
  // the page sends is checked here and again by the service.
  const speak = LAUNCHER_SPEAK_HISTORY_METHODS;
  ipcHandle(
    SPEAK_HISTORY_IPC.history,
    speak[SPEAK_HISTORY_IPC.history],
    speakHistoryRequest,
  );
  ipcHandle(
    SPEAK_HISTORY_IPC.remove,
    speak[SPEAK_HISTORY_IPC.remove],
    speakRemoveRequest,
  );
  ipcHandle(
    SPEAK_HISTORY_IPC.clearHistory,
    speak[SPEAK_HISTORY_IPC.clearHistory],
  );
  ipcHandle(SPEAK_HISTORY_IPC.stats, speak[SPEAK_HISTORY_IPC.stats]);
  ipcHandle(SPEAK_HISTORY_IPC.clearStats, speak[SPEAK_HISTORY_IPC.clearStats]);
  // Its microphones, for the menu one is chosen in. The page sends nothing;
  // the one chosen is a setting, which the service checks as it saves it.
  ipcHandle(
    SPEAK_TO_TYPE_IPC.microphones,
    LAUNCHER_SPEAK_TO_TYPE_METHODS[SPEAK_TO_TYPE_IPC.microphones],
  );
  // Settings › Keys and Names: every short name and hotkey, in parts, and
  // a change to one row. The page names a row by its item id and the parts
  // to change; the service checks each, and says what it couldn't do.
  const keys = LAUNCHER_KEYS_METHODS;
  ipcHandle(KEYS_IPC.get, keys[KEYS_IPC.get], (from) => ({ from }));
  handleFrom(KEYS_IPC.set, (page, itemId: unknown, change: unknown) =>
    callForPage<KeysChanged>(
      registry,
      page,
      keys[KEYS_IPC.set],
      keysRequest(itemId, change),
    ),
  );
}
