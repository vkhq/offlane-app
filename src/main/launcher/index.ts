// The launcher's screen (the panel, the menu bar icon, hotkeys, the pill),
// joined to its service, which the core makes and runs: the screen shows
// what the service finds and carries out what it decides. It reaches the
// service through a link (see screen/link.ts): the service's own object
// while the core runs in this process, or the core's methods over its
// socket. Main starts it here and knows it only by `Launcher`.
import { stat } from 'node:fs/promises';

import {
  app,
  type BrowserWindow,
  clipboard,
  dialog,
  type OpenDialogOptions,
  screen,
  shell,
  systemPreferences,
  type Tray,
} from 'electron';

import { copyFiles } from '../clipboardFiles';
import type { Choice, LauncherFace } from 'offlane-core/dist/core.js';
import { BACKUP_EXTENSION } from 'offlane-core/shared/launcher/backup';
import type { AppWindow, Effect } from 'offlane-core/shared/launcher/effects';
import { FULL_DISK_SETTINGS_URL } from 'offlane-core/shared/launcher/fileAccess';
import {
  LAUNCHER_IPC,
  type OpenRequest,
} from 'offlane-core/shared/launcher/types';
import type { WorkSessionLine } from 'offlane-core/shared/launcher/workSessions';
import { electronFiles } from '../electronClipboard';
import type { MethodTable } from '../ipc/adapter';
import { reveal } from '../finder';
import {
  LOGIN_ITEMS_SETTINGS,
  type LoginKind,
  openAtLogin,
  setOpenAtLogin,
} from '../loginItem';
import {
  type ChannelIpc,
  registerLauncherIpc,
  registerLauncherSettingsIpc,
} from './ipc';
import { launcherNative } from './native';
import {
  offerAirDrop,
  openInApp,
  openPage,
  playSound,
  writeClipboardImage,
} from './screen/electron';
import { padIdFromRoute } from '../../shared/pad/window';
import { isKeptItem, keptPictureOf } from '../../shared/capture/keptList';
import { KeptList } from '../capture/keptList';
import {
  asksGoToCards,
  goToCardsActions,
  isGoToCards,
  runGoToCards,
} from '../capture/goToCards';
import { CAPTURE_SCREEN_IPC } from '../../shared/capture/cardScreen';
import { squarePictureOf } from '../capture/windows';
import { mainTrace, traceOn } from '../../shared/launcher/trace';
import {
  type FolderAsked,
  panelOptions,
} from '../../shared/launcher/folderAsked';
import { mainFrameTrace } from '../../shared/launcher/frameTrace';
import { showTrace } from './showTrace';
import { createExecutor } from './screen/executor';
import { PendingShow } from './screen/pendingShow';
import { LoadedShow } from './screen/loadedShow';
import type { StartTrace } from './startTrace';
import { handBack } from './screen/handBack';
import type { LauncherLink } from './screen/link';
import {
  registerHotkey,
  setHotkeysSuspended,
  unregisterHotkey,
} from './screen/hotkey';
import { trayRecipesFor, trayRecipesOf } from '../../shared/launcher/edgeTray';
import type { RulesMenu } from '../../shared/rules/sentence';
import { EdgeTray } from './screen/edgeTray';
import { makeEdgeTrayWindow } from './screen/edgeTrayWindow';
import { type Dress, dressDark } from './screen/glass';
import { Overlays } from './screen/overlay';
import { makeOverlayWindow } from './screen/overlayWindow';
import { Pill } from './screen/pill';
import { Selection } from './screen/selection';
import { takeFiles } from './screen/takeFiles';
import { GaugeItems, gaugeMenuItems } from './screen/gauges';
import { createGaugeItem, createTray } from './screen/tray';
import { TrayClock } from './screen/trayClock';
import { AgendaLine } from './screen/agendaLine';
import { trayMenu } from './screen/trayMenu';
import {
  createPanel,
  launcherOrigin,
  type PanelControl,
} from './screen/window';
import { registerWindowIpc } from './screen/windowIpc';
import {
  endEarlyQuestion,
  type WorkSessionCommand,
} from '../../shared/launcher/workSessions';
import type { ReadingCommand } from '../../shared/launcher/reading';

export type { LauncherMac } from 'offlane-core/dist/types/src/launcher/index.js';

/** What the launcher's screen needs from the rest of main. */
export interface LauncherDeps {
  /** The screen's way to the launcher's service, in this process or in
   *  the core's own. */
  link: LauncherLink;
  /** Whether the app has begun quitting, so the panel may really close. */
  isQuitting: () => boolean;
  /** The main window, where a picked tool opens; null once it's closed. */
  getMainWindow: () => BrowserWindow | null;
  /** The same, to open something in it: one waiting to close stays. */
  wantedWindow: () => BrowserWindow | null;
  /** Opens the main window again after it was closed. */
  createMainWindow: () => void;
  /** The folder the scripts folder's dialog opens at (see
   *  scriptsChooserStart); none for macOS to choose. Never rejects. */
  scriptsFolderStart?: () => Promise<string | undefined>;
  /** What the panel for a file or folder says, where it opens for a
   *  quicklink whose folder the person was sent to find: taken once. */
  folderAsked?: () => Pick<
    OpenDialogOptions,
    'message' | 'buttonLabel' | 'defaultPath'
  > | null;
  /** Told of each press of a form's button, as the page names it, and of
   *  its answer, so the panels a quicklink's form opens are known as its;
   *  and told when the panel has hidden, which takes the forms with it. */
  formTool?: Pick<FolderAsked, 'pressed' | 'answered' | 'hidden'>;
  /** Told when the launcher opened the main window or brought it forward:
   *  from a row, or from the menu bar's menu. */
  windowShown?: (via: 'launcher' | 'menu_bar') => void;
  /** A tool run's outputs, for handing a hotkey's result back. */
  outputsOf: (jobId: string) => string[];
  /** Opens one of the app's own windows and brings Offlane forward: the
   *  Activity Board from a gauge's menu, or either from a row. */
  openWindow: (window: AppWindow) => void;
  /** What every URL of the main window's page starts with: only it may
   *  change the launcher's settings. */
  appOrigin: string;
  /** Registers the pages' messages, each only for the page the app's table
   *  of channels gives it. */
  ipcMain: ChannelIpc;
  /** The app's methods, which hold the launcher's: its pages reach the
   *  service only through them. */
  registry: MethodTable;
  /** What starts at login in this run: the core's agent, or the app. The
   *  launcher's Open at Login row shows and changes it, as Settings ›
   *  Background's Start at Login does. */
  loginKind: LoginKind;
  /** The native launcher is in use: the screen starts stood down, with no
   *  panel, menu bar icon or hotkey, and doesn't join the core until it
   *  steps in. */
  standingDown?: boolean;
  /** Gives each of the launcher's windows its glass as it is made: macOS's
   *  dark one, as its colours have always been drawn on, or the light one,
   *  for a light set of a colour scheme. Dark unless said. */
  dress?: Dress;
  /** Shows a Pad page in Pad's window, rather than the main window: a
   *  page's row was opened. */
  openPad?: (id: string) => void;
  /** Quit Offlane, from the menu bar icon's menu. */
  quitOfflane: () => void;
  /** The folder rules, for the menu bar icon's menu: those at work, as the
   *  menu opens, and Pause All Rules. */
  folderRules?: {
    menu(): Promise<RulesMenu | null>;
    pause(paused: boolean): void;
  };
  /** Calls one of the core's capture methods as the app, for the list of
   *  captures: as the capture cards call them. */
  captureCall: (method: string, params?: unknown) => Promise<unknown>;
  /** The core's `agenda.alerts`: whether the next event shows beside the
   *  menu bar icon, and its line now. */
  agendaAlerts?: () => Promise<unknown>;
  /** The core's `projects.close`, for Close Project in the menu bar:
   *  rejects with the core's words. */
  closeProject?: (id: string) => Promise<unknown>;
  /** The capture cards, for Go to Capture Cards in the panel and the menu
   *  bar icon's menu: whether any are on screen, and giving them the keys,
   *  which answers whether there were any. */
  captureCards?: {
    shown(): boolean;
    goTo(): boolean;
    /** The panel opened, or closed: while it is open the cards stay. */
    panelOpen?(open: boolean): void;
  };
  /** Told when whether the panel can be shown, or the hotkey that shows
   *  it, may have changed: the app's own menu says both. */
  changed?: () => void;
  /** Told once the panel has hidden, or lost the keyboard: the Dock icon
   *  waits for that. */
  letGo?: () => void;
  /** The cold start's trace, for the points the screen passes: the core
   *  turning the launcher on, the panel made, its page loaded, a show
   *  asked for and the first one carried out. */
  startTrace?: StartTrace;
}

/** The launcher's screen, running. */
export interface Launcher {
  /** Whether it can be opened with no window: it is on, and macOS gave it
   *  its hotkey. */
  reachable: () => boolean;
  /** Hides its panel; whether it was showing. */
  dismiss: () => boolean;
  /** Shows its panel as the hotkey does. Asked before there is a panel
   *  (the app is starting, or has just stepped in for the native
   *  launcher), the show waits for the core to turn the launcher on, a
   *  little while at most; asked while the panel's page is still loading,
   *  it waits for the page. */
  show: () => void;
  /** Whether there is a panel to show now. */
  showable: () => boolean;
  /** The hotkey that shows the panel, while macOS gave it; null else. */
  hotkey: () => string | null;
  /** Whether its panel shows and has the keyboard, so a key pressed now
   *  was pressed in it. */
  focused: () => boolean;
  /** Whether its panel shows and would hide if the app lost the keyboard,
   *  or has the keyboard: one kept open behind other work isn't in use. */
  inUse: () => boolean;
  /** Shows its panel holding these files, or, stood down, asks the core to
   *  show the native launcher's; whether one took them. Rejects when the
   *  core couldn't be asked. */
  take: (files: string[]) => Promise<boolean>;
  /** Offlane has come to the front: what only the screen knows may have
   *  changed meanwhile (Accessibility given in System Settings, say). */
  refresh: () => void;
  /** Opens a page of the main window a launcher asked for, as a page picked
   *  in the panel opens: counted as opened from the launcher, a Pad page in
   *  Pad's window, and Offlane brought to the front unless it is for a tab
   *  behind. Used for the native launcher's, which the core passes on. */
  openPage: (request: OpenRequest) => Promise<void>;
  /** Settles once the service has had its first say: until then, over the
   *  core's socket, the panel may not have been made yet. */
  joined: Promise<void>;
  /** Whether capture cards are on screen changed: the panel lists Go to
   *  Capture Cards only while they are. */
  cardsShown: (on: boolean) => void;
  /** Lets go of the panel, its menu bar icon and every hotkey, and stops
   *  being the launcher's screen: the native launcher is to be used. */
  standDown: () => void;
  /** Becomes the launcher's screen again, the native one having gone.
   *  Never rejects. */
  stepIn: () => Promise<void>;
  /** Carries out what the core decided, as the panel's own runs are:
   *  for the capture cards, whose actions open a tool or the panel. */
  carryOut: (effects: Effect[]) => Promise<boolean>;
  /** Settings changed the Agenda's menu bar line: the core's answer. */
  agendaChanged: (answer: unknown) => void;
}

/** How long recording a new hotkey may keep every hotkey suspended, at
 *  most, should the Settings window never say it's done. */
const MAX_RECORDING_MS = 60_000;

/** Each dialog the launcher puts up: over the panel, or over the main
 *  window. */
const DIALOGS: Record<
  Choice,
  { over: 'panel' | 'window'; options: OpenDialogOptions }
> = {
  files: {
    over: 'panel',
    options: { properties: ['openFile', 'multiSelections'] },
  },
  'file-or-folder': {
    over: 'panel',
    options: { properties: ['openFile', 'openDirectory'] },
  },
  'snippets-file': {
    over: 'panel',
    options: {
      buttonLabel: 'Import',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    },
  },
  'quicklinks-file': {
    over: 'panel',
    options: {
      buttonLabel: 'Import',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    },
  },
  'backup-file': {
    over: 'panel',
    options: {
      buttonLabel: 'Import',
      filters: [{ name: 'Offlane Backup', extensions: [BACKUP_EXTENSION] }],
      properties: ['openFile'],
    },
  },
  'scripts-folder': {
    over: 'window',
    options: {
      buttonLabel: 'Use Folder',
      properties: ['openDirectory', 'createDirectory'],
    },
  },
  'index-folder': {
    over: 'window',
    options: {
      buttonLabel: 'Add Folder',
      properties: ['openDirectory'],
    },
  },
  app: {
    over: 'window',
    options: {
      defaultPath: '/Applications',
      buttonLabel: 'Choose',
      filters: [{ name: 'Applications', extensions: ['app'] }],
      properties: ['openFile'],
    },
  },
};

/**
 * Starts the launcher's screen and joins it to the service, which then
 * turns it on, if it is: its panel and hotkey. macOS only for now. In the
 * tests' hidden mode (OFFLANE_HIDDEN=1), which runs with no window on
 * screen, it never shows, but Settings still works.
 */
export function startLauncher(deps: LauncherDeps): Launcher {
  /** The panel while the launcher is on; null while it's off. */
  let panel: PanelControl | null = null;
  /** The hotkey held now, and whether macOS gave it to us. */
  let held: { accelerator: string; ok: boolean } | null = null;
  /** The menu bar icon, while the launcher is on and it is wanted. */
  let tray: Tray | null = null;
  /** Stood down while the native launcher is in use. */
  let standing = deps.standingDown === true;
  /** The service: what the screen shows and asks. */
  const { link } = deps;
  /** Each query's times and each show's, written to the app's log only
   *  when the app was started with OFFLANE_TRACE=launcher. */
  const traceClock = () => performance.timeOrigin + performance.now();
  const traceLog = (line: string) => console.log(line);
  const shows = showTrace({
    on: traceOn(process.env),
    now: traceClock,
    log: traceLog,
  });

  // The page's messages are registered once, for the life of the app, so
  // they go through this stand-in, which forwards to the panel there is.
  const current: Omit<PanelControl, 'window'> = {
    show: () => panel?.show(),
    hide: () => panel?.hide() ?? Promise.resolve(),
    toggle: () => panel?.toggle(),
    isVisible: () => panel?.isVisible() ?? false,
    // The page has cleared itself after hiding: what the service found for
    // it this show is forgotten, so an old id can't be run. Not if the
    // hotkey has shown it again meanwhile: what is there now was found for
    // that show.
    ready: () => {
      panel?.ready();
      if (current.isVisible()) return;
      link.hidden();
      kept.hidden();
      deps.formTool?.hidden();
      // Left in the middle of pressing one.
      if (recordingTimer) stopRecording();
    },
    hold: (on) => panel?.hold(on),
    keepOpen: (on) => panel?.keepOpen(on),
    isKeptOpen: () => panel?.isKeptOpen() ?? false,
    droppedOn: () => panel?.droppedOn(),
    dragOut: (files) => panel?.dragOut(files) ?? Promise.resolve(),
    showMenu: () => panel?.showMenu(),
    sizeMenu: (height) => panel?.sizeMenu(height),
    preview: (file) => panel?.preview(file),
    painted: (seq) => panel?.painted(seq),
    slim: (on) => panel?.slim(on),
  };
  // A show asked for before the core has turned the launcher on, which
  // makes the panel: carried out once it has.
  const pendingShow = new PendingShow({
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    log: (line) => console.warn(line),
  });
  // A show asked for while the panel's page is still loading, carried out
  // once it has loaded: told of the show before then, the page would miss
  // it.
  const loadedShow = new LoadedShow();
  /** Shows `made`, once its page has loaded, if it is still the panel. */
  const showLoaded = (made: PanelControl) => {
    if (made.window.isDestroyed()) return;
    loadedShow.show(made.window.webContents, () => {
      if (panel === made && !made.window.isDestroyed()) current.show();
    });
  };
  const publish = (channel: string, data: unknown) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(channel, data);
  };
  /** Whether capture cards are on screen, for Go to Capture Cards. */
  const cardsOnScreen = () => deps.captureCards?.shown() ?? false;
  // The list of captures, which main answers itself: the core keeps them.
  const kept = new KeptList({
    call: deps.captureCall,
    picture: (file, square) => squarePictureOf(file, square).catch(() => null),
    size: (file) =>
      stat(file).then(
        (info) => (info.isFile() ? info.size : null),
        () => null,
      ),
    hold: async (paths) => {
      await link.holdFiles(paths, 'app');
    },
    patch: (patch) => publish(LAUNCHER_IPC.viewPatch, patch),
  });

  // Pasting into the app in front, and what macOS allows.
  const trusted = (ask: boolean) =>
    systemPreferences.isTrustedAccessibilityClient(ask);
  const selection = new Selection({
    native: launcherNative,
    trusted: () => trusted(false),
    readText: () => clipboard.readText(),
    hidePanel: () => current.hide(),
    holdHistory: (on) => link.holdHistory(on),
  });

  const dress = deps.dress ?? dressDark;
  // A hotkey's run, shown near the pointer while there is no panel.
  const pill = new Pill((runId) => link.pillOf(runId), dress);
  // What the service shows away from the panel: notes, outlines, lists,
  // grids, and the lock over every display while the keyboard is locked.
  const overlays = new Overlays({
    make: (kind, lostKeys) => makeOverlayWindow(kind, dress, lostKeys),
    pointer: () => screen.getCursorScreenPoint(),
    workArea: (point) => screen.getDisplayNearestPoint(point).workArea,
    displays: () => {
      const first = screen.getDisplayNearestPoint(
        screen.getCursorScreenPoint(),
      ).id;
      return screen
        .getAllDisplays()
        .sort((a, b) => Number(b.id === first) - Number(a.id === first))
        .map(({ bounds }) => bounds);
    },
    pressed: (id, itemId) => link.overlayPressed(id, itemId),
    input: (id, input) => link.overlayInput(id, input),
  });
  link.overlays(overlays);
  // The Top-Edge Tray: files dragged to the top centre of a display are let
  // go of in it, and held there by the core.
  const edgeTray = new EdgeTray({
    make: () => makeEdgeTrayWindow(dress),
    pointer: () => screen.getCursorScreenPoint(),
    display: (point) => {
      const { bounds, workArea } = screen.getDisplayNearestPoint(point);
      return { bounds, workArea };
    },
    dragState: () => launcherNative()?.dragState() ?? null,
    refresh: () => link.edgeTrayRefresh(),
    add: (paths) => link.edgeTrayAdd(paths),
    remove: (ids) => link.edgeTrayRemove(ids),
    clear: () => link.edgeTrayClear(),
    act: (action, ids) => link.edgeTrayAct(action, ids),
    files: (action, ids) => link.edgeTrayFiles(action, ids),
    recipesFor: async (name) =>
      trayRecipesFor(trayRecipesOf(await link.edgeTrayRecipes()), name),
    runRecipe: (ids, recipeId) => link.edgeTrayRecipe(ids, recipeId),
  });
  link.edgeTray(edgeTray);
  /** Whether every microphone is muted, as the core last said; asked
   *  again each time the core says the menu changed. */
  let micsMuted = false;
  /** The work session under way, as the core last said; asked again, as
   *  the microphones are, each time the core says the menu changed. */
  let workSession: WorkSessionLine | null = null;
  // The time left, of a timer and of a work session, and the sign while
  // the microphones are muted, beside the menu bar icon.
  // The next event beside the menu bar icon, where it was turned on. The
  // core words it; it is asked for only while it is on.
  const agendaLine = new AgendaLine({
    read: () => deps.agendaAlerts?.() ?? Promise.resolve(null),
    changed: () => syncTray(),
    log: (message) => console.warn(`[launcher] ${message}`),
  });
  const trayClock = new TrayClock(
    () => tray,
    () => link.nextTimer(),
    () => micsMuted,
    () => workSession,
    () => (panel === null ? null : agendaLine.now()),
  );

  /** Ends the work session from the menu bar: with work left, once the
   *  person has said so, as ↵ pressed twice says so in the launcher. */
  const endWorkSession = async (early: boolean) => {
    if (early) {
      // Ended meanwhile: there is nothing left to ask about.
      if (!workSession) return;
      const { response } = await dialog.showMessageBox({
        type: 'question',
        ...endEarlyQuestion(workSession),
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return;
    }
    await link.endWorkSession(early);
  };

  /** Where a page of the main window is being opened from: a row, unless
   *  the menu bar's menu is opening one just now. */
  let openingFrom: 'launcher' | 'menu_bar' = 'launcher';
  /** Opens a page of the main window, as the launcher (its panel, or the
   *  native one through the core) or the menu bar's menu asked. */
  const openPageFrom = async (
    request: OpenRequest,
    via: 'launcher' | 'menu_bar',
  ): Promise<void> => {
    // A Pad page opens in Pad's own window, with the panel gone first.
    const padId = padIdFromRoute(request.path);
    if (padId !== null && deps.openPad) {
      await current.hide();
      deps.openPad(padId);
      return;
    }
    // A page picked in a launcher says so, for the window to count a tool
    // opened from the launcher; one from the menu bar's menu doesn't.
    const asked = via === 'launcher' ? { ...request, via } : request;
    return openPage(asked, {
      hidePanel: () => current.hide(),
      getMainWindow: deps.wantedWindow,
      createMainWindow: deps.createMainWindow,
      shown: () => deps.windowShown?.(via),
    });
  };
  const carryOut = createExecutor({
    panel: current,
    publish,
    openExternal: (url) => shell.openExternal(url),
    openPath: (file) => shell.openPath(file),
    openIn: openInApp,
    reveal: (paths) => reveal(...paths),
    writeText: (text) => clipboard.writeText(text),
    writeFiles: (files) => copyFiles(files, electronFiles),
    writeImage: writeClipboardImage,
    paste: (content, cursorBack) =>
      selection.paste(
        'text' in content ? content : { png: Buffer.from(content.png) },
        { cursorBack },
      ),
    expand: (effect) => selection.expand(effect),
    airDrop: (files) =>
      offerAirDrop(
        files,
        panel && !panel.window.isDestroyed() && panel.window.isVisible()
          ? panel.window
          : null,
      ),
    openPage: (request) => openPageFrom(request, openingFrom),
    beep: () => shell.beep(),
    sound: playSound,
    menuBarNote: (text) => trayClock.say(text),
    openWindow: (window) => deps.openWindow(window),
  });

  /** Has the person choose in a dialog: over the panel, which is held while
   *  it is open, or over the main window. */
  let choosing = false;
  const choose = async (choice: Choice): Promise<string[]> => {
    const { over, options: always } = DIALOGS[choice];
    // A quicklink's form opened to find its folder says so in the panel
    // too, which covers the form while it is open.
    const asked = panelOptions(choice, always, deps.folderAsked);
    // The scripts folder's opens where Offlane suggests one.
    const start =
      choice === 'scripts-folder'
        ? await deps.scriptsFolderStart?.().catch(() => undefined)
        : undefined;
    const options = start ? { ...asked, defaultPath: start } : asked;
    if (over === 'window') {
      const window = deps.getMainWindow();
      const { filePaths } = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      return filePaths;
    }
    if (!panel || panel.window.isDestroyed() || choosing) return [];
    choosing = true;
    current.hold(true);
    try {
      const { filePaths } = await dialog.showOpenDialog(panel.window, options);
      return filePaths;
    } finally {
      choosing = false;
      current.hold(false);
    }
  };

  /** Takes `accelerator` as the hotkey, letting go of any held before. */
  const holdHotkey = (accelerator: string) => {
    // One that wasn't given may be another's.
    if (held?.ok) unregisterHotkey(held.accelerator);
    const { ok } = registerHotkey(accelerator, () =>
      shows.press('hotkey', () => current.toggle()),
    );
    held = { accelerator, ok };
    deps.changed?.();
    if (!ok) {
      console.warn(
        `[launcher] Couldn't register ${accelerator}: another app holds it, ` +
          'or macOS refused it. Settings › Launcher offers another.',
      );
    }
    return ok;
  };

  /** Opens a route of the main window's page, from the menu bar. */
  const openRoute = (route: string) =>
    void link
      .openPage(route)
      .then(async ({ effects }) => {
        openingFrom = 'menu_bar';
        try {
          await carryOut(effects);
        } finally {
          openingFrom = 'launcher';
        }
      })
      .catch((error) =>
        console.error(`[launcher] Couldn’t open ${route}:`, error),
      );

  // The gauges the person turned on, each an item of its own in the menu
  // bar, beside the icon. They show while the launcher is on, with the icon
  // or without it: they were asked for on their own.
  const gaugeActions = {
    testConnection: () => link.testConnection(),
    openSettings: () => openRoute('/settings/launcher'),
    openBoard: () => deps.openWindow('activity'),
  };
  const gaugeItems = new GaugeItems((id) =>
    createGaugeItem(id, async () =>
      gaugeMenuItems(id, await link.gaugeMenu(id), gaugeActions),
    ),
  );
  const syncGauges = (afresh = false) =>
    gaugeItems.sync(panel === null ? [] : link.gauges(), afresh);
  link.followGauges(() => syncGauges());

  /** Puts the icon in the menu bar, or takes it out, as it should be now,
   *  and the gauges beside it. */
  const syncTray = () => {
    micsMuted = panel !== null && link.micsMuted();
    workSession = panel === null ? null : link.workSession();
    // Whether something is read aloud, or paused, asked again as the
    // session is.
    const reading = panel !== null && link.reading() !== null;
    // The icon shows while the microphones are muted even where it is
    // turned off, as its sign is the only thing that says they are; while
    // a work session runs, as its countdown is the only one there; and
    // while something is read aloud, as its menu is the only way to pause
    // or stop it but the launcher; while a project is open, as Close
    // Project is there; and while the next event's line is on
    // and has something to say, as it was turned on on its own.
    const wanted =
      panel !== null &&
      (link.look().showInMenuBar ||
        micsMuted ||
        workSession !== null ||
        reading ||
        link.project() !== null ||
        agendaLine.now() !== null);
    if (!wanted) {
      tray?.destroy();
      tray = null;
      syncGauges();
      return;
    }
    const actions = {
      openLauncher: () => shows.press('menu', () => current.show()),
      // Those under way are listed there.
      openDownloads: () => openRoute('/history'),
      openSettings: () => openRoute('/settings/launcher'),
      openBackground: () => openRoute('/settings/background'),
      cancelTimer: (id: string) => link.cancelTimer(id),
      pauseClipboard: () => link.pauseClipboard(),
      resumeClipboard: () => link.resumeClipboard(),
      stopAwake: () => link.stopAwake(),
      unmuteMics: () => link.unmuteMics(),
      workSession: (command: WorkSessionCommand) =>
        link.runWorkSession(command),
      endWorkSession: (early: boolean) => {
        endWorkSession(early).catch((error: unknown) =>
          console.error(
            '[launcher] The work session couldn’t be ended:',
            error,
          ),
        );
      },
      reading: (command: ReadingCommand) => link.runReading(command),
      pauseRules: (paused: boolean) => deps.folderRules?.pause(paused),
      // The core says how it went in a notification of its own; what it
      // refuses is shown in its words.
      closeProject: (id: string) => {
        (deps.closeProject?.(id) ?? Promise.resolve()).catch((error: unknown) =>
          dialog.showMessageBox({
            type: 'warning',
            message: 'The project couldn’t be closed',
            detail: error instanceof Error ? error.message : String(error),
          }),
        );
      },
      quit: () => deps.quitOfflane(),
      goToCaptureCards: () => {
        deps.captureCards?.goTo();
      },
    };
    const made = tray === null;
    tray ??= createTray(() => {
      const menu = link.menu(held?.ok ? held.accelerator : null);
      const rules = deps.folderRules?.menu();
      // Go to Capture Cards, while there are cards, read as the menu opens.
      const cards = cardsOnScreen();
      if (!(menu instanceof Promise) && !rules) {
        return trayMenu(menu, actions, null, cards);
      }
      // The rules are asked for as the menu opens; a core that can't say
      // leaves them out.
      return Promise.all([
        menu,
        (rules ?? Promise.resolve(null)).catch((error: unknown) => {
          console.warn('[launcher] The folder rules couldn’t be read:', error);
          return null;
        }),
      ]).then(([state, now]) => trayMenu(state, actions, now, cards));
    });
    trayClock.update();
    // A new icon goes to the left of the gauges; they are made again, to
    // stay on its left as they were.
    syncGauges(made);
  };

  /** Where the display the panel is to show on is, unless that is the
   *  pointer's: the middle of the main display, or of the window in
   *  front. */
  const showAt = () => {
    const { showOn } = link.look();
    if (showOn === 'main') {
      const { bounds } = screen.getPrimaryDisplay();
      return {
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
      };
    }
    if (showOn !== 'key-window') return null;
    const native = launcherNative();
    const front = native?.frontmostApp();
    const bounds = front ? native?.windowBounds(front.pid) : null;
    return bounds
      ? {
          x: Math.round(bounds.x + bounds.width / 2),
          y: Math.round(bounds.y + bounds.height / 2),
        }
      : null;
  };

  let recordingTimer: ReturnType<typeof setTimeout> | null = null;
  const stopRecording = () => {
    if (recordingTimer) clearTimeout(recordingTimer);
    recordingTimer = null;
    setHotkeysSuspended(false);
  };
  const startRecording = () => {
    // No hotkey may fire while the person presses a new one.
    setHotkeysSuspended(true);
    if (recordingTimer) clearTimeout(recordingTimer);
    recordingTimer = setTimeout(stopRecording, MAX_RECORDING_MS);
  };

  /** Runs `fn` a second after the main window's page has loaded (or now
   *  plus a second, if it has), so a scan never slows the first paint. */
  const afterFirstPaint = (fn: () => void) => {
    const later = () => setTimeout(fn, 1000);
    const contents = deps.getMainWindow()?.webContents;
    if (contents?.isLoading()) contents.once('did-finish-load', later);
    else later();
  };

  // What the service asks of the screen, and how it answers.
  const face: LauncherFace = {
    publish,
    visible: () => current.isVisible(),
    turnOn: () => {
      deps.startTrace?.mark('turnOn');
      // Stood down, the native launcher draws the launcher.
      if (panel || standing) return;
      panel = createPanel(
        deps.isQuitting,
        () => {
          deps.startTrace?.mark('shown');
          shows.shown();
          // Whether there are capture cards to go to, told afresh as the
          // page forgets what it was told while hidden.
          publish(CAPTURE_SCREEN_IPC.shown, cardsOnScreen());
          return link.shown();
        },
        showAt,
        () => launcherNative()?.dragState() ?? null,
        () => {
          const { interfaceSize, slimStart, returnAfter } = link.look();
          return { interfaceSize, slimStart, returnAfter };
        },
        dress,
        // The captures' rows are kept as long as the page keeps their view.
        () => kept.forget(),
      );
      deps.startTrace?.mark('panel');
      const made = panel;
      // The capture cards stay while the panel is open, and go their time
      // after it closes, so Go to Capture Cards can't vanish from under a
      // person finding it.
      made.window.on('show', () => deps.captureCards?.panelOpen?.(true));
      made.window.on('hide', () => deps.captureCards?.panelOpen?.(false));
      made.window.on('closed', () => deps.captureCards?.panelOpen?.(false));
      // Told a turn later, when the panel says how it now stands.
      const letGo = () => setImmediate(() => deps.letGo?.());
      made.window.on('hide', letGo);
      made.window.on('blur', letGo);
      made.window.on('closed', letGo);
      if (deps.startTrace) {
        made.window.webContents.once('did-finish-load', () =>
          deps.startTrace?.mark('pageLoaded'),
        );
      }
      syncGauges();
      deps.changed?.();
      // A show held for it is carried out once its page has loaded.
      pendingShow.ready(() => showLoaded(made));
    },
    turnOff: () => {
      if (held?.ok) unregisterHotkey(held.accelerator);
      held = null;
      // Gone for good (not just hidden): its page and memory are freed.
      pill.destroy();
      overlays.destroy();
      edgeTray.destroy();
      loadedShow.cancel();
      panel?.window.destroy();
      panel = null;
      // Its page, and every view it had, went with it.
      kept.forget();
      syncGauges();
      deps.changed?.();
    },
    holdHotkey,
    hotkey: () => held,
    // While they are suspended, as they are while one is pressed, none can
    // be taken or let go of.
    registerHotkey: (accelerator, onPress) => {
      stopRecording();
      return registerHotkey(accelerator, onPress);
    },
    unregisterHotkey: (accelerator) => {
      stopRecording();
      unregisterHotkey(accelerator);
    },
    syncMenuBar: syncTray,
    menuBarShown: () => tray !== null,
    choose,
    canPaste: () => selection.available(),
    pasteReady: () => selection.ready(),
    selectedText: async () => (await selection.selectedText())?.text ?? null,
    trusted,
    openAtLogin: () => openAtLogin(app, deps.loginKind),
    setOpenAtLogin: (on) => setOpenAtLogin(app, deps.loginKind, on),
    afterFirstPaint,
    followRun: (runId) => pill.follow(runId),
    runsChanged: () => pill.changed(),
  };
  // The service turns on, if it is, only now that the screen can answer it.
  // Not while the native launcher is in use: joining would take the
  // launcher from it.
  let hasJoined = false;
  const join = () => {
    hasJoined = true;
    return link.join(face, carryOut);
  };
  const joined = standing ? Promise.resolve() : join();

  registerLauncherIpc({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    panel: current,
    carryOut,
    launcherOrigin: launcherOrigin(),
    formTool: deps.formTool,
    recordHotkey: (recording) =>
      recording ? startRecording() : stopRecording(),
    overlayPressed: (page, itemId) => {
      overlays.pressedFrom(page.id, itemId);
    },
    overlayInput: (page, input) => {
      overlays.inputFrom(page.id, input);
    },
    edgeTrayDropped: (page, paths) => {
      edgeTray.droppedFrom(page.id, paths);
    },
    edgeTrayAct: (page, act) => {
      edgeTray.actFrom(page.id, act);
    },
    trace: mainTrace({
      on: traceOn(process.env),
      now: traceClock,
      log: traceLog,
    }),
    showTrace: shows,
    frameTrace: mainFrameTrace({
      on: traceOn(process.env),
      now: Date.now,
      log: traceLog,
    }),
    own: {
      owns: (itemId) => isKeptItem(itemId) || isGoToCards(itemId),
      run: (request) =>
        asksGoToCards(request)
          ? runGoToCards(request, {
              shown: cardsOnScreen,
              goTo: () => deps.captureCards?.goTo() ?? false,
              hide: () => current.hide(),
            })
          : kept.run(request),
      actions: async (request) =>
        asksGoToCards(request) ? goToCardsActions() : kept.actions(request),
      ownsPicture: (key) => keptPictureOf(key) !== null,
      pictures: (keys) => kept.pictures(keys),
    },
  });

  registerWindowIpc({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
    // Files dropped or pasted on the main window's Home or History: the
    // rows the launcher would offer for them, to open a tool with.
    actionsFor: (given) => link.windowActions(given),
    handBack: (jobId) =>
      handBack(jobId, {
        focused: () => deps.getMainWindow()?.isFocused() ?? false,
        hide: () => app.hide(),
        knownJob: (id) => deps.outputsOf(id).length > 0,
        copyResult: (id) => copyFiles(deps.outputsOf(id), electronFiles),
      }),
    // ⌘⇧K: the launcher, holding what the page gave it, as it was given.
    openLauncher: async (request) => {
      const paths = await link.launcherPaths(request);
      if (!panel) {
        throw new Error(
          standing
            ? 'The native launcher is in use: open it with its hotkey.'
            : 'Turn the launcher on in Settings first',
        );
      }
      // Gone to another app while that was looked up: left there.
      if (!deps.getMainWindow()?.isFocused()) return;
      current.show();
      if (paths.length > 0) await link.holdFiles(paths, 'app');
    },
  });

  registerLauncherSettingsIpc({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    appOrigin: deps.appOrigin,
    carryOut,
    startRecording,
    stopRecording,
    openLoginItems: () => shell.openExternal(LOGIN_ITEMS_SETTINGS),
    // The same pane the launcher's view that asks for access opens.
    openFullDisk: () => shell.openExternal(FULL_DISK_SETTINGS_URL),
  });

  if (deps.agendaAlerts) agendaLine.start();

  return {
    carryOut,
    agendaChanged: (answer) => agendaLine.heard(answer),
    reachable: () => panel !== null && held?.ok === true,
    cardsShown: (on) => publish(CAPTURE_SCREEN_IPC.shown, on),
    dismiss: () => {
      const showing = current.isVisible();
      if (showing) void current.hide();
      return showing;
    },
    show: () => {
      deps.startTrace?.mark('asked');
      if (panel) showLoaded(panel);
      else pendingShow.ask();
    },
    showable: () => panel !== null,
    hotkey: () => (held?.ok ? held.accelerator : null),
    focused: () =>
      panel !== null &&
      !panel.window.isDestroyed() &&
      panel.window.isVisible() &&
      panel.window.isFocused(),
    inUse: () =>
      panel !== null &&
      panel.isVisible() &&
      (!panel.isKeptOpen() ||
        panel.window.isFocused() ||
        // Its own menu, or a file being chosen over it, has the keyboard,
        // and gives it back as it closes.
        choosing ||
        panel.window.getChildWindows().length > 0),
    take: (files) =>
      takeFiles(files, {
        panel: panel ? current : null,
        standing,
        link,
      }),
    refresh: () => link.refresh(),
    openPage: (request) => openPageFrom(request, 'launcher'),
    joined,
    standDown: () => {
      if (standing) return;
      standing = true;
      // The native launcher is to be used: a show held for this one goes.
      pendingShow.cancel();
      if (hasJoined) link.leave();
      if (recordingTimer) stopRecording();
      face.turnOff();
      syncTray();
    },
    stepIn: () => {
      if (!standing) return Promise.resolve();
      standing = false;
      return hasJoined ? link.rejoin() : join();
    },
  };
}
