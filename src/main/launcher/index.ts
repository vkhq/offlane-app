// The launcher, put together: its service (what finds, keeps and decides),
// given what it needs of Electron, and its screen (the panel, the menu bar
// icon, hotkeys, the pill), which shows the service and carries out what it
// decides. Main starts it here and knows it only by `Launcher`.
import {
  app,
  type BrowserWindow,
  clipboard,
  dialog,
  type OpenDialogOptions,
  powerMonitor,
  shell,
  systemPreferences,
  type Tray,
} from 'electron';

import { copyFiles } from '../clipboardFiles';
import { readClipboardPng } from '../clipboardPng';
import { electronFiles } from '../electronClipboard';
import type { DownloadManager } from '../downloads/manager';
import type { ExternalTools } from '../engine/external';
import type { SessionStore } from '../storage/sessions';
import type { ToolSettings } from '../storage/tool-settings';
import type { ToolQueue } from '../tools/queue';
import {
  loadAccepts,
  loadLaunches,
  loadNames,
  loadReadiness,
  loadRequirements,
} from '../tools/registry';
import type { EngineOffer } from '../../shared/engines';
import type { Launch } from '../../shared/launcher/launch';
import type { FilePreview } from '../../shared/types';
import type { Registry } from '../api/registry';
import { addLauncherMethods } from '../methods/launcher';
import {
  type ChannelIpc,
  registerLauncherIpc,
  registerLauncherSettingsIpc,
} from './ipc';
import { launcherNative } from './native';
import {
  appForLink,
  appIconOf,
  aspectOf,
  keychain,
  makeNote,
  makeThumbnail,
  openInApp,
  openPage,
  readClipboardImage,
  reveal,
  showNotification,
  thumbnailOf,
  writeClipboardImage,
} from './screen/electron';
import { createExecutor } from './screen/executor';
import { handBack } from './screen/handBack';
import {
  registerHotkey,
  setHotkeysSuspended,
  unregisterHotkey,
} from './screen/hotkey';
import { openAtLogin, setOpenAtLogin } from './screen/loginItem';
import { Pill } from './screen/pill';
import { Selection } from './screen/selection';
import { createTray, TrayClock } from './screen/tray';
import { trayMenu } from './screen/trayMenu';
import {
  createPanel,
  launcherOrigin,
  type PanelControl,
} from './screen/window';
import { registerWindowIpc } from './screen/windowIpc';
import type { ReadPdf } from './service/facts';
import {
  type Choice,
  createLauncherService,
  type LauncherMac,
  type LauncherService,
} from './service';
import type { AppIndex } from './service/providers/apps';
import type { LauncherStore } from './service/store';

export type { LauncherMac } from './service';

/** What the launcher needs from the rest of main. */
export interface LauncherDeps {
  /** Whether the app has begun quitting, so the panel may really close. */
  isQuitting: () => boolean;
  /** Programs the person installed: Download Video is listed only when
   *  yt-dlp is turned on. */
  externalTools: ExternalTools;
  /** The main window, where a picked tool opens; null once it's closed. */
  getMainWindow: () => BrowserWindow | null;
  /** Opens the main window again after it was closed. */
  createMainWindow: () => void;
  /** Downloads, for the Pause and Resume All Downloads commands. */
  manager: DownloadManager;
  /** The tools' jobs, for quick conversions. */
  tools: ToolQueue;
  /** Where downloads and tools save, for Show Save Folder. */
  getSaveFolder: () => string;
  /** Every file downloads and tools made that is still there. */
  savedFiles: () => string[];
  /** Keeps a file's path by a token, for opening it in a tool. */
  sessions: SessionStore;
  /** A file's picture and length, for History. */
  previewFile: (file: string) => Promise<FilePreview>;
  /** The toolkit's ffmpeg and ffprobe, or null while it isn't installed:
   *  what is held is looked at with them. Without, only sizes are known. */
  ffmpegTools?: () => { ffmpeg: string; ffprobe: string } | null;
  /** Opens a held PDF to say its pages, or that it is locked. Without, only
   *  a PDF's size is known. */
  readPdf?: ReadPdf;
  /** History has changed. */
  sessionsChanged: () => void;
  /** The toolkit a tool needs that isn't installed, by name ("Media"), or
   *  null: its rows say so, and open the tool, where it is installed. For
   *  a run on `engine` (null for a tool with no Engine option) and the
   *  files called `names`, as macOS's engine may need none. */
  missingToolkit?: (
    toolId: string,
    engine: EngineOffer | null,
    names: readonly string[],
  ) => string | null;
  /** What this Mac can do, for the tools that use macOS itself. */
  mac?: LauncherMac;
  /** The settings each tool was last run with, to run with again. */
  toolSettings?: Pick<ToolSettings, 'get' | 'note'>;
  /** Where the launcher keeps what it remembers: userData/launcher.json.
   *  Its caches go beside it, in userData/launcher/. */
  storeFile: string;
  /** What every URL of the main window's page starts with: only it may
   *  change the launcher's settings. */
  appOrigin: string;
  /** Registers the pages' messages, each only for the page the app's table
   *  of channels gives it. */
  ipcMain: ChannelIpc;
  /** The app's methods, which the launcher's join: its pages reach the
   *  service only through them. */
  registry: Registry;
}

/** The running launcher. */
export interface Launcher {
  /** What it remembers of use (frecency) and its settings; flushed on quit. */
  store: LauncherStore;
  /** The installed apps, while the launcher is on. */
  apps: () => AppIndex | null;
  /** Whether it can be opened with no window: it is on, and macOS gave it
   *  its hotkey. */
  reachable: () => boolean;
  /** Hides its panel; whether it was showing. */
  dismiss: () => boolean;
  /** Shows its panel holding these files; whether it is on to. */
  take: (files: string[]) => boolean;
  /** Forgets everything it keeps, settings too, and starts afresh (for
   *  Settings › Storage). */
  reset: () => Promise<void>;
  /** Deletes clipboard history, and starts it afresh if it is on (for
   *  Settings › Storage). */
  clearClipboard: () => Promise<void>;
  /** Stops every script running, and what each started: on quit. */
  stopScripts: () => void;
  /** What this Mac can do, or what is downloaded, has changed: rows held
   *  now are dimmed, or not, in place. */
  macChanged: () => void;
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
  'scripts-folder': {
    over: 'window',
    options: {
      buttonLabel: 'Use Folder',
      properties: ['openDirectory', 'createDirectory'],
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
 * Starts the launcher: its service, and, while it is turned on, its panel
 * and hotkey. macOS only for now. In the tests' hidden mode
 * (OFFLANE_HIDDEN=1), which runs with no window on screen, it never shows,
 * but Settings still works.
 */
export function startLauncher(deps: LauncherDeps): Launcher | null {
  if (process.platform !== 'darwin') return null;
  const hidden = !app.isPackaged && process.env.OFFLANE_HIDDEN === '1';

  /** The panel while the launcher is on; null while it's off. */
  let panel: PanelControl | null = null;
  /** The hotkey held now, and whether macOS gave it to us. */
  let held: { accelerator: string; ok: boolean } | null = null;
  /** The menu bar icon, while the launcher is on and it is wanted. */
  let tray: Tray | null = null;
  /** The service, once made: what the screen shows and asks. Its first
   *  answers come only after it is made (it starts after). */
  let service: LauncherService | null = null;
  const serviceNow = (): LauncherService => {
    if (!service) throw new Error('The launcher isn’t ready yet');
    return service;
  };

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
      service?.hidden();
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
    painted: () => panel?.painted(),
  };
  const publish = (channel: string, data: unknown) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(channel, data);
  };

  // Pasting into the app in front, and what macOS allows.
  const trusted = (ask: boolean) =>
    systemPreferences.isTrustedAccessibilityClient(ask);
  const selection = new Selection({
    native: launcherNative,
    trusted: () => trusted(false),
    readText: () => clipboard.readText(),
    hidePanel: () => current.hide(),
    holdHistory: (on) => service?.holdHistory(on),
  });

  // A hotkey's run, shown near the pointer while there is no panel.
  const pill = new Pill((runId) => service?.pillOf(runId) ?? null);
  // The time left, beside the menu bar icon.
  const trayClock = new TrayClock(
    () => tray,
    () => service?.nextTimer() ?? null,
  );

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
    openPage: (request) =>
      openPage(request, {
        hidePanel: () => current.hide(),
        getMainWindow: deps.getMainWindow,
        createMainWindow: deps.createMainWindow,
      }),
    beep: () => shell.beep(),
    menuBarNote: (text) => trayClock.say(text),
  });

  /** Has the person choose in a dialog: over the panel, which is held while
   *  it is open, or over the main window. */
  let choosing = false;
  const choose = async (choice: Choice): Promise<string[]> => {
    const { over, options } = DIALOGS[choice];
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
    const { ok } = registerHotkey(accelerator, () => current.toggle());
    held = { accelerator, ok };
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
    void serviceNow()
      .openPage(route)
      .then(({ effects }) => carryOut(effects))
      .catch((error) =>
        console.error(`[launcher] Couldn’t open ${route}:`, error),
      );

  /** Puts the icon in the menu bar, or takes it out, as it should be now. */
  const syncTray = () => {
    const wanted =
      panel !== null && (service?.settings.get().showInMenuBar ?? false);
    if (!wanted) {
      tray?.destroy();
      tray = null;
      return;
    }
    tray ??= createTray(() =>
      trayMenu(serviceNow().menu(held?.ok ? held.accelerator : null), {
        openLauncher: () => current.show(),
        reveal: (file) => void reveal(file),
        // Those under way are listed there.
        openDownloads: () => openRoute('/history'),
        openSettings: () => openRoute('/settings/launcher'),
        cancelTimer: (id) => serviceNow().cancelTimer(id),
        pauseClipboard: () => serviceNow().pauseClipboard(),
        resumeClipboard: () => serviceNow().resumeClipboard(),
      }),
    );
    trayClock.update();
  };

  /** The middle of the window in front, if the panel is to show by it. */
  const frontWindow = () => {
    if (serviceNow().settings.get().showOn !== 'key-window') return null;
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

  /** Each tool's launch.ts, read once, when first wanted. */
  let launchesRead: Map<string, Launch> | null = null;

  const launcher = createLauncherService({
    hidden,
    externalTools: deps.externalTools,
    manager: deps.manager,
    tools: deps.tools,
    catalog: {
      ids: new Set(loadRequirements().keys()),
      names: loadNames(),
      accepts: loadAccepts(),
      readiness: loadReadiness(),
      launches: () => (launchesRead ??= loadLaunches()),
    },
    getSaveFolder: deps.getSaveFolder,
    savedFiles: deps.savedFiles,
    sessions: deps.sessions,
    previewFile: deps.previewFile,
    ffmpegTools: deps.ffmpegTools,
    readPdf: deps.readPdf,
    sessionsChanged: deps.sessionsChanged,
    missingToolkit: deps.missingToolkit,
    mac: deps.mac,
    toolSettings: deps.toolSettings,
    storeFile: deps.storeFile,
    version: app.getVersion(),
    home: app.getPath('home'),
    locale: () => app.getSystemLocale(),
    keys: keychain,
    trash: (file) => shell.trashItem(file),
    pasteboard: {
      has: (format) => clipboard.has(format),
      filePaths: () => launcherNative()?.filePaths() ?? [],
      readPng: readClipboardPng,
      readText: () => clipboard.readText(),
      changeCount: () => launcherNative()?.changeCount() ?? null,
      readImage: readClipboardImage,
    },
    native: launcherNative,
    appForLink,
    images: {
      thumbnail: thumbnailOf,
      appIcon: appIconOf,
      clipThumbnail: makeThumbnail,
      aspectOf,
    },
    notifier: { show: showNotification, make: makeNote },
    face: {
      publish,
      visible: () => current.isVisible(),
      turnOn: () => {
        if (panel) return;
        panel = createPanel(
          deps.isQuitting,
          () => service?.shown(),
          frontWindow,
          () => launcherNative()?.dragState() ?? null,
        );
      },
      turnOff: () => {
        if (held?.ok) unregisterHotkey(held.accelerator);
        held = null;
        // Gone for good (not just hidden): its page and memory are freed.
        pill.destroy();
        panel?.window.destroy();
        panel = null;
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
      openAtLogin: () => openAtLogin(app),
      setOpenAtLogin: (on) => setOpenAtLogin(app, on),
      afterFirstPaint,
      followRun: (runId) => pill.follow(runId),
      runsChanged: () => pill.changed(),
    },
    carryOut,
    onWake: (fn) => powerMonitor.on('resume', fn),
    quit: () => app.quit(),
  });
  service = launcher;
  // Turned on, if it is, only now that the screen can ask it things.
  launcher.start();

  addLauncherMethods(deps.registry, { service: launcher });
  registerLauncherIpc({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    panel: current,
    carryOut,
    launcherOrigin: launcherOrigin(),
    recordHotkey: (recording) =>
      recording ? startRecording() : stopRecording(),
  });

  registerWindowIpc({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
    // Files dropped or pasted on the main window's Home or History: the
    // rows the launcher would offer for them, to open a tool with.
    actionsFor: (given) => launcher.windowActions(given),
    handBack: (jobId) =>
      handBack(jobId, {
        focused: () => deps.getMainWindow()?.isFocused() ?? false,
        hide: () => app.hide(),
        knownJob: (id) => deps.tools.outputsOf(id).length > 0,
        copyResult: (id) => copyFiles(deps.tools.outputsOf(id), electronFiles),
      }),
    // ⌘⇧K: the launcher, holding what the page gave it, as it was given.
    openLauncher: async (request) => {
      const paths = await launcher.launcherPaths(request);
      if (!panel) throw new Error('Turn the launcher on in Settings first');
      // Gone to another app while that was looked up: left there.
      if (!deps.getMainWindow()?.isFocused()) return;
      current.show();
      if (paths.length > 0) await launcher.holdFiles(paths, false, 'app');
    },
  });

  registerLauncherSettingsIpc({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    appOrigin: deps.appOrigin,
    carryOut,
    startRecording,
    stopRecording,
    openLoginItems: () =>
      shell.openExternal(
        'x-apple.systempreferences:com.apple.LoginItems-Settings.extension',
      ),
  });

  return {
    store: launcher.store,
    apps: () => launcher.apps(),
    reachable: () => panel !== null && held?.ok === true,
    dismiss: () => {
      const showing = current.isVisible();
      if (showing) void current.hide();
      return showing;
    },
    reset: () => launcher.reset(),
    clearClipboard: () => launcher.clearClipboard(),
    take: (files) => {
      if (!panel) return false;
      if (!current.isVisible()) current.show();
      launcher
        .holdFiles(files, false, 'dock')
        .catch((error) =>
          launcher.say(error instanceof Error ? error.message : String(error)),
        );
      return true;
    },
    stopScripts: () => launcher.stopScripts(),
    macChanged: () => launcher.macChanged(),
  };
}
