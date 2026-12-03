import path from 'node:path';

import {
  app,
  BrowserWindow,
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
  utilityProcess,
} from 'electron';
import started from 'electron-squirrel-startup';
import { execFileSync } from 'node:child_process';
import { realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir, totalmem, userInfo } from 'node:os';
import { pathToFileURL } from 'node:url';

import { brand, displayName } from '../shared/brand';
import { localOwner } from '../shared/core/owner';
import { setAppMenu } from './appMenu';
import { contentSecurityPolicy } from '../shared/csp';

import { IPC } from '../shared/ipc';
import { appLookBase } from '../shared/pdf/looks';
import { type ToolkitId, toolkitNames } from '../shared/toolkits';
import { inUseWords, type RunNeeds, runNeeds } from './methods/toolkits';
import type { JobStatus, SessionStatus } from '../shared/types';
import { DownloadManager } from './downloads/manager';
import { resolveBinaries, resolveFfmpeg } from './engine/binaries';
import { setDemo } from './engine/demo';
import { ExternalTools } from './engine/external';
import { registerIpc } from './ipc';
import { Registry } from './api/registry';
import { fromOrigin } from './launcher/ipc';
import { pageGuard } from './ipc/adapter';
import { menuLines } from './ipc/contextMenu';
import { APP_IPC } from './ipc/pages';
import { engineOption, secretKeys } from '../shared/tools';
import { PdfDocs } from './pdf/docs';
import { pdfFound } from './pdf/facts';
import { registerPdfIpc } from './pdf/ipc';
import { PdfLooks } from './pdf/looks';
import { PdfOut } from './pdf/out';
import { PdfPictures } from './pdf/pictures';
import { pdfJobs } from './pdf/pool';
import { pdfReader } from './pdf/reader';
import { pdfSecrets } from './pdf/secrets';
import { reencodePng, serveSignatures, SignatureStore } from './pdf/signatures';
import { registerSignaturesIpc } from './pdf/signaturesIpc';
import { isInside } from './tools/outputFolder';
import { copyFiles } from './clipboardFiles';
import { electronFiles } from './electronClipboard';
import { launcherNative } from './launcher/native';
import { type Launcher, startLauncher } from './launcher';
import { unregisterHotkeys } from './launcher/screen/hotkey';
import { startedAtLogin } from './launcher/screen/loginItem';
import { launcherOrigin } from './launcher/screen/window';
import { Player } from './player';
import { useMocks } from './mocks';
import { fitPicture, previewFile } from './preview';
import { refreshThumbnails } from './thumbnails';
import { StorageInventory } from './storage/inventory';
import { SessionStore } from './storage/sessions';
import { SettingsStore } from './storage/settings';
import { ToolQueue } from './tools/queue';
import { Recordings } from './tools/recordings';
import { systemAudioAnswer } from './media/systemAudio';
import { systemAudioReason } from '../shared/media/recordInputs';
import { toolkitsForRun } from '../shared/media/engines';
import {
  loadAccepts,
  loadGroups,
  loadHandlers,
  loadLaunches,
  loadNames,
  loadNeeds,
  loadOptions,
  loadRequirements,
} from './tools/registry';
// What this Mac can do, for the tools that use macOS itself.
import { MacCapabilities } from './helper/capabilities';
import { runHelper } from './helper/run';
import { registerMacIpc } from './helper/ipc';
import { SpeechLanguages } from './helper/speechLanguages';
// The engines tools run on: macOS's own, and downloaded ones.
import { Engines, setEngines } from './engines';
import { registerEngineIpc } from './engines/ipc';
import { InstalledEngines } from './engines/installed';
import { EngineDownloads } from './engines/downloads';
import { ENGINE_DOWNLOADS_IPC } from '../shared/engineDownloads';
import { publishedParts } from './toolkits/publishedParts';
import { Whisper } from './engines/whisper';
import { SubjectEngine } from './engines/subject';
import { LlamaEngine, QWEN } from './engines/llama';
import { Tesseract } from './engines/tesseract';
import {
  ENGINE_PART as TRANSLATION_ENGINE,
  MozillaTranslation,
} from './engines/translation';
import { stoppable } from './utilityWorker';
import { partDirection } from '../shared/text/translationRoutes';
import { ENGINE_IPC, MACOS } from '../shared/engines';
import {
  MAC_IPC,
  macChoices,
  macView,
  toolReason,
} from '../shared/helper/reasons';
import { ToolSettings } from './storage/tool-settings';
import { OpenedFiles } from './openedFiles';
import { DockProgress, underWay } from './dockProgress';
import { quitChosen, quitQuestion, tasksRunning } from './quitting';
import { currentTarget } from './toolkits/catalog';
import { FEED } from './toolkits/feed';
import { Toolkits } from './toolkits/service';
import {
  migrateLegacyFfmpeg,
  ToolkitStore,
  vendorToolkits,
} from './toolkits/store';

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Two instances would run two download queues over the same files.
// Dropped on the Dock icon, or opened with Offlane, perhaps before it is
// ready.
const openedFiles = new OpenedFiles();
app.on('open-file', (event, file) => {
  event.preventDefault();
  openedFiles.add(file);
});

if (!app.requestSingleInstanceLock()) {
  // Said, as otherwise `npm start` just ends: the one that is running may
  // have no window, only the launcher.
  console.error('Offlane is already running; it has been brought forward.');
  app.quit();
  process.exit(0);
}

// Toolkits are named for the computer they run on, as in vendor/.
const target = currentTarget();
const userData = app.getPath('userData');

/**
 * The native programs tools use aren't part of the app: they come in
 * toolkits, downloaded on demand into <userData>/toolkits (see
 * ./toolkits). A development build starts like a production one, with no
 * toolkit until it is installed, so the install prompts can be tried as a
 * user meets them. OFFLANE_USE_VENDOR=1 counts vendor/<os>-<arch>/bin, from
 * `npm run fetch-binaries`, as installed instead, so the tests need no
 * downloads.
 */
/**
 * The app icon in development, where Electron would show its own. Packaged
 * builds carry the icon from assets/brand (see forge.config.mts).
 */
const devIcon = app.isPackaged
  ? undefined
  : path.join(
      app.getAppPath(),
      'assets',
      'brand',
      process.platform === 'darwin'
        ? 'icon-macos.png'
        : process.platform === 'win32'
          ? 'icon.ico'
          : 'icon.png',
    );

const useVendor = !app.isPackaged && process.env.OFFLANE_USE_VENDOR === '1';
const vendorBin = path.join(app.getAppPath(), 'vendor', target, 'bin');
const toolkitStore = new ToolkitStore(
  path.join(userData, 'toolkits'),
  useVendor ? vendorToolkits(vendorBin) : {},
);
// yt-dlp was once in a Downloader toolkit. The app no longer ships or
// downloads it, so a copy it downloaded earlier goes.
for (const leftover of ['downloader', '.resume-downloader']) {
  rmSync(path.join(toolkitStore.root, leftover), {
    recursive: true,
    force: true,
  });
}
// A GPL FFmpeg installed before toolkits existed becomes the Media toolkit.
migrateLegacyFfmpeg(path.join(userData, 'ffmpeg'), toolkitStore);
const toolkits = new Toolkits({
  store: toolkitStore,
  target,
  feed: FEED,
  // Not removed, or switched for another variant, under a job using it.
  inUse: (id) => toolkitInUse(id),
});
// Installs the app quit in the middle of start again, as downloads do.
void toolkits.resumeInterrupted();

// Demo links (https://demo.test/…) run predefined flows offline; see
// ./engine/demo.ts. Development builds only.
setDemo(!app.isPackaged);

// Offline test mode (see ./mocks.ts); development builds only.
const mocksDir = app.isPackaged ? undefined : process.env.OFFLANE_MOCKS;
if (mocksDir) useMocks(mocksDir);

// yt-dlp as the person installed it, and whether Download Video
// is on (see ./engine/external.ts). The offline tests' fake yt-dlp, or with
// OFFLANE_USE_VENDOR a development checkout's, is found first.
const externalTools = new ExternalTools({
  file: path.join(userData, 'external-tools.json'),
  firstDirs: [
    ...(mocksDir ? [mocksDir] : []),
    ...(useVendor ? [path.join(vendorBin, 'yt-dlp'), vendorBin] : []),
  ],
});
void externalTools.scan();

const getBinaries = () => resolveBinaries(toolkitStore, externalTools);

const settings = new SettingsStore(
  path.join(userData, 'settings.json'),
  app.getPath('downloads'),
);
const manager = new DownloadManager({
  getBinaries,
  getSettings: () => settings.get(),
  workDir: path.join(userData, 'downloads'),
});

// The toolkits each tool needs, from its manifest.
const requirements = loadRequirements();

// What this Mac can do, for the tools that use macOS itself: asked once as
// the app starts and again when it is come back to after a while; their
// pages are told why one can't run, and their runs are refused.
const toolNames = loadNames();
const macTools = [...loadNeeds()].map(([id, needs]) => ({
  id,
  name: toolNames.get(id) ?? id,
  needs,
}));
const macCapabilities = new MacCapabilities({
  // Through the helper; where there is none yet, the ask fails and this Mac
  // is unknown.
  ask: (signal) => runHelper('capabilities', {}, { signal }),
  onChange: (state) => {
    mainWindow?.webContents.send(MAC_IPC.changed, macView(state, macTools));
    sendEngines();
    launcher?.macChanged();
  },
});
const macReason = (toolId: string) => {
  const tool = macTools.find((one) => one.id === toolId);
  return tool
    ? toolReason(tool.name, tool.needs, macCapabilities.current())
    : null;
};

// The downloaded engines' programs and models, each installed on its own.
// Downloads the app quit in the middle of carry on from where they were.
const installedEngines = new InstalledEngines({
  root: path.join(userData, 'engines'),
  target,
  // Not removed under a job using it.
  inUse: (id) => partInUse(id),
});
void installedEngines.resumeInterrupted();
installedEngines.on('changed', () => sendEngines());
// Whisper runs its installed program and model, each checked first.
const whisper = new Whisper({
  file: (id, relative) => installedEngines.file(id, relative),
});
// Summarize's downloaded model, run through llama.cpp's programs, each file
// checked against its hash before it is used.
const llama = new LlamaEngine(QWEN, {
  file: (part, relative) => installedEngines.file(part, relative),
});
llama
  .clearLeftovers()
  .catch((error) =>
    console.error('[engines] clearing old prompts failed:', error),
  );

// The engines each tool with an Engine option offers, from what this Mac
// can do and what is downloaded; handlers run their work through them.
const engineTools = [...loadOptions()].flatMap(([id, options]) => {
  const found = engineOption(options);
  return found
    ? [{ id, name: toolNames.get(id) ?? id, area: found[1].area }]
    : [];
});
// Extract Text's downloaded engine, reading with the language files
// downloaded, each checked against its hash before it is used.
const tesseract = new Tesseract({ parts: installedEngines });
// Translate's downloaded engine: Mozilla's, in a worker of its own, with
// the directions published for it. A worker with nothing to do lets go of
// its models when downloads change, so none removed stays loaded.
const mozillaTranslation = new MozillaTranslation({
  published: publishedParts.flatMap((part) => {
    const direction =
      part.program === TRANSLATION_ENGINE ? partDirection(part.id) : null;
    return direction ? [direction] : [];
  }),
  installed: (id) => installedEngines.installed(id),
  start: () =>
    stoppable(
      utilityProcess.fork(path.join(__dirname, 'translation-worker.cjs'), [], {
        serviceName: `${brand.productName} Translation`,
      }),
    ),
});
installedEngines.on('changed', () => mozillaTranslation.stopIfIdle());
const subjectEngine = new SubjectEngine({
  file: (id, relative) => installedEngines.file(id, relative),
  verify: (id) => installedEngines.verify(id),
});
const engines = new Engines({
  tools: engineTools,
  mac: () => macCapabilities.current(),
  run: runHelper,
  // What is downloaded, and what could be, through the download sheet.
  part: (id) => installedEngines.part(id),
  // Qwen needs more memory than some Macs have.
  memory: () => totalmem(),
  installed: (id) => installedEngines.installedBytes(id),
  // The downloaded engines that can run, each on its installed files.
  downloaded: (id) =>
    id === 'birefnet-lite'
      ? subjectEngine.run
      : id === QWEN.model.part
        ? llama.run
        : id === 'tesseract'
          ? tesseract.run
          : id === 'mozilla-translation'
            ? mozillaTranslation.run
            : whisper.runner(id),
  // Tesseract reads the languages whose files are downloaded, and Mozilla's
  // engine translates between those of its models downloaded; Whisper's
  // are those it is defined with.
  languages: (id) =>
    id === 'tesseract'
      ? tesseract.languages()
      : id === 'mozilla-translation'
        ? mozillaTranslation.languages()
        : null,
  // FFmpeg comes in the Media toolkit, which Settings installs whole.
  toolkit: (id) => {
    const status = toolkits.list().find((one) => one.id === id);
    const offer =
      status?.offers.find((one) => one.default) ?? status?.offers[0];
    if (!status || (!status.installed && !offer)) return null;
    return {
      installed: status.installed ? (status.installed.size ?? 0) : null,
      offered: offer?.size ?? null,
    };
  },
});
setEngines(engines);
// What the download sheet and Settings › Engines ask for, checked against
// what the app knows before anything is fetched.
const engineDownloads = new EngineDownloads({
  parts: installedEngines,
  catalog: publishedParts,
  tools: engineTools,
  offers: (toolId) => engines.offersFor(toolId),
});
engineDownloads.on('changed', () => sendEngineDownloads());
// Sent only when it has changed, as the engines are.
let engineDownloadsSent = '';
function sendEngineDownloads() {
  if (!mainWindow) return;
  const view = engineDownloads.view();
  const said = JSON.stringify(view);
  if (said === engineDownloadsSent) return;
  engineDownloadsSent = said;
  mainWindow.webContents.send(ENGINE_DOWNLOADS_IPC.changed, view);
}
// Sent only when it has changed: a toolkit's download says how it is going
// many times a second, which changes no engine until it is done.
let enginesSent = '';
const sendEngines = () => {
  // Settings › Engines follows the same changes: downloads, and the Mac.
  sendEngineDownloads();
  const view = engines.view();
  const said = JSON.stringify(view);
  if (said === enginesSent || !mainWindow) return;
  enginesSent = said;
  mainWindow.webContents.send(ENGINE_IPC.changed, view);
};

// Every other tool's jobs, run by the handlers in src/tools.
const tools = new ToolQueue({
  handlers: loadHandlers(),
  getFfmpeg: () => resolveFfmpeg(toolkitStore),
  requirements,
  assertToolkits: (ids) => toolkits.assertInstalled(ids),
  getOutputDir: () => settings.get().downloadDir,
  // Beside the file run on, if the person chose that in Settings › Launcher.
  savePlace: () => launcher?.store.getSettings().saveResults ?? 'folder',
  // What is pasted or recorded is kept in the temporary folder a while:
  // never saved beside.
  temporary: (dir) =>
    isInside(dir, tmpdir()) || isInside(dir, realpathSync(tmpdir())),
  // Finished runs, still listed after a restart, as downloads are.
  file: path.join(userData, 'tools', 'jobs.json'),
  // Refused where this Mac can't run the tool, or hasn't the language.
  macReason,
  macChoices: () => macChoices(macCapabilities.current()),
  // Refused unless the engine chosen can run.
  engineOffers: (toolId) => engines.offersFor(toolId),
  // What hears Burn In Subtitles' speech, whose languages it is checked
  // against.
  areaEngine: (toolId, area) =>
    engines.first(area, toolNames.get(toolId) ?? toolId),
});

// What each queued or running job needs, so that no toolkit or engine part
// it uses is removed, or switched for another variant, under it; an update
// keeps the old build until no job needs it (see methods/toolkits.ts).
function runsInUse(): RunNeeds[] {
  return runNeeds(tools.underWay(), {
    nameOf: (toolId) => toolNames.get(toolId),
    requires: (toolId) => requirements.get(toolId) ?? [],
    catalog: publishedParts,
  });
}
function toolkitInUse(id: ToolkitId): string | null {
  return inUseWords(runsInUse().filter((run) => run.toolkits.includes(id)));
}
function partInUse(id: string): string | null {
  return inUseWords(runsInUse().filter((run) => run.parts.includes(id)));
}
const sweepOldBuilds = () => {
  toolkits
    .sweep()
    .catch((error) => console.error('[toolkits] sweeping failed:', error));
  installedEngines
    .sweep()
    .catch((error) => console.error('[engines] sweeping failed:', error));
};
tools.on('job-updated', (job) => {
  if (job.status !== 'queued' && job.status !== 'running') sweepOldBuilds();
});
sweepOldBuilds();

// The settings each tool was last run with, of those it says are worth
// remembering: run again from the launcher with them.
const toolLaunches = loadLaunches();
const toolSettings = new ToolSettings(
  path.join(userData, 'tool-settings.json'),
  {
    launchOf: (toolId) => toolLaunches.get(toolId),
    optionsOf: (toolId) => tools.optionsOf(toolId),
  },
);

// Tool sessions, listed in History and opened again from there.
// A password typed in a tool is never saved with one.
const toolOptions = loadOptions();
const sessions = new SessionStore(path.join(userData, 'sessions.db'), {
  secretKeys: (toolId) => secretKeys(toolOptions.get(toolId) ?? {}),
});

// Saved signatures, sealed with a key the Keychain wraps.
const signatures = new SignatureStore({
  dir: path.join(userData, 'signatures'),
  sealer: {
    available: () => safeStorage.isAsyncEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptStringAsync(text),
    decrypt: async (data) =>
      (await safeStorage.decryptStringAsync(data)).result,
  },
  reencode: reencodePng,
});
// Tools' runs read signatures' pictures from it too, as Sign PDF does.
serveSignatures(signatures);

// Plays finished downloads in the app, rewrapping or re-encoding what
// Chromium can't play as it is.
const ffmpegTools = () => {
  const found = resolveFfmpeg(toolkitStore);
  return found ? { ffmpeg: found.ffmpeg, ffprobe: found.ffprobe } : null;
};

const player = new Player({
  getFfmpeg: ffmpegTools,
  cacheDir: path.join(userData, 'playback'),
  onProgress: (progress) =>
    mainWindow?.webContents.send(IPC.playbackProgress, progress),
});

let mainWindow: BrowserWindow | null = null;

// Every change to a toolkit (progress, install, removal) reaches the page.
toolkits.on('changed', (list) => {
  mainWindow?.webContents.send(IPC.toolkitsChanged, list);
  sendEngines();
  // An engine downloaded or removed: what the launcher holds may run now.
  launcher?.macChanged();
});
externalTools.on('changed', (status) =>
  mainWindow?.webContents.send(IPC.externalToolsChanged, status),
);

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
});

// The app is light only, so the window's material, its native menus and its
// controls stay light even when macOS is in Dark Mode.
nativeTheme.themeSource = 'light';

/**
 * Tests can run the app out of sight: no window on screen and no Dock
 * icon, the page still drawing and running at full speed so they can drive
 * it. Development builds only, when OFFLANE_HIDDEN is 1.
 */
const hidden = !app.isPackaged && process.env.OFFLANE_HIDDEN === '1';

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
 * Record Audio's System Audio and Both: the Mac's own sound, given only to
 * the main window's page, asking at a click (see media/systemAudio.ts).
 * Anything else that asks for the screen is refused.
 */
function allowSystemAudioOnly() {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const answer = systemAudioAnswer(request, {
      origin: pageOrigin,
      mainFrame: mainWindow?.webContents.mainFrame ?? null,
      macos: process.getSystemVersion(),
    });
    try {
      callback(answer);
    } catch {
      // The frame went (the window closed) while it asked: nothing to give.
    }
  });
}

/** Whether a tool's canvas is on screen, so Cmd +, − and 0 go to it. */
let canvasShown = false;
pageIpc.on(APP_IPC.canvasShown, (_event, shown: unknown) => {
  canvasShown = shown === true;
});

/**
 * The Dock icon is the window's: without one the app has none, and only the
 * launcher runs. It stays when the launcher couldn't be opened (turned off,
 * or its hotkey taken), as there would be no way back to the app.
 */
const updateDock = (): void => {
  if (process.platform !== 'darwin' || hidden || quitting) return;
  if (!mainWindow && launcher?.reachable()) {
    app.dock?.hide();
  } else if (!app.dock?.isVisible()) {
    void app.dock?.show().then(() => {
      // macOS goes back to the app's own icon.
      if (devIcon) app.dock?.setIcon(devIcon);
    });
  }
};

/** Asking before quitting by choice: one question at a time. */
let askingToQuit = false;

/**
 * Cmd+Option+Q, quitting by choice: with tool jobs under way, asks first,
 * Cancel chosen by default, as quitting cancels them. Not for a restart of
 * the app in development (SIGTERM), shutting down or logging out, which
 * quit as they always have.
 */
const quitByChoice = async (): Promise<void> => {
  const question = quitQuestion(tasksRunning(tools.list()));
  if (!question) return app.quit();
  if (askingToQuit) return;
  askingToQuit = true;
  try {
    const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    const { response } = window
      ? await dialog.showMessageBox(window, { type: 'warning', ...question })
      : await dialog.showMessageBox({ type: 'warning', ...question });
    if (quitChosen(response)) app.quit();
  } finally {
    askingToQuit = false;
  }
};

/** Cmd+Q, and Cmd+W with nothing left to close: the window goes, and the
 *  launcher and any work under way carry on. Without the launcher, quits. */
const closeToLauncher = (): void => {
  // Pressed in the launcher, it only puts that away.
  if (launcher?.dismiss()) return;
  if (launcher?.reachable()) mainWindow?.close();
  else app.quit();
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
    // this is an official build (see shared/brand.ts).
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
    },
    frame: false,
    ...(hidden && { show: false, paintWhenInitiallyHidden: true }),
  });
  const window = mainWindow;
  updateDock();
  if (fill) window.maximize();

  // Cmd+W (Ctrl+W elsewhere) belongs to the page, which closes a tab or, with
  // only the pinned Home tab left, the app; so do Cmd+H, which shows Home,
  // and Cmd+, which shows Settings.
  // Without this the menu's Close Window and Hide shortcuts would take the
  // keys first. Hide stays in the app menu, and Cmd+Option+H still hides the
  // other apps.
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
    if (mainWindow === window) mainWindow = null;
    updateDock();
  });
  // Shown, or new: the Dock's bar is set on it as things stand.
  window.on('show', () => dockProgress.windowShown());
  window.on('close', () => dockProgress.windowClosing());
  window.once('ready-to-show', () => dockProgress.windowShown());

  window.loadURL(pageUrl);
};

// How each run last stood, so its session in History is only updated
// when that changes, not on every tick of progress.
const runStatuses = new Map<string, SessionStatus>();
const recordRun = (id: string, status: SessionStatus) => {
  if (runStatuses.get(id) === status) return;
  runStatuses.set(id, status);
  try {
    if (sessions.setJobStatus(id, status)) {
      mainWindow?.webContents.send(IPC.sessionsChanged, null);
    }
  } catch (error) {
    console.error('[sessions] status update failed:', error);
  }
};

// The work under way, as a bar on the Dock icon, which only the main
// window has (macOS).
const dockProgress = new DockProgress(() =>
  process.platform === 'darwin' ? mainWindow : null,
);
const updateDockProgress = () =>
  dockProgress.update(underWay(tools.list(), manager.list()));

// Download progress goes to the page as it happens.
manager.on('job-updated', (job) => {
  mainWindow?.webContents.send(IPC.jobUpdated, job);
  recordRun(job.id, downloadStatus(job.status));
  updateDockProgress();
});
manager.on('job-removed', (id) => {
  mainWindow?.webContents.send(IPC.jobRemoved, id);
  updateDockProgress();
});
tools.on('job-updated', (job) => {
  mainWindow?.webContents.send(IPC.toolJobUpdated, job);
  recordRun(
    job.id,
    job.status === 'queued' ? 'running' : (job.status as SessionStatus),
  );
  updateDockProgress();
});
tools.on('job-removed', (id) => {
  mainWindow?.webContents.send(IPC.toolJobRemoved, id);
  updateDockProgress();
});

// Everything the app keeps on this computer, for Settings › Storage, and
// how each kind is cleared: always by the part of the app that owns it.
const sendSessionsChanged = () =>
  mainWindow?.webContents.send(IPC.sessionsChanged, null);

/** Finished downloads' files, and what tools saved since launch. */
function savedFiles(): string[] {
  const downloads = manager
    .list()
    .flatMap((job) =>
      job.status === 'completed' && job.outputPath ? [job.outputPath] : [],
    );
  const outputs = tools.list().flatMap((job) => tools.outputsOf(job.id));
  return [...new Set([...downloads, ...outputs])].filter((file) => {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

// The packaged app's bundle id (see shared/brand.ts).
const bundleIds = [brand.appBundleId];
const inventory = new StorageInventory({
  userData,
  home: homedir(),
  saveFolder: () => settings.get().downloadDir,
  savedFiles,
  systemFiles:
    process.platform === 'darwin'
      ? [
          ...bundleIds.flatMap((id) => [
            path.join(homedir(), 'Library', 'Preferences', `${id}.plist`),
            path.join(
              homedir(),
              'Library',
              'Saved Application State',
              `${id}.savedState`,
            ),
          ]),
          app.getPath('logs'),
        ]
      : [app.getPath('logs')],
  actions: {
    // The person's own files go to the Trash, never straight to deletion,
    // and their downloads come off the list with them.
    'saved-files': async () => {
      const files = savedFiles();
      for (const file of files) await shell.trashItem(file);
      for (const job of manager.list()) {
        if (job.outputPath && files.includes(job.outputPath)) {
          manager.remove(job.id);
        }
      }
    },
    toolkits: async () => {
      for (const toolkit of toolkits.list()) {
        if (toolkit.installed?.source === 'user') {
          await toolkits.remove(toolkit.id);
        }
      }
    },
    history: () => {
      sessions.clear();
      sendSessionsChanged();
    },
    'download-list': () => manager.clearFinished(),
    'tool-results': () => tools.clearFinished(),
    'unfinished-downloads': () => manager.discardUnfinished(),
    ...(process.platform === 'darwin' && {
      launcher: () => launcher?.reset(),
      'clipboard-history': () => launcher?.clearClipboard(),
    }),
    settings: () => {
      settings.reset();
      externalTools.reset();
      toolSettings.clear();
    },
    signatures: () => signatures.erase(),
    lookups: () => manager.clearProbeCache(),
    playback: () => player.clearCache(),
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
  },
});

/** Recordings made in the page, kept in the system's temporary folder
 *  until a tool has run on them (see tools/recordings.ts). */
const recordings = new Recordings(path.join(tmpdir(), 'offlane-recordings'));

/** Tools' previews (see ToolQueue.preview), each deleted once the page has
 *  it; anything left from before is cleared at launch. */
const previewDir = path.join(userData, 'previews');
rmSync(previewDir, { recursive: true, force: true });

// The tool list callers read: each tool's manifest, and why this Mac can't
// run it now.
const toolGroups = loadGroups();
const toolAccepts = loadAccepts();

// The one table of methods the main window's page and the launcher's both
// call, each limited to its own channels.
const registry = new Registry();

const mainIpc = registerIpc({
  ipcMain: pageIpc,
  registry,
  manager,
  player,
  sessions,
  recordings,
  catalog: {
    about: (toolId) => {
      const name = toolNames.get(toolId);
      return name
        ? {
            name,
            group: toolGroups.get(toolId) ?? '',
            accepts: toolAccepts.get(toolId)?.accepts ?? [],
          }
        : undefined;
    },
    macReason: (toolId) => macReason(toolId)?.words ?? null,
    missingToolkit: (toolId) => {
      const missing = (requirements.get(toolId) ?? []).find(
        (id) => !toolkits.isInstalled(id),
      );
      return missing ? toolkitNames[missing] : null;
    },
  },
  systemAudioReason: () => systemAudioReason(process.getSystemVersion()),
  previewFile: (file) => previewFile(ffmpegTools(), file),
  ffmpeg: () => ffmpegTools()?.ffmpeg ?? null,
  ffprobe: () => ffmpegTools()?.ffprobe ?? null,
  tools,
  settings,
  toolkits,
  externalTools,
  storage: inventory,
  toolSettings,
  secrets: pdfSecrets(),
  previewDir,
  appOrigin: pageOrigin,
  getMainWindow: () => mainWindow,
});
// What tools' pages are told of this Mac; Settings open from a fixed list.
registerMacIpc({
  ipcMain: pageIpc,
  registry: mainIpc.registry,
  ipcHandle: mainIpc.ipcHandle,
  appOrigin: pageOrigin,
  capabilities: macCapabilities,
  tools: macTools,
  openExternal: (url) => shell.openExternal(url),
  // A speech language from Apple, through macOS's engine, only when a
  // person presses Download for it; then this Mac is asked again.
  speechLanguages: new SpeechLanguages({
    languages: () =>
      macChoices(macCapabilities.current())['speech-languages'] ?? [],
    install: (language) =>
      engines
        .run('speech', MACOS, {
          command: 'speech-language',
          input: { language, install: true },
        })
        .then((answer) => answer.status),
    ended: () => macCapabilities.refresh(),
  }),
});
// The engines each tool offers, for its Engine option.
registerEngineIpc({
  registry: mainIpc.registry,
  ipcHandle: mainIpc.ipcHandle,
  engines,
  downloads: engineDownloads,
});
// Saved signatures, for signing PDFs.
registerSignaturesIpc({
  registry: mainIpc.registry,
  ipcHandle: mainIpc.ipcHandle,
  store: signatures,
});

// PDFs open on the main window's pages, named there by id (see pdf/docs.ts).
// The reader that opens them starts on first use. Their pages' pictures
// are served over pdf:// (see pdf/pictures.ts), and dropped with them.
const pdfDocs: PdfDocs = new PdfDocs({
  reader: pdfReader,
  resolve: (token) => sessions.filePath(token),
  changed: (id) => {
    pdfPictures.forget(id);
    pdfLooks.forget(id);
  },
  secrets: pdfSecrets(),
});
const pdfPictures = new PdfPictures({ docs: () => pdfDocs, reader: pdfReader });
// How making one smaller would come out, looked at in a job of its own.
const pdfLooks = new PdfLooks({
  docs: () => pdfDocs,
  passwordOf: (owner, id) => pdfSecrets().forDoc(owner, id),
  jobs: pdfJobs,
});
// Pages dragged or copied out of a PDF screen, as a PDF made first in the
// temporary folder and kept there a day.
const pdfOut = new PdfOut({
  docs: () => pdfDocs,
  passwordOf: (owner, id) => pdfSecrets().forDoc(owner, id),
  jobs: pdfJobs,
  dir: path.join(tmpdir(), 'offlane-pages'),
});
pdfOut.sweep().catch(() => {});
const pdfIpc = registerPdfIpc({
  registry: mainIpc.registry,
  ipcHandle: mainIpc.ipcHandle,
  handleFrom: fromOrigin(pageOrigin, pageIpc).handleFrom,
  docs: pdfDocs,
  secrets: pdfSecrets(),
  pictures: pdfPictures,
  reveal: (file) => shell.showItemInFolder(file),
  looks: pdfLooks,
  openAddress: (address) => shell.openExternal(address),
  out: pdfOut,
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
  locale: () => app.getSystemLocale(),
});
// What a page had open is let go of when it goes, whichever page it was.
app.on('web-contents-created', (_event, contents) => pdfIpc.watch(contents));

// Started again: its window comes forward, or opens, if only the launcher
// was running. Not when it was only to start in the background, or before
// the first window is made.
app.on('second-instance', async (_event, argv) => {
  if (hidden || quitting || !app.isReady() || argv.includes('--background'))
    return;
  if (!mainWindow) createWindow();
  // Until the Dock icon is back, the app can't come to the front.
  await app.dock?.show();
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  app.focus({ steal: true });
});

// In development, `npm start` may go without telling the app (killed, say).
// It would live on unseen, and keep the next `npm start` from starting.
if (!app.isPackaged && process.platform !== 'win32' && process.ppid > 1) {
  const startedBy = process.ppid;
  setInterval(() => {
    if (process.ppid !== startedBy && !quitting) app.quit();
  }, 1000).unref();
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Asked once now, and again on coming back to the app after a while, as
  // its settings may have changed meanwhile.
  macCapabilities.refresh();
  app.on('browser-window-focus', () => macCapabilities.refreshIfStale());
  if (hidden) app.dock?.hide();
  else if (devIcon && process.platform === 'darwin') app.dock?.setIcon(devIcon);
  protocol.handle('app', serveRenderer);
  protocol.handle('media', (request) => player.handle(request));
  // Only the main window's page opens PDFs, so only its PDFs are drawn.
  protocol.handle('pdf', (request) => {
    const owner = mainWindow ? localOwner(mainWindow.webContents.id) : null;
    return request.url.startsWith(appLookBase)
      ? pdfLooks.serve(request, owner)
      : pdfPictures.serve(request, owner);
  });
  void player.clearCache();
  allowMicrophoneOnly();
  allowSystemAudioOnly();
  // Started in the background: only the launcher, unless it can't be had.
  const background =
    process.argv.includes('--background') ||
    (process.platform === 'darwin' && startedAtLogin(app));
  if (!background) createWindow();
  // The launcher (./launcher): its floating panel, created hidden, and
  // the ⌥Space hotkey that shows it.
  launcher = startLauncher({
    ipcMain: pageIpc,
    registry,
    isQuitting: () => quitting,
    externalTools,
    getMainWindow: () => mainWindow,
    createMainWindow: createWindow,
    manager,
    tools,
    getSaveFolder: () => settings.get().downloadDir,
    savedFiles,
    sessions,
    previewFile: (file) => previewFile(ffmpegTools(), file),
    ffmpegTools,
    // A held PDF's pages, or that it is locked, from the PDF reader.
    readPdf: pdfFound,
    sessionsChanged: () =>
      mainWindow?.webContents.send(IPC.sessionsChanged, null),
    // Only those the engine a run would use needs: none of FFmpeg's on
    // macOS's media engine.
    missingToolkit: (toolId, engine, names) => {
      const missing = toolkitsForRun(
        requirements.get(toolId) ?? [],
        engine,
        { inputs: names, attachments: {} },
        engines.offersFor(toolId),
      ).find((id) => !toolkits.isInstalled(id));
      return missing ? toolkitNames[missing] : null;
    },
    // Rows of tools this Mac can't run are dimmed with why; a language
    // only it can give is the person's own, from its lists.
    mac: {
      state: () => macCapabilities.current(),
      offers: (toolId) => engines.offersFor(toolId),
      first: (toolId, area) =>
        engines.first(area, toolNames.get(toolId) ?? toolId),
      reason: macReason,
      preferred: () => app.getPreferredSystemLanguages(),
    },
    toolSettings,
    storeFile: path.join(userData, 'launcher.json'),
    appOrigin: pageOrigin,
  });
  if (process.platform === 'darwin') {
    setAppMenu(displayName, {
      close: closeToLauncher,
      quit: () =>
        void quitByChoice().catch((error) => {
          console.error('[quit] asking failed:', error);
          app.quit();
        }),
    });
  }
  if (background && !launcher?.reachable()) createWindow();
  // Held in the launcher; with it off, the window is brought forward.
  openedFiles.ready((files) => {
    if (hidden || quitting || launcher?.take(files)) return;
    if (!mainWindow) createWindow();
    mainWindow?.show();
    app.focus({ steal: true });
  });
  updateDock();
  manager.start();
  recordings.sweep();
  // In the same turn as the window is made, so it is done before the page
  // can ask for a recording left unfinished.
  recordings.recover();
  // Older sessions' History pictures, made again once at the larger size.
  void refreshThumbnails({
    sessions,
    preview: async (token) => {
      const file = sessions.filePath(token);
      if (!file) return null;
      const made = await previewFile(ffmpegTools(), file);
      sessions.setPreview(token, made);
      return made;
    },
    fit: async (dataUrl) => {
      const tools = ffmpegTools();
      return tools ? fitPicture(tools.ffmpeg, dataUrl) : null;
    },
    changed: () => mainWindow?.webContents.send(IPC.sessionsChanged, null),
  }).catch((error) => console.error('[thumbnails] refresh failed:', error));
  // Newer toolkit builds, when the app has a signed feed of them.
  toolkits
    .checkForUpdates()
    .catch((error) => console.error('[toolkits] update check failed:', error));

  // On macOS, clicking the Dock icon with the main window closed opens it
  // again. Not by counting windows: the launcher's hidden panel is always
  // one.
  app.on('activate', () => {
    if (!mainWindow) createWindow();
  });
});

/** The launcher, once started (null off macOS and in hidden test runs). */
let launcher: Launcher | null = null;

/** Quitting: once before-quit has begun its steps, and once they are
 *  done (see below). */
let quitting = false;
let quitStepsDone = false;

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  // Quitting, Electron closes the windows and quits without this event;
  // it comes anyway when the quit began with a SIGTERM (as `npm start`
  // sends to restart the app once main is rebuilt), and Electron then goes
  // no further. Its own steps (see before-quit) are done by then.
  if (quitStepsDone) {
    app.exit(0);
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Downloads stop before the app does: yt-dlp and ffmpeg run in their own
// process group, so they would otherwise keep writing after it's gone.
// Their .part files stay, and the jobs resume on the next launch.
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  // However the steps below go, the app is gone soon after Cmd+Q: never a
  // closed window with the app still in the Dock.
  setTimeout(() => {
    console.error('[quit] still running after 8s; exiting');
    app.exit(0);
  }, 8000);
  // A step that fails is logged, and quitting carries on.
  const step = (name: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      console.error(`[quit] ${name} failed:`, error);
    }
  };
  // The launcher's hotkey goes first, so other apps can have it at once.
  step('hotkeys', unregisterHotkeys);
  // What the launcher learnt this session, written now rather than lost.
  step('launcher', () => launcher?.store.flush());
  // Scripts it ran, and what they started, are stopped.
  step('scripts', () => launcher?.stopScripts());
  // Toolkit installs stop, and start again on the next launch.
  step('toolkits', () => toolkits.suspendAll());
  // So do engine downloads, keeping what they had.
  step('engines', () => installedEngines.suspendAll());
  // Tool jobs are cancelled outright; their unfinished outputs are deleted.
  step('tools', () => tools.stopAll());
  // A model still writing is ended outright: it would hold 4 GB.
  step('llama', () => llama.stop());
  // A translation under way stops with its worker.
  step('translation', () => mozillaTranslation.stop());
  void manager
    .shutdown()
    .catch((error) => console.error('[quit] downloads failed:', error))
    .finally(() => {
      step('settings', () => settings.flush());
      step('tool settings', () => toolSettings.flush());
      step('sessions', () => sessions.close());
      quitStepsDone = true;
      app.quit();
    });
});

// Cmd+W with only the pinned Home tab left.
pageIpc.on(APP_IPC.quit, closeToLauncher);

/**
 * The name of the person signed in to this computer, for the sidebar: their
 * full name on macOS (as in System Settings), else their account name.
 */
const userName = (() => {
  try {
    if (process.platform === 'darwin') {
      const full = execFileSync('id', ['-F'], { encoding: 'utf8' }).trim();
      if (full) return full;
    }
  } catch {
    // No full name to be had; the account name will do.
  }
  return userInfo().username;
})();

pageIpc.handle(APP_IPC.userName, () => userName);
pageIpc.handle(APP_IPC.version, () => app.getVersion());

// Shows a native context menu at the pointer and answers with the id of the
// chosen item, or null if it was dismissed. The page's lines are checked
// first: a menu that isn't one is never shown.
pageIpc.handle(APP_IPC.contextMenu, (event, given: unknown) => {
  const lines = menuLines(given);
  const window = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  return new Promise<string | null>((resolve) => {
    const template = lines.map(
      (line): MenuItemConstructorOptions =>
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

/** A download's status, as its session in History shows it. */
function downloadStatus(status: JobStatus): SessionStatus {
  if (status === 'completed') return 'done';
  if (status === 'canceled') return 'cancelled';
  if (status === 'paused' || status === 'failed') return status;
  return 'running';
}
