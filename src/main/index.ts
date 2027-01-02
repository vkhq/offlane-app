import path from 'node:path';

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  shell,
  nativeTheme,
  net,
  protocol,
  safeStorage,
  screen,
  session,
  systemPreferences,
  webContents,
} from 'electron';
import started from 'electron-squirrel-startup';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

import { displayName } from 'offlane-core/shared/brand';
import { launcherTopicNames } from 'offlane-core/shared/core/launcherApi';
import {
  LOCAL_CONNECTION,
  localOwner,
  onConnection,
  type OwnerKey,
  pageOf,
} from 'offlane-core/shared/core/owner';
import { setAppMenu } from './appMenu';
import { contentSecurityPolicy } from '../shared/csp';

import type { CoreClient } from 'offlane-core/client';
import type { Core } from 'offlane-core/dist/core.js';
import { IPC, type IpcResult } from 'offlane-core/shared/ipc';
import { appLookBase } from 'offlane-core/shared/pdf/looks';
import type { StorageItemId } from 'offlane-core/shared/storage';
import {
  APP_OPEN_TOPIC,
  APP_SHOW_TOPIC,
  CORE_QUITTING_TOPIC,
  type Topic,
} from 'offlane-core/shared/core/topics';
import type { ToolJob } from 'offlane-core/shared/tools';
import type { Job, SavedFile } from 'offlane-core/shared/types';
import {
  coreDir,
  devUserData,
  launcherNativeFile,
  loadCore,
  toolkitTarget,
} from './core';
import {
  APP_SECRET_FILE,
  CORE_LOG_FILE,
  coreArgs,
  coreSocketPath,
  CoreUnreachable,
  developmentServerCheck,
  loadPeerAddon,
  packagedServerCheck,
  reachCore,
  reachCoreOrAsk,
  readAppSecret,
  startCore,
} from './core/connect';
import { Admission } from './core/admission';
import { CoreMirror } from './core/mirror';
import {
  carriedVersion,
  CoreLife,
  coreStarter,
  coreStarting,
  LastingClient,
  LOCK_FILE,
  processAlive,
} from './core/lifecycle';
import { CoreQuitter } from './core/quitCore';
import { installLines } from '../shared/background';
import { CORE_STATE_IPC, type CoreAway } from '../shared/coreState';
import { APP_LOOK_IPC, appLookArg, materialArg } from '../shared/appLook';
import { APP_ACCENT_IPC } from '../shared/focusRing';
import { type BackgroundCore, registerBackgroundIpc } from './background';
import { registerSupportIpc } from './support';
import { registerTweaksIpc } from './tweaks';
import { registerNotesFolderIpc } from './notesFolder';
import {
  folderDialogOptions,
  registerOfflaneFolderIpc,
  suggestedFolder,
} from './offlaneFolder';
import { registerStillNeededIpc } from './stillNeeded';
import {
  folderAsked,
  quicklinkFolderPanel,
} from '../shared/launcher/folderAsked';
import { scriptsChooserStart } from '../shared/launcher/scriptsFolder';
import { folderPathOf } from '../shared/offlaneFolder';
import { registerBreakNudgesIpc } from './breakNudges';
import { registerAgendaIpc } from './agenda';
import { registerTodayIpc } from './today';
import { registerProjectsIpc } from './projects';
import { registerRecordingSearchIpc } from './recordingSearch';
import { registerRecordingsIpc } from './recordings';
import { registerRecipesIpc } from './recipes';
import { registerRulesIpc } from './rules';
import { rulesMenu } from '../shared/rules/sentence';
import type { RulesList } from 'offlane-core/shared/rules/types';
import { RECIPES_IPC } from '../shared/recipes/ipc';
import { RECIPE_EXTENSION } from 'offlane-core/shared/recipes/types';
import { RECORDING_TOPIC } from 'offlane-core/shared/capture/recording';
import {
  RECIPE_RUN_TOPIC,
  type RecipeRunView,
} from 'offlane-core/shared/recipes/run';
import {
  agentLoaded,
  appOpenedAtLogin,
  launchdStartedCoreAt,
  LOGIN_ITEMS_SETTINGS,
  loginKindOf,
  openAtLogin,
  reloadCoreAgent,
  setOpenAtLogin,
  settleLoginItem,
  startsInBackground,
} from './loginItem';
import { readBuildCommit } from './buildCommit';
import { type IpcDeps, registerIpc } from './ipc';
import { fromOrigin } from './launcher/ipc';
import { registerActivityIpc } from './launcher/activityIpc';
import { activityWindow } from './launcher/screen/activityWindow';
import { ACTIVITY_ROUTE } from '../shared/launcher/activityBoard';
import { registerTidyIpc } from './launcher/tidyIpc';
import { TIDY_ROUTE } from '../shared/launcher/diskTidy';
import { registerMeetingsIpc } from './meetings';
import { registerMeetingNotesIpc } from './meetingNotes';
import { routeWindow } from './routeWindow';
import {
  MEETING_IPC,
  MEETING_ROUTE,
  meetingLineOf,
  meetingStateOf,
} from '../shared/meetings';
import {
  MEETING_LINE_TOPIC,
  MEETING_TOPIC,
} from 'offlane-core/shared/meetings/api';
import { CARDS_TOPIC } from 'offlane-core/shared/capture/card';
import { SCROLL_TOPIC } from 'offlane-core/shared/capture/scroll';
import { CAPTURE_TOPIC } from 'offlane-core/shared/capture/types';
import {
  type CaptureScreen,
  registerCaptureOptionsIpc,
  startCaptureScreen,
} from './capture';
import {
  apiOf,
  callForPage,
  CORE_API_FILE,
  coreModeOf,
  forwardEvents,
  localPage,
  type MethodTable,
  pageGuard,
  pageTopics,
  screenHandlers,
  socketMethods,
} from './ipc/adapter';
import { inPieces } from './ipc/pieces';
import { menuLines } from './ipc/contextMenu';
import { APP_IPC, isUnder, PAGE_EVENTS, pageAt } from './ipc/pages';
import { registerUsageIpc, startOf, usageTeller } from './ipc/usage';
import { finishLink, hostingBaseOf, registerAccountIpc } from './account';
import { ACCOUNT_IPC } from '../shared/account';
import { type PdfIpcDeps, registerPdfIpc } from './pdf/ipc';
import { socketPdfPictures } from './pdf/protocol';
import { registerSignaturesIpc } from './pdf/signaturesIpc';
import {
  bridgeProgram,
  folderLabel,
  registerConnectedAppsIpc,
} from './connectedApps';
import { copyFiles } from './clipboardFiles';
import { electronFiles } from './electronClipboard';
import { launcherNative, useLauncherNative } from './launcher/native';
import { type Launcher, startLauncher } from './launcher';
import { connectedScreen } from './launcher/screen/connected';
import { type LauncherLink, localLink } from './launcher/screen/link';
import { registerHotkey, unregisterHotkeys } from './launcher/screen/hotkey';
import { registerPadIpc } from './pad/ipc';
import { PAD_PLACE_FILE } from './pad/placeFile';
import { createPadWindow, padOrigin } from './pad/window';
import { PAD_HOTKEY } from '../shared/pad/window';
import { registerLauncherKindIpc } from './launcher/screen/kindIpc';
import { handOpenedFiles, windowAtStart } from './launcher/screen/takeFiles';
import {
  addSchemeFromLink,
  registerSchemesIpc,
} from './launcher/screen/schemesIpc';
import {
  forgetOldSchemes,
  readOldSchemes,
  readTextUpTo,
  Schemes,
  SCHEMES_FILE,
} from './launcher/schemes';
import {
  kindViewOf,
  LAUNCHER_KIND_FILE,
  NativeLauncher,
  nativeLauncherIn,
  readLauncherKind,
  type RunResult,
  startPlanOf,
  switchLauncher,
  writeLauncherKind,
} from './launcher/screen/nativeLauncher';
import type { LauncherKind } from '../shared/launcherKind';
import { SCHEMES_TOPIC } from '../shared/launcher/schemeList';
import { openPage } from './launcher/screen/electron';
import type { OpenRequest } from 'offlane-core/shared/launcher/types';
import { launcherOrigin } from './launcher/screen/window';
import { checkPrepared, ServedMedia } from './media/served';
import { systemAudioAnswer } from './media/systemAudio';
import { registerMacIpc } from './helper/ipc';
import { registerEngineIpc } from './engines/ipc';
import { OpenedFiles } from './openedFiles';
import { endPageRecovery, recoverPage } from './pageRecovery';
import { PageSaves, followPage } from './pageSaves';
import { logWindowLife } from './windowLog';
import {
  type DeepLink,
  deepLinkArg,
  DeepLinks,
  isAddable,
  isLauncherLink,
  type KnownTools,
  linkTools,
  parseDeepLink,
  URL_SCHEME,
} from './deepLink';
import { dockDoes } from './dockIcon';
import { DockProgress, underWay } from './dockProgress';
import { AppLookKeeper } from './appLook';
import { canSetAppearance, quitEvent } from './launcher/screen/appearance';
import { glassFollowsSchemes, LauncherGlass } from './launcher/screen/glass';
import {
  commandQ,
  QUIT_NOTICE_FILE,
  quitAnswerHere,
  quitChosen,
  QuitFlow,
  quitFromDock,
  quitWithinMs,
  type QuitWords,
} from './quitting';
import { Leaving } from './leaving';
import { followAppOpen } from './appOpen';
import { startRecordScreen } from './recordScreen';
import { jobRoute, showJobArg, showJobEvent } from './showJob';
import { startTrace } from './launcher/startTrace';
import { traceOn } from '../shared/launcher/trace';
import {
  FOLDER_TRACE_IPC,
  folderTraceLine,
  folderTraceOn,
} from '../shared/folderTrace';

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

// A cold start's times, from the process starting to the launcher first
// shown, written only when the app was started with OFFLANE_TRACE=launcher.
// Its first point is now: main's script has begun, every module it imports
// loaded.
const coldStart = startTrace({
  on: traceOn(process.env),
  sinceStart: () => performance.now(),
  origin: performance.timeOrigin,
  log: (line) => console.log(line),
});
coldStart.mark('main');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Two instances would run two download queues over the same files.
// Dropped on the Dock icon, or opened with Offlane, perhaps before it is
// ready.
const openedFiles = new OpenedFiles();
/** Whether the app was opened with files, or with a link, before it had
 *  started: only that it was, for saying how it came to start. */
const openedWith = { files: false, link: false };
app.on('open-file', (event, file) => {
  event.preventDefault();
  openedWith.files = true;
  openedFiles.add(file);
});
// Links into the app (offlane://…). macOS sends them as events, the one it
// was opened with before it is ready; Windows and Linux start the app with
// one as an argument (see second-instance and appReady).
const deepLinks = new DeepLinks();
app.on('open-url', (event, url) => {
  event.preventDefault();
  openedWith.link = true;
  deepLinks.add(url);
});

if (!app.requestSingleInstanceLock()) {
  // Said, as otherwise `npm start` just ends: the one that is running may
  // have no window, only the launcher.
  console.error('Offlane is already running; it has been brought forward.');
  app.quit();
  process.exit(0);
}

// Offlane's core, built on its own and copied beside main by the build, or
// a checkout of it named by OFFLANE_CORE_DIR while developing (see
// core.ts). It runs in a process of its own, or in this one as the way
// back; the launcher's screen uses the native part it carries.
const builtCore = coreDir({
  isPackaged: app.isPackaged,
  mainDir: __dirname,
  env: process.env,
  cwd: process.cwd(),
});
const { bundledTools, composeCore, electronForCore, SHUTDOWN_MS } =
  loadCore(builtCore);
useLauncherNative(launcherNativeFile(builtCore));

// Toolkits are named for the computer they run on, as in vendor/.
const target = toolkitTarget();
const userData = app.getPath('userData');

/** Once said a notice about quitting had been seen. Quitting no longer
 *  shows one, so the file is removed as the app starts. */
const quitNoticeFile = path.join(userData, QUIT_NOTICE_FILE);

/**
 * The app icon in development, where Electron would show its own. On macOS
 * it is the grey icon, so the app run from source stands apart from an
 * installed Offlane in the Dock. Packaged builds carry the icon from
 * assets/brand (see forge.config.mts).
 */
const devIcon = app.isPackaged
  ? undefined
  : path.join(
      app.getAppPath(),
      'assets',
      'brand',
      process.platform === 'darwin'
        ? 'icon-macos-dev.png'
        : process.platform === 'win32'
          ? 'icon.ico'
          : 'icon.png',
    );

let mainWindow: BrowserWindow | null = null;

/** Whether `owner` names one of the app's pages that is open now. A page on
 *  another connection counts as open until that connection closes and lets
 *  go of its runs (see ToolQueue.releaseConnection). */
const pageOpen = (owner: OwnerKey) => {
  if (!onConnection(owner, LOCAL_CONNECTION)) return true;
  const page = Number(pageOf(owner));
  if (!Number.isSafeInteger(page)) return false;
  const contents = webContents.fromId(page);
  return !!contents && !contents.isDestroyed();
};

// What only the window holds is cleared by the app (Settings › Storage).
const appStorage = {
  'web-cache': async () => {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearCodeCaches({});
    await session.defaultSession.clearStorageData({
      storages: ['shadercache', 'cachestorage', 'serviceworkers'],
    });
  },
  electron: () =>
    session.defaultSession.clearStorageData({ storages: ['cookies'] }),
  // Last, as it reloads the window (Erase All runs these in order).
  'page-data': async () => {
    await session.defaultSession.clearStorageData({
      storages: ['localstorage', 'indexdb'],
    });
    // The page still holds what was cleared; it starts afresh.
    mainWindow?.webContents.reload();
  },
};

// Which way the app reaches the core: the core's own process over its
// socket, so quitting the app leaves it and its work running; or, as the
// way back (OFFLANE_CORE=inproc), in this process (see coreModeOf).
const coreMode = coreModeOf(process.env);

// What starts at login: the core's own agent, which then opens the app in
// the background; or, with the core in this process, the app itself.
const loginKind = loginKindOf(coreMode);

/** Runs a program, never through a shell, answering its exit code and
 *  what it wrote; rejects only when it couldn't be run at all. */
const runProgram = (file: string, args: string[]): Promise<RunResult> =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { timeout: 10_000, maxBuffer: 64 * 1024 },
      (error, stdout) => {
        const code = (error as { code?: unknown } | null)?.code;
        if (error && typeof code !== 'number') {
          reject(error);
          return;
        }
        resolve({ code: error ? (code as number) : 0, stdout: String(stdout) });
      },
    );
  });

// The native launcher, which comes inside a packaged Offlane.app and may be
// chosen in Settings › Launcher in place of the app's own. It reaches the
// core over its socket, so not with the core in this process; and there is
// none in development.
const nativeBundle =
  process.platform === 'darwin' && app.isPackaged && coreMode === 'socket'
    ? nativeLauncherIn(
        process.execPath,
        (folder) =>
          statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false,
      )
    : null;
const nativeLauncher = nativeBundle
  ? new NativeLauncher({
      bundle: nativeBundle,
      run: runProgram,
      kill: (pid, signal) => process.kill(pid, signal),
      uid: process.getuid?.() ?? -1,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    })
  : null;
/** Which launcher the person chose: the app's own unless the file says. */
const launcherKindFile = path.join(userData, LAUNCHER_KIND_FILE);
/** The launcher in use in this run, set as the app starts. */
let launcherInUse: LauncherKind = 'classic';
/** Done once the native launcher, opened as the app starts, runs or won't.
 *  Never fails. */
let launcherOpening: Promise<void> = Promise.resolve();

/** The glass of the launcher's windows: of the appearance its colour
 *  scheme is in as the app starts, and of the set in use from then on. */
const launcherGlass = new LauncherGlass();
// The launcher's colour schemes, which the core keeps; those the app kept
// in a file of its own, before the core did, are moved into it once. The
// app's native look may be held light, so whether macOS is dark is read from
// the person's own setting, which macOS keeps up as it changes by the hour.
const oldSchemesFile = path.join(userData, SCHEMES_FILE);
const systemDark = (): boolean =>
  process.platform === 'darwin' &&
  systemPreferences.getUserDefault('AppleInterfaceStyle', 'string') === 'Dark';
const schemes = new Schemes({
  // Only called once the core has been started or reached.
  call: (method, params) => work.asApp(method, params),
  old: {
    read: () => readOldSchemes(oldSchemesFile),
    forget: () => forgetOldSchemes(oldSchemesFile),
  },
  systemDark,
  material: () => launcherGlass.mode(),
});
// Before anything else listens to the schemes: the windows' glass has
// changed by the time their pages are told what to draw by.
glassFollowsSchemes(launcherGlass, schemes);

// The main window's colours, which follow macOS's appearance whatever the
// launcher's colour scheme is.
const appLook = new AppLookKeeper({
  systemDark,
  tell: (look) => {
    const contents = mainWindow?.webContents;
    if (contents && !contents.isDestroyed())
      contents.send(APP_LOOK_IPC.changed, look);
  },
});

/** Tells the main window's page the Mac's accent colour, for its focus ring. */
const tellAccent = () => {
  if (process.platform !== 'darwin') return;
  const contents = mainWindow?.webContents;
  if (contents && !contents.isDestroyed())
    contents.send(APP_ACCENT_IPC.changed, systemPreferences.getAccentColor());
};

// Offlane's work: downloads, tools and their jobs, toolkits and engines,
// History, settings, PDFs and the launcher's service, every tool's handler
// and launch among them, all the core's. Made here only when the core runs
// in this process: over the socket it is the core's process's alone.
const core =
  coreMode === 'inproc'
    ? composeCore({
        dataRoot: userData,
        isPackaged: app.isPackaged,
        target,
        electron: electronForCore(),
        tools: bundledTools(),
        launcher: process.platform === 'darwin',
        pageOpen,
        appStorage,
      })
    : null;

/** What the rest of main uses of the core, whichever way it is reached. */
type AppCore = {
  /** The methods the pages' channels call. */
  registry: MethodTable;
  /** Tool jobs and downloads, for the Dock's bar and for Quit. */
  toolJobs(): ToolJob[];
  downloadJobs(): Job[];
  /** Told whenever a job changes. */
  onJobs(listener: () => void): void;
  /** What a finished tool job made, for handing a hotkey's result back. */
  outputsOf(jobId: string): string[];
  /** The launcher's screen's way to its service, once the core has been
   *  started or reached; null where there is no launcher. */
  launcherLink(): LauncherLink | null;
  /** What a page is given for a file the core made playable. */
  played: IpcDeps['played'];
  storage: IpcDeps['storage'];
  /** What lets go of a page's PDFs, and all else it held, when it goes. */
  pdfMethods: PdfIpcDeps['methods'];
  /** Answers a media:// request from the page `page` (null: none). */
  serveMedia(request: Request, page: number | null): Promise<Response>;
  servePdf(request: Request, owner: OwnerKey | null): Promise<Response>;
  /** Starts the core's work, or reaches the core; false when the person
   *  chose to quit rather than try again. */
  start(): Promise<boolean>;
  /** The main window gained focus: what this Mac can do is looked at
   *  again, if it hasn't been for a while. */
  windowFocused(): void;
  /** Asks the core to quit for good (`core.quit`), refused while work is
   *  under way unless `force`; with the core in this process, decided
   *  here, and the app's quit then stops it. */
  quit(force: boolean): Promise<unknown>;
  /** While true, no part of the app starts a core: a quit is under way. */
  holdStarts(on: boolean): void;
  /** Waits, for a limited time, until the process of the core asked to quit
   *  has gone; whether it has. */
  gone(): Promise<boolean>;
  /** What quitting the app does to the core. */
  leave(): Promise<void>;
  /** Settings › Background's way to the core in its own process; null
   *  while it runs in this one. */
  background(): BackgroundCore | null;
  /** The jobs the core has now, asked afresh, to check one it was asked
   *  to show. */
  jobsNow(): Promise<{ tools: ToolJob[]; downloads: Job[] }>;
  /** Told when the core asks for a job to be shown (its notification was
   *  clicked); what it says is checked by whoever listens. */
  onShowJob(listener: (data: unknown) => void): void;
  /** Calls one of the core's methods for the app itself, and not for a
   *  page: on the app's own connection, where there is one. */
  asApp(method: string, params?: unknown): Promise<unknown>;
  /** Told each time the app's own connection to the core is made again,
   *  when the core has forgotten what that connection told it. */
  onBack(listener: () => void): void;
  /** Told what the core says of the colour schemes after each change, as
   *  far as it says it to the app: it tells only the launcher's screen. */
  onSchemes(listener: (data: unknown) => void): void;
  /** Told of each meeting topic's events: how a meeting stands, and each
   *  line of its transcript. */
  onMeeting(listener: (topic: string, data: unknown) => void): void;
  /** Told each recipe run as it moves on (`recipes:run`), where its
   *  results are among it: never handed to a page as it is. */
  onRecipeRun(listener: (view: RecipeRunView) => void): void;
  /** Told how a screen recording stands (`capture:recording`), whoever
   *  started it. */
  onRecording(listener: (data: unknown) => void): void;
  /** Told what the core asks the app to open (`app:open`): what macOS
   *  handed the core, rather than the app. */
  onAppOpen(listener: (data: unknown) => void): void;
  /** Told when the core says it is quitting for good (`core:quitting`). */
  onQuitting(listener: () => void): void;
  /** Told of each capture topic's events: a capture taken, the capture
   *  cards after each change, and a scrolling capture as it grows. */
  onCapture(listener: (topic: string, data: unknown) => void): void;
};

/** The topics the capture cards and the scrolling preview follow. */
const captureTopics: readonly string[] = [
  CAPTURE_TOPIC,
  CARDS_TOPIC,
  SCROLL_TOPIC,
];

/** The topics Record Meeting's window follows. */
const meetingTopics: readonly string[] = [MEETING_TOPIC, MEETING_LINE_TOPIC];

/** The tool jobs' and downloads' topics, which move the Dock's bar. */
const jobTopics: readonly string[] = [
  IPC.jobUpdated,
  IPC.jobRemoved,
  IPC.toolJobUpdated,
  IPC.toolJobRemoved,
];

/** The core in this process: its own objects, called directly. */
function inThisProcess(core: Core): AppCore {
  const { local } = core;
  const schemesListeners: ((data: unknown) => void)[] = [];
  const meetingListeners: ((topic: string, data: unknown) => void)[] = [];
  core.hub.on(({ topic, data }) => {
    if (!meetingTopics.includes(topic)) return;
    for (const listener of meetingListeners) listener(topic, data);
  });
  const recipeListeners: ((view: RecipeRunView) => void)[] = [];
  const captureListeners: ((topic: string, data: unknown) => void)[] = [];
  core.hub.on(({ topic, data }) => {
    if (!captureTopics.includes(topic)) return;
    for (const listener of captureListeners) listener(topic, data);
  });
  core.hub.on(({ topic, data }) => {
    if (topic !== RECIPE_RUN_TOPIC) return;
    for (const listener of recipeListeners) listener(data as RecipeRunView);
  });
  const recordingListeners: ((data: unknown) => void)[] = [];
  core.hub.on(({ topic, data }) => {
    if (topic !== RECORDING_TOPIC) return;
    for (const listener of recordingListeners) listener(data);
  });
  // Only what the main window's page follows reaches it (see ipc/pages.ts).
  core.hub.on(({ topic, data }) => {
    if (Object.hasOwn(PAGE_EVENTS, topic) && PAGE_EVENTS[topic] === 'main') {
      mainWindow?.webContents.send(topic, data);
    }
  });
  return {
    registry: core.registry,
    toolJobs: () => local.tools.list(),
    downloadJobs: () => local.manager.list(),
    onJobs: (listener) =>
      core.hub.on(({ topic }) => {
        if (jobTopics.includes(topic)) listener();
      }),
    outputsOf: (jobId) => local.tools.outputsOf(jobId),
    launcherLink: () =>
      core.launcher
        ? localLink(core.launcher, (topic, data) => {
            if (topic !== SCHEMES_TOPIC) return;
            for (const listener of schemesListeners) listener(data);
          })
        : null,
    // The core's player serves what it made playable, under the URL it
    // gave; the page is never given the file's path.
    played: (_page, answer) => checkPrepared(answer).source,
    storage: local.storage,
    pdfMethods: {
      dropOwner: (owner) => core.forgetOwner(owner),
      forgetConnection: (connection) => core.forgetConnection(connection),
    },
    serveMedia: (request) => local.player.handle(request),
    servePdf: async (request, owner) =>
      request.url.startsWith(appLookBase)
        ? local.pdfLooks.serve(request, owner)
        : local.pdfPictures.serve(request, owner),
    start: async () => {
      // The core's own work starts: downloads, installs left unfinished,
      // the Mac's answer.
      core.start();
      return true;
    },
    windowFocused: () => local.macCapabilities.refreshIfStale(),
    // Quitting the app stops the core's work, so the app decides as the
    // core would, from the jobs it has.
    quit: async (force) =>
      quitAnswerHere(local.tools.list(), local.manager.list(), force),
    // There is no process of the core's to start, or to go.
    holdStarts: () => {},
    gone: async () => true,
    leave: () => core.shutdown(),
    background: () => null,
    jobsNow: async () => ({
      tools: local.tools.list(),
      downloads: local.manager.list(),
    }),
    // The core in this process posts its notifications itself, and never
    // asks the app to show a job.
    onShowJob: () => {},
    // As the app, for no page of its own: no window has the number 0.
    asApp: (method, params) =>
      callForPage(core.registry, { id: 0 }, method, params),
    // There is no connection to lose.
    onBack: () => {},
    onSchemes: (listener) => schemesListeners.push(listener),
    onMeeting: (listener) => meetingListeners.push(listener),
    onRecipeRun: (listener) => recipeListeners.push(listener),
    onRecording: (listener) => recordingListeners.push(listener),
    // macOS asks this process itself to open things, and it is the only
    // one: there is no core of its own to quit.
    onAppOpen: () => {},
    onQuitting: () => {},
    onCapture: (listener) => captureListeners.push(listener),
  };
}

/**
 * The core over its socket: each page's calls go on a connection of its
 * own, and a copy of the core's lists (see core/mirror.ts) is what the Dock
 * and Quit read. A file the core makes playable is served by the app (see
 * media/served.ts), and bytes go to and from the core in pieces (see
 * ipc/pieces.ts).
 */
function overSocket(): AppCore {
  const log = (line: string) => console.error(`[core] ${line}`);
  const schema: unknown = JSON.parse(
    readFileSync(path.join(builtCore, CORE_API_FILE), 'utf8'),
  );
  const api = apiOf(schema);
  const uid = process.getuid?.() ?? -1;
  const file = coreSocketPath(userData, tmpdir(), uid);
  // The app's one way to start a core, whichever part of it finds none:
  // not while one is starting (its lock says so), nor twice at once.
  const startOne = coreStarter({
    start: () =>
      startCore({
        execPath: process.execPath,
        args: coreArgs(app.isPackaged, app.getAppPath()),
        log,
      }),
    starting: () =>
      file
        ? coreStarting(path.join(path.dirname(file), LOCK_FILE))
        : Promise.resolve(false),
    held: () => startsHeld || left || leaving.quitting,
    log,
  });
  // A packaged app tells its proof only to a core whose signature it has
  // checked; one run from a checkout has no signature to check.
  let serverCheck: Promise<
    (socket: Socket) => boolean | Promise<boolean>
  > | null = null;
  const verifyServer = async (socket: Socket) => {
    serverCheck ??= app.isPackaged
      ? packagedServerCheck(
          loadPeerAddon(
            path.join(builtCore, 'native', 'peer_identity.node'),
            createRequire(__filename),
          ),
          uid,
        )
      : Promise.resolve(developmentServerCheck);
    return (await serverCheck)(socket);
  };
  // The app's own connection is let in, or it isn't: a core that keeps
  // turning it away (one left running from a copy of Offlane since
  // replaced) would leave the app waiting for ever, so it quits instead.
  const admission = new Admission({
    gaveUp: (line) => {
      log(line);
      app.quit();
    },
  });
  const startIt = () =>
    void startOne().catch((error: unknown) => {
      log(`The core couldn't be started: ${String(error)}`);
    });
  const reach = (
    own?: Admission,
    start: (() => void) | null = startIt,
    withinMs?: number,
  ): Promise<CoreClient> =>
    file
      ? reachCore({
          file,
          uid,
          packaged: app.isPackaged,
          version: app.getVersion(),
          start,
          withinMs,
          verifyServer,
          appSecret: () =>
            readAppSecret(
              path.join(userData, APP_SECRET_FILE),
              async (sealed) =>
                (await safeStorage.decryptStringAsync(sealed)).result,
              undefined,
              // Which step gave no secret, so a hello the core then turns
              // away explains itself in what the app writes.
              (why) => log(`The app's secret couldn't be had (${why}).`),
            ),
          log,
          admission: own,
        })
      : Promise.reject(new CoreUnreachable('folder'));
  const reachOwn = () => reach(admission);
  const pages = socketMethods({ api, open: () => reach(), log });
  // A recording's pieces, a GIF's bytes and a preview's go in pieces the
  // socket takes.
  const pageMethods = inPieces(pages);
  // The files the core made playable, each served to the page it was
  // made playable for.
  const served = new ServedMedia();

  let client: LastingClient | null = null;
  let life: CoreLife | null = null;
  let mirror: CoreMirror | null = null;
  let screen: LauncherLink | null = null;
  let left = false;
  /** A quit is being asked about, or under way. */
  let startsHeld = false;
  // Quit Offlane's way to the core, which may still be starting: asked on
  // the app's own connection, or on one made for it, never starting a core.
  const quitter = new CoreQuitter({
    joined: () => (client?.state === 'connected' ? client : null),
    reach: (withinMs) => reach(undefined, null, withinMs),
    running: () =>
      file
        ? coreStarting(path.join(path.dirname(file), LOCK_FILE))
        : Promise.resolve(false),
    alive: processAlive,
    launchdStartedAt: launchdStartedCoreAt,
    log,
  });
  const jobListeners: (() => void)[] = [];
  const showListeners: ((data: unknown) => void)[] = [];
  const backListeners: (() => void)[] = [];
  const schemesListeners: ((data: unknown) => void)[] = [];
  const meetingListeners: ((topic: string, data: unknown) => void)[] = [];
  const recipeListeners: ((view: RecipeRunView) => void)[] = [];
  const recordingListeners: ((data: unknown) => void)[] = [];
  const openListeners: ((data: unknown) => void)[] = [];
  const quittingListeners: (() => void)[] = [];
  const captureListeners: ((topic: string, data: unknown) => void)[] = [];

  return {
    registry: pageMethods,
    toolJobs: () => mirror?.tools.list() ?? [],
    downloadJobs: () => mirror?.downloads.list() ?? [],
    onJobs: (listener) => jobListeners.push(listener),
    // As the core's queue says it: only a finished job's.
    outputsOf: (jobId) => {
      const job = mirror?.tools.get(jobId);
      return job?.status === 'done' ? job.outputs : [];
    },
    launcherLink: () => screen,
    played: (page, answer) => served.keep(page.id, answer),
    // Only what the window holds is cleared here; the core's own items go
    // to its method.
    storage: {
      clear: async (id: StorageItemId) => {
        if (Object.hasOwn(appStorage, id)) {
          await appStorage[id as keyof typeof appStorage]();
        }
      },
      // Erase All: the core, its data cleared, starts again empty, so
      // nothing it held in memory outlives what was erased. Its jobs stop.
      erased: async () => {
        await client?.call('core.restart', { force: true });
      },
    },
    // A page's connection closes as it goes or loads afresh, and the core
    // lets go of all it held, and the files it was given to play are no
    // longer served; there is no connection of the app's own to forget.
    pdfMethods: {
      dropOwner: (owner) => {
        const page = localPage(owner);
        if (page !== null) served.forgetPage(page);
        pages.forgetOwner(owner);
      },
      forgetConnection: () => {},
    },
    serveMedia: (request, page) => served.handle(request, page),
    // A PDF's pictures are drawn by the core and sent as bytes, on the
    // connection of the page that opened it.
    servePdf: socketPdfPictures(pages),
    async start() {
      const reached = await reachCoreOrAsk(
        reach,
        async (words) => {
          const { response } = await dialog.showMessageBox({
            type: 'warning',
            ...words,
          });
          return response === words.defaultId ? 'retry' : 'quit';
        },
        path.join(app.getPath('logs'), CORE_LOG_FILE),
        admission,
      );
      if (!reached) return false;
      if (left) {
        reached.close();
        return false;
      }
      // The app's own connection, made anew whenever the core's client
      // gives up, so what follows it never has to; and, while the core is
      // away, the pages told so and a core started if it stays away.
      const lasting = new LastingClient(reached, { reach: reachOwn, log });
      client = lasting;
      lasting.on('state', (state) => {
        if (state !== 'connected') return;
        for (const listener of backListeners) listener();
      });
      life = new CoreLife({
        client: lasting,
        start: startOne,
        carried: carriedVersion(schema),
        show: showCoreAway,
        log,
      });
      life.start();
      mirror = new CoreMirror(lasting, { log });
      mirror.onChange((part) => {
        if (part !== 'tools' && part !== 'downloads') return;
        for (const listener of jobListeners) listener();
      });
      void mirror.start().catch((error: unknown) => {
        log(`The core's state couldn't be followed: ${String(error)}`);
      });
      // What the main window's page follows reaches it under the channel
      // names it has always listened on.
      forwardEvents(lasting, pageTopics(api, 'main'), (topic, data) =>
        mainWindow?.webContents.send(topic, data),
      ).catch((error: unknown) => {
        log(`The core's events couldn't be followed: ${String(error)}`);
      });
      // A notification of the core's was clicked: it asks the app, on the
      // app's own connection, to show the job.
      if (api.topics.has(APP_SHOW_TOPIC)) {
        forwardEvents(lasting, [APP_SHOW_TOPIC as Topic], (_topic, data) => {
          for (const listener of showListeners) listener(data);
        }).catch((error: unknown) => {
          log(
            `The core's requests to show a job couldn't be followed: ${String(error)}`,
          );
        });
      }
      // What macOS handed the core rather than the app: Offlane opened
      // again, a link or files. The core holds them until the app follows.
      if (api.topics.has(APP_OPEN_TOPIC)) {
        forwardEvents(lasting, [APP_OPEN_TOPIC as Topic], (_topic, data) => {
          for (const listener of openListeners) listener(data);
        }).catch((error: unknown) => {
          log(
            `What the core passes on to open couldn't be followed: ${String(error)}`,
          );
        });
      }
      // The core quitting for good, whoever asked: the app goes too.
      if (api.topics.has(CORE_QUITTING_TOPIC)) {
        forwardEvents(lasting, [CORE_QUITTING_TOPIC as Topic], () => {
          for (const listener of quittingListeners) listener();
        }).catch((error: unknown) => {
          log(`The core's quitting couldn't be followed: ${String(error)}`);
        });
      }
      // The colour schemes, after each change: the core tells them to the
      // launcher's screen, which is this connection while it is the app's.
      if (api.topics.has(SCHEMES_TOPIC)) {
        forwardEvents(lasting, [SCHEMES_TOPIC as Topic], (_topic, data) => {
          for (const listener of schemesListeners) listener(data);
        }).catch((error: unknown) => {
          log(`The colour schemes couldn't be followed: ${String(error)}`);
        });
      }
      // How a meeting stands, and its transcript's lines, for Record
      // Meeting's window: the core tells them on the app's own connection.
      const meetingHeard = meetingTopics.filter((topic) =>
        api.topics.has(topic),
      ) as Topic[];
      if (meetingHeard.length > 0) {
        forwardEvents(lasting, meetingHeard, (topic, data) => {
          for (const listener of meetingListeners) listener(topic, data);
        }).catch((error: unknown) => {
          log(`The meeting couldn't be followed: ${String(error)}`);
        });
      }
      // Each recipe run as it moves on, on the app's own connection: main
      // hands the page what it may see of it (see recipes.ts).
      if (api.topics.has(RECIPE_RUN_TOPIC)) {
        forwardEvents(lasting, [RECIPE_RUN_TOPIC as Topic], (_topic, data) => {
          for (const listener of recipeListeners) {
            listener(data as RecipeRunView);
          }
        }).catch((error: unknown) => {
          log(`Recipe runs couldn't be followed: ${String(error)}`);
        });
      }
      // Captures taken, the capture cards and scrolling captures as they
      // grow, on the app's own connection: main draws them (see capture/).
      const captureHeard = captureTopics.filter((topic) =>
        api.topics.has(topic),
      ) as Topic[];
      if (captureHeard.length > 0) {
        forwardEvents(lasting, captureHeard, (topic, data) => {
          for (const listener of captureListeners) listener(topic, data);
        }).catch((error: unknown) => {
          log(`Captures couldn't be followed: ${String(error)}`);
        });
      }
      // How a screen recording stands, for its bar and Record Screen.
      if (api.topics.has(RECORDING_TOPIC)) {
        forwardEvents(lasting, [RECORDING_TOPIC as Topic], (_topic, data) => {
          for (const listener of recordingListeners) listener(data);
        }).catch((error: unknown) => {
          log(`The screen recording couldn't be followed: ${String(error)}`);
        });
      }
      // The launcher's screen is the core's launcher's, on the app's own
      // connection: what the core tells it and asks of it comes there.
      if (process.platform === 'darwin') {
        screen = connectedScreen({
          client: lasting,
          topics: launcherTopicNames.filter((topic) => api.topics.has(topic)),
          pageTopics: pageTopics(api, 'launcher'),
          log,
        });
      }
      return true;
    },
    windowFocused: () => mirror?.windowFocused(),
    quit: (force) =>
      left
        ? Promise.reject(new Error('The app has let go of the core.'))
        : quitter.ask(force),
    holdStarts: (on) => {
      startsHeld = on;
    },
    gone: () => quitter.gone(),
    // Only the app's connections close: the core and its work carry on.
    // Never the core's stop: quitting the app is one client going.
    leave: async () => {
      left = true;
      life?.stop();
      mirror?.stop();
      pages.closeAll();
      client?.close();
    },
    background: () => {
      const lasting = client;
      if (!lasting || left) return null;
      return {
        call: (method, params) => lasting.call(method, params),
        installs: () =>
          installLines(
            mirror?.toolkits() ?? [],
            mirror?.engineDownloads()?.downloads ?? {},
          ),
      };
    },
    jobsNow: async () => {
      if (!client) return { tools: [], downloads: [] };
      const [tools, downloads] = await Promise.all([
        client.call('jobs.list') as Promise<ToolJob[]>,
        client.call('dl.list', {}) as Promise<Job[]>,
      ]);
      return {
        tools: Array.isArray(tools) ? tools : [],
        downloads: Array.isArray(downloads) ? downloads : [],
      };
    },
    onShowJob: (listener) => showListeners.push(listener),
    asApp: (method, params) => {
      // The app is going: its connection closes, and the core forgets
      // what it was told on it, so there is nothing left to say.
      if (left) return Promise.resolve(null);
      const lasting = client;
      if (!lasting) {
        return Promise.reject(new Error('The core isn’t reached.'));
      }
      return lasting.call(method, params);
    },
    onBack: (listener) => backListeners.push(listener),
    onSchemes: (listener) => schemesListeners.push(listener),
    onMeeting: (listener) => meetingListeners.push(listener),
    onRecipeRun: (listener) => recipeListeners.push(listener),
    onRecording: (listener) => recordingListeners.push(listener),
    onAppOpen: (listener) => openListeners.push(listener),
    onQuitting: (listener) => quittingListeners.push(listener),
    onCapture: (listener) => captureListeners.push(listener),
  };
}

const work: AppCore = core ? inThisProcess(core) : overSocket();

// What the app itself tells the core for anonymous usage data, which the
// core keeps only if the person turned sharing on: that the app started,
// that its window came forward, and whether the window is focused.
const usage = usageTeller({
  call: (method, params) => work.asApp(method, params),
  log: (line) => console.error(`[usage] ${line}`),
});
work.onBack(() => usage.connected());
// What the core says of the colour schemes is what the launcher is drawn
// by; and a core reached again is asked afresh, in case they changed while
// it was away, and given any schemes of the app's that are still to move.
work.onSchemes((data) => schemes.heard(data));
work.onBack(() => void schemes.refresh());

// A packaged build has no server, and a page loaded from file:// cannot put its
// routes in the URL (they would be other files) or come back to one on reload.
// So it is served over app:// instead, from the renderer build, with every
// path that is not a file answered by the page, as the dev server does.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
  // Finished downloads for the in-app player (see ./player.ts); stream lets
  // <video> buffer and seek.
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, stream: true },
  },
  // Pictures of the pages of open PDFs (see ./pdf/pictures.ts).
  { scheme: 'pdf', privileges: { standard: true, secure: true } },
]);

const rendererDir = path.join(__dirname, '..', 'renderer');

async function serveRenderer(request: Request) {
  const file = path.join(
    rendererDir,
    decodeURIComponent(new URL(request.url).pathname),
  );
  const isFile =
    file.startsWith(rendererDir + path.sep) &&
    !!statSync(file, { throwIfNoEntry: false })?.isFile();
  const served = isFile
    ? file
    : path.join(rendererDir, 'main_window', 'index.html');
  const response = await net.fetch(pathToFileURL(served).toString());
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', contentSecurityPolicy);
  return new Response(response.body, { status: response.status, headers });
}

// The page's address: the dev server's, or app:// when built (Forge's entry
// is then a file:// one). Routes go after it, without the index.html.
const pageUrl = MAIN_WINDOW_WEBPACK_ENTRY.startsWith('file:')
  ? 'app://bundle/main_window/'
  : MAIN_WINDOW_WEBPACK_ENTRY.replace(/index\.html$/, '');
// What every URL the page has starts with: Home's is just this, and the other
// routes go after it with a slash.
const pageOrigin = pageUrl.replace(/\/$/, '');

// Every message a page sends main is registered through this: each channel
// answers only the page ipc/pages.ts gives it, the main window's or the
// launcher's, as each page's preload alone offers it.
const pageIpc = pageGuard(ipcMain, {
  main: pageOrigin,
  launcher: launcherOrigin(),
  pad: padOrigin(),
});

// While the core is away, each page is told so on its own channel: the
// main window shows it and holds its runs, the launcher dims its rows. A
// page that loads (or loads afresh) while it is away is told as it does.
let coreAway: CoreAway = null;
/** Told each time the core goes away. */
const awayListeners: (() => void)[] = [];
function tellCoreAway(contents: Electron.WebContents): void {
  if (contents.isDestroyed()) return;
  const page = pageAt(contents.getURL(), {
    main: pageOrigin,
    launcher: launcherOrigin(),
    pad: padOrigin(),
  });
  // Pad's page says what failed as it fails, so isn't told.
  if (page && page !== 'pad') contents.send(CORE_STATE_IPC[page], coreAway);
}
function showCoreAway(away: CoreAway): void {
  coreAway = away;
  if (away !== null) for (const listener of awayListeners) listener();
  for (const contents of webContents.getAllWebContents()) {
    tellCoreAway(contents);
  }
}
app.on('web-contents-created', (_event, contents) => {
  contents.on('did-finish-load', () => {
    if (coreAway !== null) tellCoreAway(contents);
  });
});

// The app's native look follows macOS: the main window's menus, message
// boxes, open and save panels and its sidebar material are dark in Dark
// Mode. The launcher's windows, and the windows that are light only, are
// each given an appearance of their own (see setWindowAppearance). A build
// of the native part that can't do that keeps the app light, as it was, so
// a launcher in a light colour scheme stays light; the main window's page
// then follows macOS by itself, over a material that stays light.
const nativeFollowsMac = canSetAppearance();
nativeTheme.themeSource = nativeFollowsMac ? 'system' : 'light';

// The look macOS is in, asked by the main window's page as it loads, before
// it draws. It is not checked by the page guard, which drops what it
// refuses and would leave the page waiting; so it checks the sender the same
// way itself, and answers a page that isn't the main window with nothing.
ipcMain.on(APP_LOOK_IPC.now, (event) => {
  event.returnValue = isUnder(event.senderFrame?.url ?? '', pageOrigin)
    ? appLook.now()
    : null;
});

/**
 * Tests can run the app out of sight: no window on screen and no Dock
 * icon, the page still drawing and running at full speed so they can drive
 * it. Development builds only, when OFFLANE_HIDDEN is 1.
 */
const hidden = !app.isPackaged && process.env.OFFLANE_HIDDEN === '1';

/** The main window opened or came forward, and by which way. Never in a
 *  hidden run, where no window is on screen. */
const windowShown = (via: Parameters<typeof usage.windowShown>[0]): void => {
  if (!hidden) usage.windowShown(via);
};

/**
 * Media permissions: our page may use the microphone (Record Audio) and
 * nothing else, never the camera; and on macOS only once the person has
 * let Offlane use it, asked the first time. Every other permission keeps
 * Electron's default.
 */
function allowMicrophoneOnly() {
  session.defaultSession.setPermissionRequestHandler(
    (_contents, permission, callback, details) => {
      if (permission !== 'media') return callback(true);
      const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
      if (
        !details.requestingUrl.startsWith(pageOrigin) ||
        types.length === 0 ||
        types.some((type) => type !== 'audio')
      ) {
        return callback(false);
      }
      if (
        process.platform !== 'darwin' ||
        systemPreferences.getMediaAccessStatus('microphone') === 'granted'
      ) {
        return callback(true);
      }
      systemPreferences
        .askForMediaAccess('microphone')
        .then(callback, () => callback(false));
    },
  );
}

/**
 * Record Audio's System Audio and Both, and Record Meeting: the Mac's own
 * sound, given only to the main window's page or Record Meeting's window,
 * asking at a click (see media/systemAudio.ts).
 * Anything else that asks for the screen is refused.
 */
function allowSystemAudioOnly() {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const answer = systemAudioAnswer(request, {
      origin: pageOrigin,
      frames: [
        mainWindow?.webContents.mainFrame ?? null,
        meetingWindow.frame(),
      ],
      macos: process.getSystemVersion(),
    });
    try {
      callback(answer);
    } catch {
      // The frame went (the window closed) while it asked: nothing to give.
    }
  });
}

// The folder's screens' moments, written only when the app was started with
// OFFLANE_TRACE=folder. Otherwise the page has no way to send them and none
// is listened for.
if (folderTraceOn(process.env)) {
  pageIpc.on(FOLDER_TRACE_IPC.report, (_event, entry: unknown) => {
    const line = folderTraceLine(entry, Date.now());
    if (line !== null) console.log(line);
  });
}

/** Whether a tool's canvas is on screen, so Cmd +, − and 0 go to it. */
let canvasShown = false;
pageIpc.on(APP_IPC.canvasShown, (_event, shown: unknown) => {
  canvasShown = shown === true;
});

/** What the main window's page has yet to save to History, which closing
 *  the window and quitting wait for. */
const pageSaves = new PageSaves(() => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(APP_IPC.saveNow);
  }
});
pageIpc.on(APP_IPC.saving, (_event, saving: unknown) => {
  pageSaves.set(saving === true);
});

/** Whether ⌘Q put the app's windows away, and with them the Dock icon,
 *  until a window opens again. */
let windowsPutAway = false;

/** Whether the Dock icon is to go once the launcher in use is let go of. */
let dockWaits = false;

/** Whether the main window closes once its page has saved (see pageSaves). */
let closeWaits = false;

/** The main window is wanted again: a close still waiting is called off,
 *  so what is opened in it doesn't go with it. */
const keepWindow = (): void => {
  if (!closeWaits) return;
  closeWaits = false;
  windowsPutAway = false;
  updateDock();
};

/** The main window, if it is open, for opening something in it. */
const wantedWindow = (): BrowserWindow | null => {
  keepWindow();
  return mainWindow;
};

/**
 * The Dock icon is the window's: without one the app has none, and only the
 * launcher and the menu bar icon run. A window closed some other way keeps
 * it when the launcher couldn't be opened (turned off, or its hotkey
 * taken); ⌘Q takes it away always, as Offlane can be opened again from the
 * Finder, Spotlight or the menu bar icon. A launcher in use keeps it until
 * it closes (see dockIcon.ts).
 */
const updateDock = (): void => {
  if (process.platform !== 'darwin' || hidden || leaving.quitting) return;
  const does = dockDoes({
    window: mainWindow !== null,
    putAway: windowsPutAway,
    reachable: launcher?.reachable() ?? false,
    launcherInUse: launcher?.inUse() ?? false,
  });
  dockWaits = does === 'wait';
  if (does === 'hide') {
    app.dock?.hide();
  } else if (does === 'show' && !app.dock?.isVisible()) {
    void app.dock?.show().then(() => {
      // macOS goes back to the app's own icon.
      if (devIcon) app.dock?.setIcon(devIcon);
    });
  }
};

/** How long a start in the background waits for the launcher to join the
 *  core before opening the window instead. */
const LAUNCHER_JOIN_MS = 2000;

const later = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A dialog of the app's over the main window if there is one, else on
 *  its own. */
const showAppDialog = (options: Electron.MessageBoxOptions) => {
  const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  return window
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options);
};

/** Asks before Quit Offlane stops work under way; true to quit. */
const confirmQuit = async (words: QuitWords): Promise<boolean> =>
  quitChosen((await showAppDialog({ type: 'warning', ...words })).response);

/**
 * Quit Offlane: from the app menu, the menu bar icon's menu and Settings ›
 * Background's Stop. It ends the core, the native launcher if it is the one
 * in use, and the app; while jobs or downloads are under way, it asks
 * first. Not for a restart of the app in development (SIGTERM), shutting
 * down or logging out, which quit only the app, as they always have.
 */
const quitFlow = new QuitFlow({
  // The page saves what it has yet to while the core is still there.
  ask: async (force) => {
    await pageSaves.settled();
    return work.quit(force);
  },
  holdStarts: (on) => work.holdStarts(on),
  confirm: confirmQuit,
  // With the core in this process, the app's quit stops it (see
  // leaving.ts); over the socket, the app lets go of it at once.
  leave: () => (core ? Promise.resolve() : work.leave()),
  quitLauncher: async () => {
    // One the app is opening as it starts is let open first, as one that
    // isn't there yet can't be quit.
    await launcherOpening;
    // Whichever is in use: just after opening, the app hasn't yet looked
    // for one that runs already. Nothing is done where none does.
    await nativeLauncher?.quit();
  },
  quitApp: () => app.quit(),
  coreGone: () => work.gone(),
  reopenLauncher: async () => {
    if (launcherInUse === 'native' && nativeLauncher) {
      await nativeLauncher.open();
    }
  },
  readyForUpdate: () => leaving.forUpdate(),
  log: (line) => console.error(`[quit] ${line}`),
});

/** Quit Offlane, chosen in a menu: at any moment, also as Offlane starts. */
const quitOfflane = (): void =>
  void quitFlow.choose().catch((error: unknown) => {
    console.error('[quit] Quit Offlane failed:', error);
  });

// The core quitting for good, as the native launcher's Quit Offlane asks,
// say: the app goes too, without asking.
work.onQuitting(() => quitFlow.coreQuitting());

/** Whether the app has started far enough to show its window when Offlane
 *  is opened again; until then, that it was is kept. */
let openReady = false;
let reopenWaiting = false;

/** Offlane was opened again, from the Finder, Spotlight or the Dock: the
 *  main window and the Dock icon show. */
const reopenWindow = (): void => {
  reopenWaiting = false;
  void showMainWindow('start').catch((error: unknown) => {
    console.error('[open] the window couldn’t be shown:', error);
  });
};

/** Pages the core passed on before the app could open them, kept until it
 *  can; a few at most, as the core keeps. */
const pagesWaiting: OpenRequest[] = [];
const PAGES_WAITING_MAX = 32;

/** A page of the main window the native launcher opened, passed on by the
 *  core: opened as a page picked in the app's own launcher is. */
const openLauncherPage = (request: OpenRequest): void => {
  const opening = launcher
    ? launcher.openPage(request)
    : openPage(
        { ...request, via: 'launcher' },
        {
          hidePanel: async () => {},
          getMainWindow: wantedWindow,
          createMainWindow: createWindow,
          shown: () => windowShown('launcher'),
        },
      );
  opening.catch((error: unknown) => {
    console.error('[open] the page couldn’t be opened:', error);
  });
};

// What macOS handed the core rather than the app, passed on: each goes
// where it would have, had macOS handed it to the app. Followed from the
// start, as the core passes on what it held as soon as the app follows;
// links, files and pages wait for the app to be ready, as they would anyway.
work.onAppOpen((data) => {
  if (hidden || leaving.quitting) return;
  const taken = followAppOpen(data, {
    reopen: () => {
      if (openReady) reopenWindow();
      else reopenWaiting = true;
    },
    link: (url) => deepLinks.add(url),
    files: (files) => {
      for (const file of files) openedFiles.add(file);
    },
    page: (request) => {
      if (openReady) openLauncherPage(request);
      else if (pagesWaiting.length < PAGES_WAITING_MAX) {
        pagesWaiting.push(request);
      }
    },
  });
  if (!taken) console.warn('[open] the core asked for something unknown');
});

/** ⌘Q, and ⌘W with nothing left to close. Pressed in the launcher's panel,
 *  nothing happens. */
const closeWindows = (): void => {
  if (commandQ({ inLauncher: launcher?.focused() ?? false }) === 'nothing') {
    return;
  }
  putWindowsAway();
};

/** The app's windows close and its Dock icon goes: ⌘Q, and Quit in the
 *  Dock's menu. The app, the launcher, the core and any work under way carry
 *  on. */
const putWindowsAway = (): void => {
  windowsPutAway = true;
  mainWindow?.close();
  pad.hide();
  // The Activity Board, Disk Tidy and Record Meeting are the app's windows
  // too, and go with it; a meeting is ended and kept as its window closes.
  activityBoard.close();
  diskTidy.close();
  meetingWindow.close();
  updateDock();
};

const createWindow = (): void => {
  // In development (`npm start`) the window opens maximized, filling the
  // screen the pointer is on: created at that size, so it doesn't open small
  // and then grow. A packaged app, and tests' hidden window, open at the
  // fixed size.
  const fill = !app.isPackaged && !hidden;
  const bounds = fill
    ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    : { width: 1220, height: 800 };

  // Create the browser window.
  mainWindow = new BrowserWindow({
    ...bounds,
    minHeight: 560,
    minWidth: 940,
    // The page has no <title>, so this name stays: Window menu, Mission
    // Control, the Windows taskbar. "Offlane (unofficial build)" unless
    // this is an official build (see offlane-core/shared/brand.ts).
    title: displayName,
    titleBarStyle: 'hiddenInset',
    // macOS takes the Dock icon from the app instead (set when ready).
    ...(devIcon && process.platform !== 'darwin' && { icon: devIcon }),
    // Centres the 14px lights in the 40px tab bar, level with the tabs.
    trafficLightPosition: { x: 20, y: 13 },
    // The sidebar's translucent, blurred material, as in Finder: macOS draws
    // it behind the whole window, and it shows wherever the page leaves its
    // background transparent, which only the sidebar does. Elsewhere there
    // is no such material, so the page paints the sidebar itself.
    ...(process.platform === 'darwin' && {
      vibrancy: 'sidebar' as const,
      visualEffectState: 'followWindow' as const,
      backgroundColor: '#00000000',
    }),
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Hidden, it keeps its timers and animation frames running.
      ...(hidden && { backgroundThrottling: false }),
      // The look macOS is in, so the page's first frame is drawn in it.
      // And whether the window's material follows it too.
      additionalArguments: [
        appLookArg(appLook.now()),
        materialArg(nativeFollowsMac),
      ],
    },
    frame: false,
    ...(hidden && { show: false, paintWhenInitiallyHidden: true }),
  });
  const window = mainWindow;
  logWindowLife(window, 'main');
  recoverPage(window, { label: 'window' });
  windowsPutAway = false;
  updateDock();
  if (fill) window.maximize();

  // Cmd+W (Ctrl+W elsewhere) belongs to the page, which closes a tab or, with
  // only the pinned Home tab left, the app; so do Cmd+H, which shows Home,
  // and Cmd+, which shows Settings.
  // Without this the menu's Close Window shortcut would take the key first.
  // The app menu has no Hide items: ⌘Tab covers them.
  const pageKeys = ['KeyW', 'KeyH', 'Comma'];
  // Cmd +, − and 0 are the page's too while a tool's canvas is on screen,
  // which zooms with them; on any other page the View menu zooms the app.
  const zoomKeys = ['+', '=', '-', '_', '0'];
  const zoomCodes = [
    'Equal',
    'Minus',
    'Digit0',
    'NumpadAdd',
    'NumpadSubtract',
    'Numpad0',
  ];
  // A reload starts with no canvas until the page says it shows one.
  window.webContents.on('did-start-loading', () => {
    canvasShown = false;
  });
  followPage(window.webContents, pageSaves);
  // A page loaded again has forgotten the look it was told.
  window.webContents.on('did-finish-load', () => {
    appLook.pageLoaded();
    tellAccent();
  });
  window.webContents.on('before-input-event', (_event, input) => {
    const modifier = process.platform === 'darwin' ? input.meta : input.control;
    const zoomKey =
      canvasShown &&
      (zoomKeys.includes(input.key) || zoomCodes.includes(input.code));
    window.webContents.setIgnoreMenuShortcuts(
      modifier &&
        !input.alt &&
        ((!input.shift && pageKeys.includes(input.code)) || zoomKey),
    );
  });

  // The page never navigates away from the app; web links open in the
  // user's browser instead.
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(pageOrigin)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    // Web links open in the browser, and email links (About) in the mail app.
    if (/^(https?:\/\/|mailto:)/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
      pageSaves.set(false);
    }
    // A window that is gone no longer has the person's attention.
    usage.focus(false);
    updateDock();
  });
  // While the window is focused the person is using Offlane, which is the
  // time the core counts.
  window.on('focus', () => usage.focus(true));
  window.on('blur', () => usage.focus(false));
  // Shown, or new: the Dock's bar is set on it as things stand.
  window.on('show', () => dockProgress.windowShown());
  window.on('close', (event) => {
    // Quitting has waited already; held now, the quit would be called off.
    const closeAgain = () => {
      if (closeWaits && !window.isDestroyed()) window.close();
    };
    if (!leaving.quitting && pageSaves.hold(event, closeAgain)) {
      closeWaits = true;
      return;
    }
    closeWaits = false;
    dockProgress.windowClosing();
  });
  window.once('ready-to-show', () => dockProgress.windowShown());

  window.loadURL(pageUrl);
};

// The work under way, as a bar on the Dock icon, which only the main
// window has (macOS).
const dockProgress = new DockProgress(() =>
  process.platform === 'darwin' ? mainWindow : null,
);
const updateDockProgress = () =>
  dockProgress.update(underWay(work.toolJobs(), work.downloadJobs()));

// The Dock's bar follows every job's progress.
work.onJobs(updateDockProgress);

// The one table of methods the main window's page and the launcher's both
// call, each limited to its own channels: the core's, in this process or
// over its socket.
const { registry } = work;

// The save folder changed, in Preferences or the Offlane Folder pane: the
// main window's page is told the new one as words, so Preferences shows
// it at once whichever of the two changed it.
const saveFolderChanged = (words: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(APP_IPC.saveFolderChanged, words);
  }
};

const mainIpc = registerIpc({
  ipcMain: pageIpc,
  registry,
  played: work.played,
  storage: work.storage,
  appOrigin: pageOrigin,
  getMainWindow: () => mainWindow,
  saveFolderChanged,
});
// What tools' pages are told of this Mac; Settings open from a fixed list.
registerMacIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  appOrigin: pageOrigin,
  openExternal: (url) => shell.openExternal(url),
});
// The engines each tool offers, for its Engine option.
registerEngineIpc({ ipcHandle: mainIpc.ipcHandle });
// Saved signatures, for signing PDFs.
registerSignaturesIpc({
  ipcHandle: mainIpc.ipcHandle,
  handleFrom: screenHandlers({ ipcMain: pageIpc, appOrigin: pageOrigin })
    .handleFrom,
  registry,
});

// Pad: a small window of pages, kept above other windows while it shows.
// Its pages are the core's; the window, and where it was, are the app's.
const pad = createPadWindow({
  placeFile: path.join(userData, PAD_PLACE_FILE),
  isQuitting: () => leaving.quitting,
  otherWindowShown: () => !!mainWindow?.isVisible(),
});
registerPadIpc({
  ipcMain: pageIpc,
  registry,
  padOrigin: padOrigin(),
  hide: () => pad.hide(),
  openExternal: (url) => shell.openExternal(url),
});

// Settings › Launcher's colour schemes, and what the launcher's page is
// drawn by. The dialogs are shown here, and the files they name are read
// and written here: a page only ever names a scheme.
registerSchemesIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  launcherOrigin: launcherOrigin(),
  schemes,
  chooseSave: async (name) => {
    const options: Electron.SaveDialogOptions = {
      title: 'Export Colour Scheme',
      buttonLabel: 'Export',
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const picked = mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options);
    return picked.canceled || !picked.filePath ? null : picked.filePath;
  },
  chooseOpen: async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Import Colour Scheme',
      buttonLabel: 'Import',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    };
    const picked = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  readText: readTextUpTo,
  writeText: (file, text) => writeFileSync(file, text, { mode: 0o644 }),
  copy: (text) => clipboard.writeText(text),
  tell: (page, channel, data) => {
    const origin = page === 'main' ? pageOrigin : launcherOrigin();
    for (const contents of webContents.getAllWebContents()) {
      if (contents.isDestroyed() || !isUnder(contents.getURL(), origin)) {
        continue;
      }
      contents.send(channel, data);
    }
  },
});

// Settings › Connected Apps: the AI apps the person lets use Offlane. The
// folder dialog is shown here; what a page picked is let go of as it goes.
const connectedApps = registerConnectedAppsIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  registry,
  home: app.getPath('home'),
  chooseFolder: async (page) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a Folder',
      buttonLabel: 'Choose',
      properties: ['openDirectory'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  program: () =>
    bridgeProgram({
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      exists: (file) =>
        statSync(file, { throwIfNoEntry: false })?.isFile() ?? false,
    }),
  clipboard: electronFiles,
});
app.on('web-contents-created', (_event, contents) => {
  const page = contents.id;
  contents.once('destroyed', () => connectedApps.forgetPage(page));
});

// Settings › Background: the core in its own process, what it is doing,
// Stop and Restart. Stop is Quit Offlane: asked first while work is under
// way, then the core, the launcher and the app all go.
registerBackgroundIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  core: () => work.background(),
  quit: () => quitFlow.quit(),
  // The same setting as the launcher's Open at Login, whose screen tells
  // the core's launcher how it now stands.
  login: {
    now: () => openAtLogin(app, loginKind),
    set: (on) => {
      try {
        setOpenAtLogin(app, loginKind, on);
      } finally {
        launcher?.refresh();
      }
    },
    openSettings: () => shell.openExternal(LOGIN_ITEMS_SETTINGS),
  },
});

// Settings › Support: the diagnostics file and the feedback email, both
// the core's to make, asked as the app.
registerSupportIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  call: (method, params) => work.asApp(method, params),
});

// Settings › Tweaks: the core's switches that change how the Mac behaves,
// asked as the app, System Settings opened where one's permission is
// allowed, and an app chosen for a setting that lists apps.
registerTweaksIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  call: (method, params) => work.asApp(method, params),
  openExternal: (url) => shell.openExternal(url),
  chooseApp: async (page) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose an App',
      buttonLabel: 'Choose',
      defaultPath: '/Applications',
      filters: [{ name: 'Apps', extensions: ['app'] }],
      properties: ['openFile'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  run: runProgram,
});

// The Recordings Library: the core's, asked as the page. The folder dialog
// is shown here, so a page never names a folder.
registerRecordingsIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  home: app.getPath('home'),
  chooseFolder: async (page, from) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a Folder for Recordings',
      buttonLabel: 'Choose',
      ...(from !== null && { defaultPath: from }),
      properties: ['openDirectory', 'createDirectory'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
});

// Settings › Launcher › Notes Folder: the core's, asked as the page. The
// folder dialog is shown here, so a page never names a folder.
registerNotesFolderIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  home: app.getPath('home'),
  chooseFolder: async (page, from) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a Notes Folder',
      message:
        'Offlane adds notes to the end of the day’s note in this folder.',
      buttonLabel: 'Choose',
      ...(from !== null && { defaultPath: from }),
      properties: ['openDirectory', 'createDirectory'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
});

// The Offlane folder, asked for on first start, from Home and in Settings:
// the core's, asked as the page. The folder dialog is shown here, and main
// keeps the folder shown, so a page never names one.
const offlaneFolderIpc = registerOfflaneFolderIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  home: app.getPath('home'),
  saveFolderChanged,
  suggested: suggestedFolder(
    app.getPath('home'),
    devUserData(app.isPackaged, process.env, app.getPath('appData')) !== null,
  ),
  chooseFolder: async (page, kind, place) => {
    const window = BrowserWindow.fromWebContents(page);
    const options = folderDialogOptions(kind, place, app.getPath('home'));
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  reveal: (folder) => shell.openPath(folder),
  log: (line) => console.warn(line),
});
// The quicklink whose folder the list sent the person to find, kept here
// alone from the press that shows its form for as long as the form is
// shown, for each panel its file button opens.
const quicklinkFolder = folderAsked();
// What this Mac still needs once a folder from another Mac is opened: the
// core's list, and each thing's button, done only when it is pressed.
const stillNeededIpc = registerStillNeededIpc({
  ipcMain: pageIpc,
  registry,
  appOrigin: pageOrigin,
  openExternal: (url) => shell.openExternal(url),
  nativeLauncher: () => launcherInUse === 'native',
  launcherShowable: () =>
    !hidden &&
    !leaving.quitting &&
    launcherInUse !== 'native' &&
    (launcher?.showable() ?? false),
  quicklinkFolderAsked: (name) =>
    name === null ? quicklinkFolder.forget() : quicklinkFolder.ask(name),
});

// Recipes: the core's, asked as the page. The dialogs are shown here, and
// what a recipe does with its results is done here for the runs the main
// window started; the page is told runs without where their files are.
const recipesIpc = registerRecipesIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  home: app.getPath('home'),
  token: () => randomUUID(),
  chooseFolder: async (page) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose Where Results Go',
      buttonLabel: 'Choose',
      properties: ['openDirectory', 'createDirectory'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  chooseFile: async (page) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Import a Recipe',
      buttonLabel: 'Import',
      filters: [{ name: 'Recipes', extensions: [RECIPE_EXTENSION] }],
      properties: ['openFile'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
  reveal: (file) => shell.showItemInFolder(file),
  copy: (files) => copyFiles(files, electronFiles),
  tray: (files) => work.asApp('launcher.edgeTray.add', { paths: [...files] }),
  send: (run) => mainWindow?.webContents.send(RECIPES_IPC.runChanged, run),
  onRun: (listener) => work.onRecipeRun(listener),
});
// Settings › Launcher › Captures: the core's choices, asked as the page.
registerCaptureOptionsIpc(mainIpc.ipcHandle);
// Settings › Launcher › Break Nudges: the core's settings, asked as the
// page.
registerBreakNudgesIpc(mainIpc.ipcHandle);
// Settings › Launcher › Agenda: the core's settings, asked as the page;
// only its Allow Calendar button asks macOS.
registerAgendaIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  appOrigin: pageOrigin,
  openExternal: (url) => shell.openExternal(url),
  changed: (answer) => launcher?.agendaChanged(answer),
});
// Settings › Launcher › Save as Project: the browsers it may read, which
// the page can only stop.
registerProjectsIpc(mainIpc.ipcHandle);
// Search Recordings' switches and the recordings left out: the core's,
// asked as the page.
registerRecordingSearchIpc(mainIpc.ipcHandle);
// Folder rules, on the Recipes page: the core keeps, watches and runs
// them; their folders reach the page as tokens, chosen in this dialog.
const rulesIpc = registerRulesIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  home: app.getPath('home'),
  token: () => randomUUID(),
  chooseFolder: async (page) => {
    const window = BrowserWindow.fromWebContents(page);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a Folder',
      buttonLabel: 'Choose',
      properties: ['openDirectory', 'createDirectory'],
    };
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  },
});
// Record Screen and the bar a recording shows: the core records; what it
// hands back as one is kept goes to the launcher in use.
const recordScreen = startRecordScreen({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  launcherOrigin: launcherOrigin(),
  mainPage: () => mainWindow?.webContents ?? null,
  asApp: (method, params) => work.asApp(method, params),
  carryOut: async (effects) => {
    await launcher?.carryOut(effects).catch((error: unknown) => {
      console.warn('[launcher] What the core handed back failed:', error);
    });
  },
  dress: launcherGlass.dress,
  onRecording: (listener) => work.onRecording(listener),
  onBack: (listener) => work.onBack(listener),
  onAway: (listener) => awayListeners.push(listener),
  macos: process.getSystemVersion(),
  hidden,
});
app.on('web-contents-created', (_event, contents) => {
  const page = contents.id;
  contents.once('destroyed', () => {
    recipesIpc.forgetPage(page);
    offlaneFolderIpc.forgetPage(page);
    stillNeededIpc.forgetPage(page);
    rulesIpc.forgetPage(page);
  });
});

// Sharing anonymous usage data: the person's answer and what was sent, from
// the core, and the page's reports of what the window saw, checked here
// before they go on.
registerUsageIpc({ ipcMain: pageIpc, appOrigin: pageOrigin, registry });

// The Activity Board: a window of the main window's page, on a route that
// draws only the board. It reads the Mac through the core's launcher
// methods while it shows, and stops it as it closes; whatever its page held
// of the core's is let go of then.
const activityBoard = activityWindow({
  url: `${pageOrigin}${ACTIVITY_ROUTE}`,
  origin: pageOrigin,
  preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
});
registerActivityIpc({
  ipcMain: pageIpc,
  registry,
  appOrigin: pageOrigin,
  open: () => activityBoard.open(),
  letGo: (page) => work.pdfMethods.dropOwner(localOwner(page)),
});

// Disk Tidy: a window of the main window's page, on a route that draws only
// Disk Tidy. Its scans and moves to the Trash are the core's methods, which
// main reaches for it after checking what the page sent; whatever its page
// held of the core's is let go of as it closes.
const diskTidy = routeWindow({
  url: `${pageOrigin}${TIDY_ROUTE}`,
  origin: pageOrigin,
  preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
  title: 'Disk Tidy',
  width: 820,
  height: 720,
  minWidth: 640,
  minHeight: 480,
  label: 'tidy',
  gone: (page) => work.pdfMethods.dropOwner(localOwner(page)),
});
registerTidyIpc({
  ipcMain: pageIpc,
  registry,
  appOrigin: pageOrigin,
  open: () => diskTidy.open(),
});

// Record Meeting: a window of the main window's page, on a route that draws
// only the meeting. It takes the microphone and the Mac's sound, and the
// core records them, writes the transcript and keeps both in the
// Recordings Library. What the core tells of the meeting is checked here
// before the window is told it.
const meetingWindow = routeWindow({
  url: `${pageOrigin}${MEETING_ROUTE}`,
  origin: pageOrigin,
  preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
  title: 'Record Meeting',
  width: 560,
  height: 680,
  minWidth: 420,
  minHeight: 420,
  label: 'meeting',
});
work.onMeeting((topic, data) => {
  if (topic === MEETING_TOPIC) {
    meetingWindow.send(MEETING_IPC.changed, meetingStateOf(data));
    return;
  }
  const line = meetingLineOf(data);
  if (line) meetingWindow.send(MEETING_IPC.line, line);
});
registerMeetingsIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  open: () => meetingWindow.open(),
  show: (request) =>
    openPage(request, {
      hidePanel: async () => {
        launcher?.dismiss();
      },
      getMainWindow: wantedWindow,
      createMainWindow: createWindow,
    }),
  letGo: (page) => work.pdfMethods.dropOwner(localOwner(page)),
});
// The Today page: the core's, asked as the page. Join opens only a call
// link checked again here, and Record This Meeting only opens the
// recorder, which waits for the person.
registerTodayIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  openUrl: (url) => shell.openExternal(url),
  openRecorder: () => meetingWindow.open(),
});

// Make Notes: the core writes them; Pad's window shows them, and the
// Recordings page plays a point's moment.
registerMeetingNotesIpc({
  ipcMain: pageIpc,
  ipcHandle: mainIpc.ipcHandle,
  registry,
  appOrigin: pageOrigin,
  openPad: (page) => pad.open(page),
  show: (request) =>
    openPage(request, {
      hidePanel: async () => {
        launcher?.dismiss();
      },
      getMainWindow: wantedWindow,
      createMainWindow: createWindow,
    }),
});

// The person's Offlane account: how it stands, from the core, and its
// sign-in and account pages, opened in the browser only where they are
// Offlane's own.
registerAccountIpc({
  ipcMain: pageIpc,
  appOrigin: pageOrigin,
  registry,
  hostingBase: hostingBaseOf(app.isPackaged, process.env),
  openExternal: (address) => shell.openExternal(address),
});

/**
 * Shows the job the core was asked to show (its notification was
 * clicked): on its tool's page, or History for a download, in the main
 * window, brought forward. Only once the core says it has such a job now;
 * otherwise nothing is shown.
 */
const showJob = async (id: string | null): Promise<void> => {
  if (!id || hidden || leaving.quitting) return;
  const jobs = await work.jobsNow();
  const route = jobRoute(id, jobs.tools, jobs.downloads);
  if (!route || leaving.quitting) return;
  await openPage(
    { path: route },
    {
      hidePanel: async () => {
        launcher?.dismiss();
      },
      getMainWindow: wantedWindow,
      createMainWindow: createWindow,
    },
  );
};
const showJobOrSay = (id: string | null) =>
  void showJob(id).catch((error: unknown) => {
    console.error('[show] the job couldn’t be shown:', error);
  });
work.onShowJob((data) => showJobOrSay(showJobEvent(data)));

// PDFs open on the main window's pages, named there by id; what touches
// the screen (the Finder, links, dragging and copying pages) is done here.
const pdfIpc = registerPdfIpc({
  registry,
  ipcHandle: mainIpc.ipcHandle,
  handleFrom: fromOrigin(pageOrigin, pageIpc).handleFrom,
  methods: work.pdfMethods,
  looks: true,
  out: true,
  reveal: (file) => shell.showItemInFolder(file),
  openAddress: (address) => shell.openExternal(address),
  drag: async (owner, file) => {
    // As the Finder shows it.
    const icon = await app.getFileIcon(file, { size: 'normal' });
    const window = mainWindow;
    // Let go of before it could begin, or asked by a page that is gone.
    const buttons = launcherNative()?.dragState().buttons ?? 1;
    if (
      !window ||
      localOwner(window.webContents.id) !== owner ||
      !(buttons & 1)
    )
      return false;
    window.webContents.startDrag({ file, icon });
    return true;
  },
  copy: (file) => copyFiles([file], electronFiles),
});
// What a page had open is let go of when it goes, whichever page it was.
app.on('web-contents-created', (_event, contents) => pdfIpc.watch(contents));

// Started again: its window comes forward, or opens, if only the launcher
// was running. Not when it was only to start in the background, or before
// the first window is made.
app.on('second-instance', async (_event, argv) => {
  if (
    hidden ||
    leaving.quitting ||
    !app.isReady() ||
    startsInBackground(argv, false)
  )
    return;
  // Started by a notification of the core's: its job is shown.
  const job = showJobArg(argv);
  if (job) return showJobOrSay(job);
  // Started with a link (Windows, Linux): it is opened here.
  const link = deepLinkArg(argv);
  if (link) return deepLinks.add(link);
  await showMainWindow('start');
});

/** Whether a link the app was started with, or that came before it was
 *  ready, opens the main window: any but a link to the launcher. */
const startLinkOpensWindow = (): boolean => {
  const arg = deepLinkArg(process.argv);
  if (arg !== null && !isLauncherLink(arg)) return true;
  return deepLinks.pending(isLauncherLink);
};

/** Whether the app was started with a link to the launcher, or was sent
 *  one before it was ready. Only while the app's own launcher is in use:
 *  the link can't show the native one, so the window opens instead. */
const startedForLauncher = (): boolean => {
  if (launcherInUse !== 'classic') return false;
  const arg = deepLinkArg(process.argv);
  if (arg !== null && isLauncherLink(arg)) return true;
  // Kept links that aren't to the launcher are passed over: any left is.
  return deepLinks.pending((raw) => !isLauncherLink(raw));
};

/** The main window, opened if it was closed, brought to the front. */
const showMainWindow = async (
  via: Parameters<typeof windowShown>[0],
): Promise<void> => {
  keepWindow();
  if (!mainWindow?.isFocused()) windowShown(via);
  if (!mainWindow) createWindow();
  // Until the Dock icon is back, the app can't come to the front.
  await app.dock?.show();
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  app.focus({ steal: true });
};

/** The tools a link may open, worked out once. */
let knownTools: KnownTools | null = null;
const toolsForLinks = (): KnownTools => {
  knownTools ??= linkTools(bundledTools().accepts);
  return knownTools;
};

/**
 * A sign-in done in the browser, handed back. The window comes forward, so
 * the person isn't left in the browser, and the core is given the link's
 * code and state, which it takes only for the sign-in it is waiting for.
 * One it doesn't take is said in Settings › Account. While sign-in is
 * turned off, the window coming forward is all a link does. Only that a
 * link came is noted, never its code or state.
 */
const signedIn = async (
  handBack: Extract<DeepLink, { kind: 'sign-in' }>,
): Promise<void> => {
  await showMainWindow('link');
  const outcome = await finishLink(
    (method, params) => work.asApp(method, params),
    handBack,
  );
  if (outcome !== 'expired' || leaving.quitting) return;
  console.warn('[link] a sign-in came back, but it wasn’t taken');
  await openPage(
    { path: '/settings/account' },
    {
      hidePanel: async () => {
        launcher?.dismiss();
      },
      getMainWindow: wantedWindow,
      createMainWindow: createWindow,
    },
  );
  const contents = mainWindow?.webContents;
  if (!contents) return;
  const say = () => contents.send(ACCOUNT_IPC.linkExpired);
  // A window just made can't be told until it has loaded; its preload
  // then keeps it until the page is listening.
  if (contents.isLoading()) contents.once('did-finish-load', say);
  else say();
};

/**
 * Shows the launcher as its hotkey shows it, from a link or from Window ›
 * Show Launcher: at once, or once the core has turned it on, if the app is
 * still starting. Only the app's own: the native launcher is shown only by
 * the core, which can't be asked to show it with nothing to hold.
 */
const showLauncher = (): void => {
  if (hidden || leaving.quitting) return;
  if (launcherInUse === 'native') {
    console.warn('[launcher] The native launcher can’t be shown from the app.');
    return;
  }
  if (launcher) launcher.show();
  else console.warn('[launcher] There is no launcher to show.');
};

/** Whether the app's menu bar has been set, so it is set again as what it
 *  says of the launcher changes. */
let appMenuSet = false;
/** Sets macOS's menu bar, with the launcher as it is now. */
const updateAppMenu = (): void => {
  if (!appMenuSet) return;
  setAppMenu(
    Menu,
    displayName,
    {
      closeWindows,
      quit: quitOfflane,
      showLauncher,
    },
    {
      showable: launcher?.showable() ?? false,
      hotkey: launcher?.hotkey() ?? null,
    },
  );
};

/** Whether a link's colour scheme is being asked about just now. */
let offeringScheme = false;

/**
 * Opens what a link into the app names: a page in the main window, with
 * the files or link it names added, as the launcher opens one. Files are
 * added as the main window's, as if dropped there, so its page never
 * learns their paths; one that isn't there, or isn't a file, is left out.
 * A folder is added as itself, as a drop adds it, only for a tool whose
 * page takes folders; for any other it is left out too.
 * No tool is started. A link that names one of the launcher's items goes
 * to the core, which runs it if a link may. A link that holds a colour
 * scheme adds it only if the person says so. A link that isn't one of ours
 * opens nothing.
 */
const openDeepLink = async (raw: string): Promise<void> => {
  if (hidden || leaving.quitting) return;
  const link = parseDeepLink(raw, toolsForLinks());
  if (!link) {
    // Not echoed: it may hold a sign-in's code.
    console.warn('[link] not a link Offlane opens');
    return;
  }
  if (link.kind === 'sign-in') return signedIn(link);
  // The launcher, as its hotkey shows it, and nothing more.
  if (link.kind === 'launcher') return showLauncher();
  // One of the launcher's items, run as its hotkey would run it: the core
  // checks the link itself, and refuses one that may not run anything.
  if (link.kind === 'run') {
    await work.asApp('launcher.deepLink', { url: link.url });
    return;
  }
  // A colour scheme: asked about first, then added, and shown where it can
  // be chosen. It is never put in use by the link itself. One is asked
  // about at a time: links that come while the question is up are dropped,
  // so a page can't pile dialogs on the person.
  if (link.kind === 'scheme') {
    if (offeringScheme) return;
    offeringScheme = true;
    const added = await addSchemeFromLink(link.url, {
      schemes,
      confirm: async (name) => {
        const { response } = await showAppDialog({
          type: 'question',
          message: `Add the Colour Scheme “${name}”?`,
          detail:
            'A link asked Offlane to add it. It is added to Settings › Launcher, and isn’t used until you choose it.',
          buttons: ['Add', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
        });
        return response === 0;
      },
      say: async (message) => {
        await showAppDialog({
          type: 'warning',
          message: 'The Colour Scheme Wasn’t Added',
          detail: message,
          buttons: ['OK'],
        });
      },
    }).finally(() => {
      offeringScheme = false;
    });
    if (added === null || leaving.quitting) return;
    await openPage(
      { path: '/settings/launcher', via: 'link' },
      {
        hidePanel: async () => {
          launcher?.dismiss();
        },
        getMainWindow: wantedWindow,
        createMainWindow: createWindow,
        shown: () => windowShown('link'),
      },
    );
    return;
  }
  // Said once for each link, whichever of the steps below brings the
  // window: only that a link did, never the link.
  let said = false;
  const deps = {
    hidePanel: async () => {
      launcher?.dismiss();
    },
    getMainWindow: wantedWindow,
    createMainWindow: createWindow,
    shown: () => {
      if (!said) windowShown('link');
      said = true;
    },
  };
  if (!link.files) {
    await openPage(
      {
        path: link.path,
        via: 'link',
        ...(link.link !== undefined && { link: link.link }),
      },
      deps,
    );
    return;
  }
  if (!wantedWindow()) {
    createWindow();
    deps.shown();
  }
  const window = mainWindow;
  if (!window) return;
  const page = { id: window.webContents.id };
  const items = (
    await Promise.all(
      link.files.map(async (file): Promise<SavedFile[]> => {
        try {
          const stat = statSync(file);
          if (!isAddable(stat, link)) return [];
          return [
            await callForPage<SavedFile>(registry, page, 'sessions.addFile', {
              path: file,
              file: { name: path.basename(file), size: stat.size, type: '' },
            }),
          ];
        } catch {
          return [];
        }
      }),
    )
  ).flat();
  if (leaving.quitting || window.isDestroyed()) return;
  await openPage(
    { path: link.path, via: 'link', ...(items.length > 0 && { items }) },
    deps,
  );
};
const openDeepLinkOrSay = (raw: string) =>
  void openDeepLink(raw).catch((error: unknown) => {
    console.error('[link] couldn’t be opened:', error);
  });

// In development, `npm start` may go without telling the app (killed, say).
// It would live on unseen, and keep the next `npm start` from starting.
if (!app.isPackaged && process.platform !== 'win32' && process.ppid > 1) {
  const startedBy = process.ppid;
  setInterval(() => {
    if (process.ppid !== startedBy && !leaving.quitting) app.quit();
  }, 1000).unref();
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
const appReady = app.whenReady().then(async () => {
  // The app's own menu from the start. Until one is set, Electron shows its
  // default one, whose Quit Offlane (and ⌘Q) ends only the app: the core,
  // which may still be starting, would carry on and open the app again.
  if (process.platform === 'darwin') {
    appMenuSet = true;
    updateAppMenu();
  }
  // The core's own work starts, or the core is reached (and started, if
  // nothing answers); asking the person, if it can't be, whether to try
  // again or quit. What this Mac can do is asked again on coming back to
  // the app after a while, as its settings may have changed meanwhile.
  coldStart.mark('workStart');
  // An app that is quitting already, at logout say, has nothing to ask.
  const workStarted = await quitFlow.startWith(
    async () => (await work.start()) || leaving.quitting,
  );
  coldStart.mark('workDone');
  if (!workStarted || leaving.quitting) return;
  try {
    rmSync(quitNoticeFile, { force: true });
  } catch (error) {
    console.error('[quit] the old notice’s file couldn’t be removed:', error);
  }
  app.on('browser-window-focus', () => {
    work.windowFocused();
    launcher?.refresh();
    // The notice below can come before the new accent can be read, so it is
    // read again on coming back from System Settings.
    tellAccent();
  });
  // macOS going dark or light: the main window's page follows it at once.
  // The accent colour has a shade for each, so it is read again too.
  if (process.platform === 'darwin') {
    systemPreferences.subscribeNotification(
      'AppleInterfaceThemeChangedNotification',
      () => {
        appLook.systemChanged();
        tellAccent();
      },
    );
    systemPreferences.subscribeNotification(
      'AppleColorPreferencesChangedNotification',
      tellAccent,
    );
  }
  if (hidden) app.dock?.hide();
  else if (devIcon && process.platform === 'darwin') app.dock?.setIcon(devIcon);
  protocol.handle('app', serveRenderer);
  // Only the main window's page plays files, so only its files are served.
  protocol.handle('media', (request) =>
    work.serveMedia(request, mainWindow ? mainWindow.webContents.id : null),
  );
  // Only the main window's page opens PDFs, so only its PDFs are drawn.
  protocol.handle('pdf', (request) =>
    work.servePdf(
      request,
      mainWindow ? localOwner(mainWindow.webContents.id) : null,
    ),
  );
  allowMicrophoneOnly();
  allowSystemAudioOnly();
  // Started in the background: only the launcher, unless it can't be had.
  // The core's agent opens the app so at login; before it had one, macOS
  // opened the app itself, as it still does with the core in this process.
  const background = startsInBackground(
    process.argv,
    process.platform === 'darwin' && appOpenedAtLogin(app),
  );
  // What starts at login is moved to the one this run uses, if the other
  // was asked for: the app's own login item becomes the core's agent, so
  // exactly one thing starts at login. Only once that is known, above,
  // whether the old one opened this run.
  if (process.platform === 'darwin') {
    try {
      const moved = settleLoginItem(app, loginKind);
      if (moved) console.log(`[login] moved from ${moved.from} to ${moved.to}`);
    } catch (error) {
      console.error('[login] what starts at login couldn’t be moved:', error);
    }
    // Replacing the bundle can leave the core's agent unloaded while macOS
    // still says it is on, so nothing would start at the next login:
    // registered again if so. Not waited for.
    if (loginKind === 'core') {
      const uid = process.getuid?.() ?? -1;
      reloadCoreAgent(app, async () => {
        const loaded = await agentLoaded(uid, runProgram);
        // Registering it starts a core at once, which a quit chosen
        // meanwhile would leave behind.
        return quitFlow.underWay || leaving.quitting ? null : loaded;
      })
        .then((found) => {
          if (found === 'registered') {
            console.log(
              '[login] the core’s agent wasn’t loaded; registered again',
            );
          } else if (found === 'still-missing') {
            console.error(
              '[login] the core’s agent wasn’t loaded, and still isn’t after registering it again',
            );
          }
        })
        .catch((error: unknown) => {
          console.error(
            '[login] the core’s agent couldn’t be looked at:',
            error,
          );
        });
    }
  }
  // The native launcher, if it is chosen and here: opened (it may be
  // running already), and the app's own panel stands down. If it won't
  // start, the app's own is used this time, so there is a launcher. With
  // the app's own chosen, one left running is quit, so that only one
  // launcher holds the hotkey. Started only to make the launcher ready (by
  // the core at login), with the native one in use, the app has nothing
  // left to do, and goes; the core and the native launcher carry on.
  const plan = startPlanOf({
    kind: readLauncherKind(launcherKindFile),
    offered: nativeLauncher !== null,
    background,
  });
  if (nativeLauncher && plan.native) {
    launcherOpening = nativeLauncher.open().then(
      () => {
        launcherInUse = 'native';
      },
      (error: unknown) => {
        console.error(
          '[launcher] the native launcher couldn’t be opened; using the app’s own:',
          error,
        );
      },
    );
    await launcherOpening;
  }
  // One left running with the app's own chosen is looked for while the
  // window opens, and gone before the app's panel asks for the hotkey.
  const strayQuit =
    nativeLauncher && launcherInUse === 'classic'
      ? nativeLauncher.quit().catch((error: unknown) => {
          console.error(
            '[launcher] the native launcher couldn’t be quit:',
            error,
          );
        })
      : Promise.resolve();
  if (leaving.quitting) return;
  if (launcherInUse === 'native' && plan.quitApp && !showJobArg(process.argv)) {
    app.quit();
    return;
  }
  // Settings › Launcher's choice of launcher, switched while the app runs:
  // answered from before the window's page can ask.
  registerLauncherKindIpc({
    ipcMain: pageIpc,
    appOrigin: pageOrigin,
    view: () => kindViewOf(launcherInUse, nativeLauncher !== null),
    choose: async (kind) => {
      const screen = launcher;
      if (!screen) throw new Error('This copy of Offlane has no launcher.');
      await switchLauncher(kind, {
        native: nativeLauncher,
        screen,
        inUse: () => launcherInUse,
        save: (chosen) => {
          writeLauncherKind(launcherKindFile, chosen);
          launcherInUse = chosen;
        },
        log: (line) => console.error(line),
      });
      updateDock();
    },
  });
  // The app has started, and stays: how it came to, and which launcher it
  // uses. Only which of a few ways, never the link or the files.
  usage.loaded({
    start: startOf({
      background,
      link: openedWith.link || deepLinkArg(process.argv) !== null,
      files: openedWith.files,
    }),
    launcher_kind: launcherInUse,
  });
  // A start only because files were opened leaves the window to whichever
  // launcher takes them: it opens below, once they are handed over, only if
  // none did.
  let startWindowHeld = false;
  if (
    windowAtStart({
      background,
      files: !hidden && openedFiles.pending(),
      // A link to the launcher shows the launcher, not the window: only
      // another link opens it.
      link: startLinkOpensWindow(),
      reopen: reopenWaiting,
      page: pagesWaiting.length > 0,
      launcher: startedForLauncher(),
    })
  ) {
    createWindow();
    windowShown('start');
  } else if (!background) {
    startWindowHeld = true;
  }
  await strayQuit;
  if (leaving.quitting) return;
  // The launcher (./launcher): its floating panel, created hidden, and
  // the ⌥Space hotkey that shows it, joined to the core's launcher in this
  // process or over its socket.
  const link = work.launcherLink();
  // The colour schemes are asked for before the panel is made, so its glass
  // is made in the appearance it will be drawn in.
  await schemes.refresh();
  if (leaving.quitting) return;
  launcherGlass.follow(schemes.mode());
  // macOS going dark or light, for a launcher that follows it.
  if (process.platform === 'darwin') {
    systemPreferences.subscribeNotification(
      'AppleInterfaceThemeChangedNotification',
      () => schemes.systemChanged(),
    );
  }
  launcher = link
    ? startLauncher({
        link,
        startTrace: coldStart,
        ipcMain: pageIpc,
        registry,
        isQuitting: () => leaving.quitting,
        getMainWindow: () => mainWindow,
        wantedWindow,
        createMainWindow: createWindow,
        folderAsked: () => {
          const name = quicklinkFolder.take();
          return name === null
            ? null
            : quicklinkFolderPanel(name, app.getPath('home'));
        },
        formTool: quicklinkFolder,
        // Settings › Launcher's Choose… for the scripts folder opens at the
        // Offlane folder's own, where one is in use, else the one in use.
        // Each is asked on its own: one that can't be had leaves the other.
        scriptsFolderStart: async () => {
          const [state, settings] = await Promise.all([
            work.asApp('folder.state').catch(() => null),
            work.asApp('launcher.settings.get').catch(() => null),
          ]);
          return scriptsChooserStart(
            folderPathOf(state),
            (settings as { scriptsFolder?: unknown } | null)?.scriptsFolder,
          );
        },
        outputsOf: (jobId) => work.outputsOf(jobId),
        // Record This Meeting opens the recorder, which waits for the
        // person to start it.
        openWindow: (window) => {
          if (window === 'activity') activityBoard.open();
          else if (window === 'meeting') meetingWindow.open();
          else diskTidy.open();
        },
        appOrigin: pageOrigin,
        loginKind,
        windowShown,
        standingDown: launcherInUse === 'native',
        dress: launcherGlass.dress,
        openPad: (id) => pad.open(id),
        quitOfflane,
        captureCall: (method, params) => work.asApp(method, params),
        agendaAlerts: () => work.asApp('agenda.alerts'),
        closeProject: (id) => work.asApp('projects.close', { id }),
        // Go to Capture Cards, in the panel and the menu bar's menu, while
        // cards are on screen.
        captureCards: {
          shown: () => captureScreen?.cardsShown() ?? false,
          goTo: () => captureScreen?.goToCards() ?? false,
          panelOpen: (open) => captureScreen?.panelOpen(open),
        },
        // Window › Show Launcher says whether there is a panel to show,
        // and its hotkey.
        changed: updateAppMenu,
        letGo: () => {
          if (dockWaits) updateDock();
        },
        // The folder rules at work, asked for as the menu bar's menu opens.
        folderRules: {
          menu: async () => {
            const home = app.getPath('home');
            const list = (await work.asApp('rules.list')) as RulesList | null;
            return list
              ? rulesMenu(list, (folder) => folderLabel(folder, home))
              : null;
          },
          pause: (paused) => {
            work.asApp('rules.pause', { paused }).catch((error: unknown) => {
              console.error(
                '[rules] The folder rules couldn’t be paused:',
                error,
              );
            });
          },
        },
      })
    : null;
  // Captures: a card in the corner after each, and pictures pinned over
  // other windows, drawn by the app whichever launcher is in use.
  if (launcher && !hidden) {
    const panel = launcher;
    captureScreen = startCaptureScreen({
      ipcMain: pageIpc,
      call: (method, params) => work.asApp(method, params),
      onCapture: (listener) => work.onCapture(listener),
      onBack: (listener) => work.onBack(listener),
      onRecipeRun: (listener) => work.onRecipeRun(listener),
      carryOut: launcher.carryOut,
      dress: launcherGlass.dress,
      cardsShown: (on) => panel.cardsShown(on),
    });
  }
  // A recording may be under way already, started before the app was: its
  // bar is back as the app is.
  recordScreen.refresh();
  // Pad's own hotkey, held whichever launcher is in use. Let go of with
  // every other hotkey as the app quits.
  if (!hidden && !registerHotkey(PAD_HOTKEY, () => pad.toggle()).ok) {
    console.warn(
      `[pad] Couldn't register ${PAD_HOTKEY}: another app holds it, or macOS refused it.`,
    );
  }
  // The launcher is there now, for the Window menu to show.
  updateAppMenu();
  // Over the core's socket the panel is made once the core has said so:
  // waited for, a little, before deciding whether it can be reached.
  if (background && launcher) {
    await Promise.race([launcher.joined, later(LAUNCHER_JOIN_MS)]);
    if (leaving.quitting) return;
  }
  if (background && !launcher?.reachable()) {
    createWindow();
    windowShown('start');
  }
  // Held in the launcher in use; with neither on, or the native one not
  // running, the window is brought forward. Asking the core takes a moment,
  // so quitting may have begun by the time it answers.
  openedFiles.ready((files) => {
    if (hidden || leaving.quitting) return;
    const taker = launcher;
    // The window held back as the app started is counted as shown then, if
    // it opens now.
    const fromStart = startWindowHeld;
    startWindowHeld = false;
    void handOpenedFiles(
      files,
      taker ? (given) => taker.take(given) : null,
      () => {
        if (leaving.quitting) return;
        if (fromStart) windowShown('start');
        keepWindow();
        if (!mainWindow) createWindow();
        mainWindow?.show();
        app.focus({ steal: true });
      },
    );
  });
  updateDock();

  // Started by a notification of the core's: its job is shown.
  showJobOrSay(showJobArg(process.argv));

  // Links into the app: the one it was started with (Windows, Linux), any
  // macOS sent before now, and those to come. A packaged build makes
  // itself what opens them (macOS also learns so from its Info.plist), in
  // case another copy of the app had; a development build never takes
  // them from the installed app.
  if (app.isPackaged && !app.isDefaultProtocolClient(URL_SCHEME)) {
    app.setAsDefaultProtocolClient(URL_SCHEME);
  }
  const startLink = deepLinkArg(process.argv);
  if (startLink) deepLinks.add(startLink);
  deepLinks.ready(openDeepLinkOrSay);

  // Offlane opened again while the app was starting: the window shows now.
  openReady = true;
  if (reopenWaiting) reopenWindow();
  for (const request of pagesWaiting.splice(0)) openLauncherPage(request);

  // On macOS, clicking the Dock icon with the main window closed opens it
  // again. Not by counting windows: the launcher's hidden panel is always
  // one.
  app.on('activate', () => {
    // A window opened now would hold up a quit, or an update.
    if (leaving.quitting) return;
    // The Dock icon was clicked: the window opens, or comes forward unless
    // it was in front already.
    keepWindow();
    if (!mainWindow?.isFocused()) windowShown('dock');
    if (!mainWindow) createWindow();
  });
});
appReady.catch((error: unknown) => {
  console.error('[start] failed:', error);
  app.exit(1);
});

/** The launcher, once started (null off macOS and in hidden test runs). */
let launcher: Launcher | null = null;

/** The capture cards, once started with the launcher. */
let captureScreen: CaptureScreen | null = null;

/** Whether the app is quitting, and how it goes: as it is quit, and as an
 *  update is installed (see leaving.ts). The longest a quit may take, a
 *  SIGTERM's included: over the socket the app only lets go of the core,
 *  whatever the core does; in this process the core's shutdown is given the
 *  time it asks for. */
const leaving = new Leaving({
  // While the app is starting there may be no launcher yet, and its window
  // would still open: a quit then ends the app.
  onlyWindows: () => openReady && quitFromDock(quitEvent()),
  closeWindows: putWindowsAway,
  // In this process the core's jobs stop, its downloads stop keeping their
  // .part files (yt-dlp and ffmpeg run in their own process group, so they
  // would otherwise keep writing), and what it keeps is written. Over the
  // socket, the app's connections close and the core carries on.
  leaveCore: () => work.leave(),
  holdForPage: (event, again) => pageSaves.hold(event, again),
  // The screen's part. The launcher's hotkey goes first, so other apps can
  // have it at once; the windows then close.
  begin: () => {
    endPageRecovery();
    try {
      unregisterHotkeys();
    } catch (error) {
      console.error('[quit] hotkeys failed:', error);
    }
    // A recording goes on in the core, which keeps it; its bar goes. So do
    // the capture cards, and the pins, which the core keeps.
    recordScreen.close();
    captureScreen?.stop();
  },
  quitApp: () => app.quit(),
  exitApp: () => app.exit(0),
  quitWithinMs: quitWithinMs(coreMode === 'socket', SHUTDOWN_MS),
  endsWithWindows: process.platform !== 'darwin',
});

// Hung off Electron's events, which a SIGTERM also brings, rather than a
// signal handler of the app's own, which Electron never runs.
app.on('window-all-closed', () => leaving.windowAllClosed());
app.on('before-quit', (event) => leaving.beforeQuit(event));
app.on('will-quit', (event) => leaving.willQuit(event));

// Cmd+W with only the pinned Home tab left.
pageIpc.on(APP_IPC.quit, closeWindows);

pageIpc.handle(APP_IPC.version, () => app.getVersion());

// The commit this app was built from, for Settings › About: read once from
// the file the build wrote into the app, and '' where there is none, as in
// a development run.
let buildCommit: string | null = null;
pageIpc.handle(APP_IPC.commit, (): IpcResult<string> => {
  buildCommit ??= readBuildCommit({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
  });
  return { ok: true, value: buildCommit };
});

// Shows a native context menu at the pointer and answers with the id of the
// chosen item, or null if it was dismissed. The page's lines are checked
// first: a menu that isn't one is never shown.
pageIpc.handle(APP_IPC.contextMenu, (event, given: unknown) => {
  const lines = menuLines(given);
  const window = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  return new Promise<string | null>((resolve) => {
    const template = lines.map((line): MenuItemConstructorOptions =>
      line
        ? {
            label: line.label,
            enabled: line.enabled,
            click: () => resolve(line.id),
          }
        : { type: 'separator' },
    );
    Menu.buildFromTemplate(template).popup({
      window,
      // Runs as the menu closes, before a chosen item's click; settle on
      // "dismissed" only once that click has had its turn.
      callback: () => setTimeout(() => resolve(null), 0),
    });
  });
});
