import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  app,
  type BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  nativeImage,
  Notification,
  powerMonitor,
  safeStorage,
  shell,
  systemPreferences,
  type Tray,
} from 'electron';

import { brand } from '../../shared/brand';
import { Throttle } from '../../shared/throttle';

import { sameAlias } from '../../shared/launcher/bindings';
import {
  CLIP_IMAGE_TOOLS,
  type ClipboardSettings,
  isBundleId,
  isRetention,
  MAX_EXCLUDED,
  THUMBNAIL_PX,
} from '../../shared/launcher/clipboard';
import { scriptIdOf } from '../../shared/launcher/scripts';
import { snippetIdOf } from '../../shared/launcher/snippets';
import { hostOf } from '../../shared/launcher/urls';
import { handBackName } from '../../shared/launcher/window';
import { MAX_HELD } from '../../shared/launcher/held';
import { readSettings } from '../../shared/launcher/params';
import {
  type CantRun,
  cantRun,
  launchEngine,
} from '../../shared/launcher/cantRun';
import {
  type Launch,
  type LaunchMac,
  withLanguages,
} from '../../shared/launcher/launch';
import type { EngineArea, EngineOffer } from '../../shared/engines';
import {
  macChoices,
  type MacState,
  type Reason,
} from '../../shared/helper/reasons';
import { setConfirmTime } from '../../shared/launcher/confirm';
import { isValidAccelerator } from '../../shared/launcher/hotkey';
import {
  LAUNCHER_IPC,
  type LauncherContext,
  type LauncherSettingsPatch,
  type LauncherSettingsState,
} from '../../shared/launcher/types';
import type { FileKind } from '../../shared/fileKinds';
import type { FilePreview } from '../../shared/types';
import type { DownloadManager } from '../downloads/manager';
import type { ExternalTools } from '../engine/external';
import type { SessionStore } from '../storage/sessions';
import type { ToolSettings } from '../storage/tool-settings';
import type { ToolQueue } from '../tools/queue';
import { resolveOutputs } from '../tools/outputs';
import { loadLaunches, loadNames } from '../tools/registry';
import {
  registerHotkey,
  setHotkeysSuspended,
  unregisterHotkey,
} from './hotkey';
import { registerLauncherIpc, registerLauncherSettingsIpc } from './ipc';
import {
  AppIndex,
  DEFAULT_EXTRA_APPS,
  defaultRoots,
  scanApps,
} from './providers/apps';
import {
  type ActionDeps,
  enabledExternal,
  nameOfItem,
  openFilesInTool,
  openInMainWindow,
  readyTools,
  reveal,
  runHotkey,
  toolsForFiles,
  usedFor,
} from './actions';
import { LauncherDatabase } from './database';
import type { KeySealer } from './db';
import { ItemBindings, ItemHotkeys } from './features/bindings';
import { Pins } from './features/pins';
import { Hints } from './features/hints';
import {
  removeOldImageFiles,
  writeImageFile,
} from './features/clipboard/exports';
import { ClipboardFeature, SWEEP_JOB } from './features/clipboard/feature';
import { ClipHistory } from './features/clipboard/history';
import { ClipboardView } from './features/clipboard/view';
import { ClipboardWatcher } from './features/clipboard/watcher';
import { Quicklinks } from './features/quicklinks';
import { ScriptCommands } from './features/scripts';
import { Snippets } from './features/snippets';
import { recordQuickRun } from './features/quickHistory';
import { QuickRuns } from './features/quickrun';
import { SystemCommands } from './features/system';
import { Timers } from './features/timers';
import { CopiedLink } from './copiedLink';
import { openAtLogin, setOpenAtLogin } from './loginItem';
import { launcherNative } from './native';
import {
  describeHeld,
  Facts,
  LOOKED_AT,
  lookedKinds,
  type ReadPdf,
} from './facts';
import { valuesOf } from './heldRun';
import { handBack } from './handBack';
import { actionsFor, LEARN_MS, launcherPaths } from './windowActions';
import { registerWindowIpc } from './windowIpc';
import { FOLDER_LEVELS, FOLDER_MS, scanFolder } from './folders';
import { Held } from './held';
import { Intake } from './intake';
import { CopiedThings, type PasteClipboard, readPasted } from './pasted';
import { PastedImages } from '../pageFiles';
import { readClipboardPng } from '../clipboardPng';
import { type NoteWindow, RunNotes } from './notify';
import { Permissions } from './permissions';
import { copyFiles } from '../clipboardFiles';
import { electronFiles } from '../electronClipboard';
import { Selection } from './selection';
import { FileSearch } from './providers/files';
import {
  askForFinder,
  FinderSelection,
  finderSelection,
} from './providers/finder';
import { ActionHotkeys } from './actionHotkey';
import { Pill } from './pill';
import { pillView } from '../../shared/launcher/pill';
import { addSearch } from '../../shared/launcher/pastSearches';
import { ICON_PX, IconCache, makeAppIcon } from './providers/icons';
import { drawWithScript, SystemIcons } from './providers/systemIcons';
import { newestFiles, Outputs } from './providers/outputs';
import { RecentFiles, screenshotsFolder } from './providers/recent';
import { AppUsage } from './providers/usage';
import { AppSearch } from './search';
import { Scheduler } from './scheduler';
import { LauncherStore } from './store';
import { createTray, TrayClock } from './tray';
import { TRAY_OUTPUTS, trayMenu } from './trayMenu';
import { Views } from './views';
import { createPanel, launcherOrigin, type PanelControl } from './window';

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
  /** What this Mac can do, for the tools that use macOS itself: their rows
   *  are dimmed with why one can't run, and a language only the Mac can
   *  give is chosen from its lists. */
  mac?: LauncherMac;
  /** The settings each tool was last run with, to run with again. */
  toolSettings?: Pick<ToolSettings, 'get' | 'note'>;
  /** Where the launcher keeps what it remembers: userData/launcher.json.
   *  Its caches go beside it, in userData/launcher/. */
  storeFile: string;
  /** What every URL of the main window's page starts with: only it may
   *  change the launcher's settings. */
  appOrigin: string;
}

/** What the launcher is told of this Mac, by main, which keeps it. */
export interface LauncherMac {
  state(): MacState;
  /** The engines a tool's Engine option offers here; none without one. */
  offers(toolId: string): EngineOffer[];
  /** The engine `area`'s work runs on for a tool whose Engine option is
   *  for other work (what hears Burn In Subtitles' speech). */
  first?(toolId: string, area: EngineArea): EngineOffer | null;
  /** Why macOS can't run a tool that has no Engine option, if it can't. */
  reason(toolId: string): Reason | null;
  /** The languages the person reads, in the system's order. */
  preferred(): readonly string[];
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

/** The least time between two updates of the runs shown in the panel. */
const JOBS_MS = 250;

/** The most files read directly inside a folder given, of every kind
 *  together: past that only the first of each kind are offered. */
const TOP_FILES = 10_000;

/** How long recording a new hotkey may keep every hotkey suspended, at
 *  most, should the Settings window never say it's done. */
const MAX_RECORDING_MS = 60_000;

/**
 * Starts the launcher: what it remembers and its settings, its messages to
 * and from the launcher page and Settings, and, while it is turned on, its
 * panel and hotkey. macOS only for now. In the tests' hidden mode
 * (OFFLANE_HIDDEN=1), which runs with no window on screen, it never shows,
 * but Settings still works.
 */
export function startLauncher(deps: LauncherDeps): Launcher | null {
  if (process.platform !== 'darwin') return null;
  const hidden = !app.isPackaged && process.env.OFFLANE_HIDDEN === '1';
  const store = new LauncherStore(deps.storeFile);
  // The second ↵ takes as long as the person chose.
  setConfirmTime(store.getSettings().confirmSeconds * 1000);

  /** What a notification couldn't say. */
  let unsaid: string | null = null;
  /** The panel while the launcher is on; null while it's off. */
  let panel: PanelControl | null = null;
  /** The hotkey held now, and whether macOS gave it to us. */
  let held: { accelerator: string; ok: boolean } | null = null;
  /** The menu bar icon, while the launcher is on and it is wanted. */
  let tray: Tray | null = null;
  /** The installed apps, while the launcher is on. */
  let apps: AppIndex | null = null;
  /** Where its caches and its database are. */
  const launcherDir = path.join(path.dirname(deps.storeFile), 'launcher');
  const appsFile = path.join(launcherDir, 'apps-index.json');
  const roots = defaultRoots();
  // How much macOS says each app is used, to order those suggested.
  const usage = new AppUsage();
  // The apps found for the page this show: forgotten each time it hides.
  const appSearch: AppSearch = new AppSearch(
    () => apps?.list() ?? [],
    () => ({ ...store.learnt(), aliases: bindings.aliases() }),
    Date.now,
    () => usage.current(),
    () => pins.state(),
  );
  // Files by name, sent to the page as Spotlight finds them.
  const files = new FileSearch((chunk) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(LAUNCHER_IPC.results, chunk);
  });
  // The views open in the panel.
  const views = new Views((patch) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(LAUNCHER_IPC.viewPatch, patch);
  });
  // The files Offlane made lately.
  const outputs = new Outputs(deps.savedFiles);
  const sendContext = (context: LauncherContext) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(LAUNCHER_IPC.context, context);
  };
  // The tools that can do their work: the only ones offered anywhere in
  // the launcher. Known at start, so its lists never change as it shows.
  const ready = readyTools(deps.tools.connected());
  // How each tool is offered for held files.
  const loaded = loadLaunches();
  const optionsOf = (toolId: string) => deps.tools.optionsOf(toolId);
  // This Mac's languages, for a language only it can give.
  const launchMac = (): LaunchMac | undefined =>
    deps.mac && {
      choices: macChoices(deps.mac.state()),
      preferred: deps.mac.preferred(),
    };
  // Each tool's launch, with its choices of language as this Mac has them
  // now (Translate's "Translate to French"). Made once for each answer of
  // the Mac and order of the person's languages: naming and sorting dozens
  // of languages for every row of every hold would be slow.
  let made: { key: unknown; preferred: string; launches: Map<string, Launch> } =
    { key: null, preferred: '', launches: new Map() };
  const launches = {
    get: (toolId: string): Launch | undefined => {
      const launch = loaded.get(toolId);
      const options = launch?.languages && optionsOf(toolId);
      if (!launch || !options || !deps.mac) return launch;
      const key = deps.mac.state();
      const preferred = deps.mac.preferred().join(',');
      if (made.key !== key || made.preferred !== preferred) {
        made = { key, preferred, launches: new Map() };
      }
      let one = made.launches.get(toolId);
      if (!one) {
        const mac = launchMac();
        one = mac ? withLanguages(launch, options, mac) : launch;
        made.launches.set(toolId, one);
      }
      return one;
    },
  };
  // Why this Mac can't run a tool now: its rows are dimmed with it.
  const cantRunOf = (toolId: string): CantRun | null => {
    const mac = deps.mac;
    const options = optionsOf(toolId);
    if (!mac || !options) return null;
    return cantRun({
      options,
      offers: mac.offers(toolId),
      macReason: mac.reason(toolId),
      values: quickRuns.valuesFor({ toolId }),
      mac: mac.state(),
      ...(mac.first && { speech: mac.first(toolId, 'speech') }),
    });
  };
  // The toolkit a run from here would need and hasn't, on the engine it
  // would use for these files (see launchEngine).
  const missingToolkitOf = (
    toolId: string,
    names: readonly string[] = [],
  ): string | null => {
    const options = optionsOf(toolId);
    const engine =
      options && deps.mac
        ? launchEngine({
            toolId,
            options,
            offers: deps.mac.offers(toolId),
            values: quickRuns.valuesFor({ toolId }),
            names,
          })
        : null;
    return deps.missingToolkit?.(toolId, engine, names) ?? null;
  };
  // What is known of held files: their size, length and picture size.
  const facts = new Facts({
    ffmpeg: deps.ffmpegTools ?? (() => null),
    pdf: deps.readPdf,
  });
  // What the launcher holds, and the rows offered for it. The page is told
  // names and rows; the paths stay here.
  // What the rows for files are worked out from, wherever they were given:
  // held here, or dropped on the main window.
  const rowDeps = {
    toolsFor: (kinds: FileKind[]) =>
      toolsForFiles(kinds, { externalTools: deps.externalTools, store, ready }),
    launchOf: (toolId: string) => launches.get(toolId),
    usedFor: (kind: FileKind) => usedFor(kind, { store }),
    lastFor: (kind: FileKind) => store.lastKind(kind),
    // What a run would use: what was remembered of the last.
    detailOf: (toolId: string) => {
      const launch = launches.get(toolId);
      const values = launch?.detail && quickRuns.valuesFor({ toolId });
      return (values && launch?.detail?.(values)) || undefined;
    },
    missingToolkit: missingToolkitOf,
    cantRun: cantRunOf,
    // What the person pinned for a kind of file comes first; what they hid
    // isn't offered.
    pinnedFor: (kind: FileKind) => pins.pinnedFor(kind),
    hiddenActions: () => pins.hiddenActions(),
  };
  const holding = new Held({
    ...rowDeps,
    push: (state) => {
      if (!panel || panel.window.isDestroyed()) return;
      panel.window.webContents.send(LAUNCHER_IPC.held, state);
    },
    look: (files, signal, tell) =>
      void describeHeld(files, {
        facts,
        signal,
        tell,
        picture: async (image) =>
          (
            await nativeImage.createThumbnailFromPath(image, {
              width: 64,
              height: 64,
            })
          )
            .resize({ height: 64, quality: 'best' })
            .toDataURL(),
      }).catch((error) =>
        console.warn('[launcher] Couldn’t look at what is held:', error),
      ),
    released: () => facts.clear(),
    // Everything in a folder's subfolders, five levels down, as much as
    // can be held at once.
    scanDeep: (folder, signal) =>
      scanFolder(folder, {
        levels: FOLDER_LEVELS,
        limit: MAX_HELD,
        ms: FOLDER_MS,
        signal,
      }),
    againFor: (kind, paths) => quickRuns.againFor(kind, paths),
    readTyped: (text, kind, facts, count) =>
      readSettings(text, {
        kind,
        facts,
        count,
        optionsOf,
        launchOf: (toolId) => launches.get(toolId),
      }),
    linkTool: () =>
      enabledExternal(deps.externalTools).includes('ytdlp')
        ? { id: 'download-video', name: 'Download Video' }
        : null,
  });
  // What is selected in Finder, asked on each show if that is turned on, and
  // held as it is found.
  const finder = new FinderSelection(
    () => store.getSettings().useFinderSelection,
    // Never in place of what is held already: a file held with ⇥ while
    // Finder was still answering stays.
    (paths, kinds) => {
      if (holding.asksFinder()) holding.hold(paths, 'finder', { kinds });
    },
    () => sendContext({ finder: 'refused' }),
    undefined,
    (paths) => lookedKinds(paths),
  );
  // A web link on the clipboard, looked for on each show.
  const copiedLink = new CopiedLink(
    () => clipboard.readText(),
    () => enabledExternal(deps.externalTools).includes('ytdlp'),
    (link) => sendContext({ clipboardHost: hostOf(link) }),
  );
  // Files or a picture on the clipboard, which are only looked for on each
  // show, and read when they are pasted.
  const pasteboard: PasteClipboard = {
    has: (format) => clipboard.has(format),
    filePaths: () => launcherNative()?.filePaths() ?? [],
    readPng: readClipboardPng,
    readText: () => clipboard.readText(),
    changeCount: () => launcherNative()?.changeCount() ?? null,
  };
  const copied = new CopiedThings(pasteboard, (thing) =>
    sendContext({ copied: thing }),
  );
  const pastedImages = new PastedImages(path.join(tmpdir(), 'offlane-pasted'));
  const intake = new Intake({
    held: holding,
    visible: () => current.isVisible(),
    // Finder's selection, should it answer late, isn't held over it.
    taken: () => finder.drop(),
    // What is directly inside a folder given on its own; reading a very
    // full one stops in time.
    scanTop: (folder, signal) =>
      scanFolder(folder, {
        levels: 0,
        limit: TOP_FILES,
        ms: FOLDER_MS,
        signal,
      }),
  });
  // Icons as macOS draws them. Failing that, from the app's .icns, or a Quick
  // Look thumbnail, which macOS makes 256px whatever is asked, so it's made 64px.
  const iconsDir = path.join(launcherDir, 'icons');
  const systemIcons = new SystemIcons(iconsDir, drawWithScript(ICON_PX));
  const quickLookIcon = async (appPath: string) =>
    (
      await nativeImage.createThumbnailFromPath(appPath, {
        width: 64,
        height: 64,
      })
    )
      .resize({ width: 64, height: 64, quality: 'best' })
      .toPNG();
  const icons = new IconCache(
    iconsDir,
    () => apps?.list() ?? [],
    (entry) =>
      makeAppIcon(
        entry,
        iconsDir,
        (appPath) => systemIcons.get(appPath),
        quickLookIcon,
      ),
  );

  // The page's messages are registered once, for the life of the app, so
  // they go through this stand-in, which forwards to the panel there is.
  const current: Omit<PanelControl, 'window'> = {
    show: () => panel?.show(),
    hide: () => panel?.hide() ?? Promise.resolve(),
    toggle: () => panel?.toggle(),
    isVisible: () => panel?.isVisible() ?? false,
    // The page has cleared itself after hiding: what main found for it
    // this show is forgotten, so an old id can't be run.
    // Not if the hotkey has shown it again meanwhile: what is there now was
    // found for that show.
    ready: () => {
      panel?.ready();
      if (current.isVisible()) return;
      appSearch.clear();
      files.clear();
      outputs.clear();
      copiedLink.clear();
      copied.clear();
      finder.clear();
      recent.clear();
      // A folder being looked in is held with what was found so far.
      intake.hurry();
      // Kept a minute, but nothing handed out for it can be run meanwhile.
      holding.suspend();
      views.clear();
      system.clear();
      clipboardView.clear();
      snippets.clear();
      scripts.clear();
      jobsThrottle.cancel();
      quickRuns.closed();
      // Left in the middle of pressing one.
      if (recordingTimer) stopRecording();
      // For the next show, if it's been a while.
      if (panel) void usage.refresh();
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
  // The links the person saved.
  const quicklinks = new Quicklinks({
    store,
    views,
    apps: () => apps?.list() ?? [],
    aliasTaken: (alias) =>
      Object.values(store.bindings()).some((binding) =>
        sameAlias(binding.alias, alias),
      ) || snippetOwner(alias),
    home: app.getPath('home'),
    saveFolder: deps.getSaveFolder,
    locale: () => app.getSystemLocale(),
    readClipboard: () => clipboard.readText(),
    hidePanel: () => current.hide(),
    openLink: (url) => shell.openExternal(url),
    openPath: (target) => shell.openPath(target),
    openIn: openInApp,
    defaultApp: async (url) => {
      const info = await app.getApplicationInfoForProtocol(url);
      return {
        name: info.name.replace(/\.app$/, ''),
        path: info.path,
        icon: () => info.icon.resize({ width: 36, height: 36 }).toDataURL(),
      };
    },
    chooseFile: () =>
      chooseInPanel({ properties: ['openFile', 'openDirectory'] }),
    hasHandler: (url) =>
      app.getApplicationInfoForProtocol(url).then(
        () => true,
        () => false,
      ),
  });
  /** Has the person choose something in a dialog over the panel, which is
   *  held while it is open. */
  const chooseAll = async (
    options: Electron.OpenDialogOptions,
  ): Promise<string[]> => {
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
  let choosing = false;
  const chooseInPanel = async (
    options: Electron.OpenDialogOptions,
  ): Promise<string | null> => (await chooseAll(options))[0] ?? null;
  /** Has the person choose files, which are held, or added to those held. */
  const chooseFiles = async () => {
    const chosen = await chooseAll({
      properties: ['openFile', 'multiSelections'],
    });
    if (chosen.length === 0) return;
    await intake.files(chosen, 'choose', holding.paths().length > 0);
  };
  /** The snippet with this keyword, as what has an alias is said. */
  const snippetOwner = (alias: string) => {
    const name = snippets.keywordOwner(alias);
    return name === null ? null : `The snippet “${name}”`;
  };
  // The commands for the Mac itself.
  const system = new SystemCommands({
    hidePanel: () => current.hide(),
    quit: () => app.quit(),
  });
  // What is to be done at a time.
  const scheduler: Scheduler = new Scheduler({
    load: () => store.jobs(),
    save: (jobs) => store.saveJobs(jobs),
    run: (job) =>
      job.kind === SWEEP_JOB ? void sweepClipboard() : timers.ended(job),
    changed: () => trayClock.update(),
  });
  /** Every hour: what has been kept too long, and the pictures written out. */
  const sweepClipboard = async () => {
    await clipboardFeature.sweepDue();
    await removeOldImageFiles(clipboardImages);
  };
  // The launcher's encrypted database, with a key in the Keychain: opened
  // once for every feature that keeps something in it.
  const database = new LauncherDatabase({
    dir: launcherDir,
    sealer: keychain,
  });
  // What was copied.
  const history = new ClipHistory({ database });
  const watcher = new ClipboardWatcher({
    source: {
      has: (format) => clipboard.has(format),
      readText: () => clipboard.readText(),
      readImage: readClipboardImage,
      changeCount: () => launcherNative()?.changeCount() ?? null,
    },
    history,
    thumbnail: makeThumbnail,
    frontApp: () => launcherNative()?.frontmostApp() ?? null,
    excluded: (bundleId) =>
      store
        .getSettings()
        .clipboardHistory.excludedApps.some((app) => app.bundleId === bundleId),
  });
  // Pasting into the app in front, and what macOS allows.
  const trusted = (ask: boolean) =>
    systemPreferences.isTrustedAccessibilityClient(ask);
  const selection = new Selection({
    native: launcherNative,
    trusted: () => trusted(false),
    readText: () => clipboard.readText(),
    hidePanel: () => current.hide(),
    holdHistory: (on) => watcher.hold(on),
  });
  const permissions = new Permissions({
    native: launcherNative,
    trusted,
    askFinder: () => askForFinder(),
    openUrl: (url) => shell.openExternal(url),
  });
  const clipboardFeature: ClipboardFeature = new ClipboardFeature({
    history,
    watcher,
    scheduler,
    settings: () => store.getSettings().clipboardHistory,
  });
  // Clipboard History in the panel.
  /** The tools a copied picture can be opened in, as they are now. */
  const imageTools = () => {
    const tools = toolsForFiles(['image'], {
      externalTools: deps.externalTools,
      store,
      ready,
    });
    return CLIP_IMAGE_TOOLS.flatMap(
      (id) => tools.find((tool) => tool.id === id) ?? [],
    );
  };
  const clipboardView = new ClipboardView({
    history,
    views,
    enabled: () => store.getSettings().clipboardHistory.enabled,
    locale: () => app.getSystemLocale(),
    use: {
      writeText: (text) => clipboard.writeText(text),
      writeImage: (png) =>
        clipboard.write([
          new ClipboardItem({
            'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
          }),
        ]),
      ownCopy: (hash, kind) => watcher.ownCopy(hash, kind),
      canPaste: () => selection.available(),
      pasteReady: () => selection.ready(),
      paste: (content) => selection.paste(content),
      tell: (title, body) => notify(title, body),
      hidePanel: () => current.hide(),
      openLink: (link) => shell.openExternal(link),
      canDownload: () => enabledExternal(deps.externalTools).includes('ytdlp'),
      downloadVideo: (link) =>
        openInMainWindow('/download-video', actionDeps, { link }),
      imageTools,
      openImageIn: async (toolId, png) => {
        const tool = imageTools().find(({ id }) => id === toolId);
        if (!tool) throw new Error('That tool isn’t there');
        const file = await writeImageFile(clipboardImages, png);
        return openFilesInTool(tool, [file], actionDeps);
      },
    },
  });
  /** Watches the clipboard while it is turned on and the launcher is. */
  const syncClipboard = () =>
    clipboardFeature.sync(
      !hidden && panel !== null && store.getSettings().clipboardHistory.enabled,
    );
  // Text the person saved, to insert.
  const snippets: Snippets = new Snippets({
    database,
    views,
    learnt: () => store.learnt(),
    recordUse: (itemId) => store.recordUse(itemId, '', 1),
    forget: (itemId) => store.forget(itemId),
    aliasOwner: (alias) => {
      const owner = Object.entries(bindings.aliases()).find(([, other]) =>
        sameAlias(other, alias),
      );
      if (!owner) return null;
      const name = bindings.nameOf(owner[0]);
      return name ? `“${name}”` : 'Something else';
    },
    locale: () => app.getSystemLocale(),
    use: {
      pasteReady: () => selection.ready(),
      paste: (content, back) => selection.paste(content, { cursorBack: back }),
      selectedText: async () => (await selection.selectedText())?.text ?? null,
      readClipboard: () => clipboard.readText(),
      writeText: (text) => clipboard.writeText(text),
      hidePanel: () => current.hide(),
      tell: (title, body) => notify(title, body),
      chooseImport: () =>
        chooseInPanel({
          buttonLabel: 'Import',
          filters: [{ name: 'JSON', extensions: ['json'] }],
          properties: ['openFile'],
        }),
    },
  });
  // The person's own scripts, as commands.
  const scripts: ScriptCommands = new ScriptCommands({
    folder: () => store.getSettings().scriptsFolder,
    key: () => store.scriptKey(() => randomBytes(32).toString('base64')),
    approved: (file) => store.scriptApproval(file),
    approve: (file, hash) => store.approveScript(file, hash),
    views,
    learnt: () => ({ ...store.learnt(), aliases: bindings.aliases() }),
    recordUse: (itemId, query) => store.recordUse(itemId, query, 1),
    hidePanel: () => current.hide(),
    visible: () => current.isVisible(),
    tell: (title, body) => notify(title, body),
  });
  /** Turns script commands on with this folder, or off with none. What was
   *  approved in another folder, and learnt of its scripts, is forgotten. */
  const useScriptsFolder = async (folder: string | null) => {
    if (folder !== store.getSettings().scriptsFolder) {
      store.forgetApprovals();
      store.forgetWhere((itemId) => scriptIdOf(itemId) !== null);
      store.setSettings({ scriptsFolder: folder });
    }
    if (panel && folder) await scripts.sync();
    else scripts.stop();
  };
  const timers: Timers = new Timers({
    scheduler,
    views,
    hidePanel: () => current.hide(),
    seen: () => tray !== null,
    tell: (title, body) =>
      showNotification(title, body, undefined, () => {
        // A timer nobody notices is none: it is said every other way.
        shell.beep();
        trayClock.say(`Time’s up: ${title}`);
        const note = `${title}: ${body}`;
        if (current.isVisible()) sendContext({ note });
        else unsaid = note;
      }),
    locale: () => app.getSystemLocale(),
  });
  // The time left, beside the menu bar icon.
  const trayClock = new TrayClock(
    () => tray,
    () => timers.list()[0]?.at ?? null,
  );
  // Items' own aliases and hotkeys.
  const bindings: ItemBindings = new ItemBindings({
    store,
    views,
    hotkeys: new ItemHotkeys({
      // While they are suspended, as they are while one is pressed, none can
      // be taken or let go of.
      register: (accelerator, onPress) => {
        stopRecording();
        return registerHotkey(accelerator, onPress);
      },
      unregister: (accelerator) => {
        stopRecording();
        unregisterHotkey(accelerator);
      },
      onPress: (itemId) => void pressed(itemId),
    }),
    on: () => panel !== null,
    nameOf: (itemId) =>
      nameOfItem(itemId, { apps: appSearch, quicklinks, scripts }),
    keywordOwner: snippetOwner,
  });
  // Just Now: a screenshot or download made in the last two minutes, asked
  // of Spotlight as the panel shows, only while it is turned on.
  let recentDirs: Promise<string[]> | null = null;
  const recent = new RecentFiles({
    on: () => store.getSettings().justNow,
    dirs: () =>
      (recentDirs ??= readScreenshotsFolder().then((said) => [
        path.join(app.getPath('home'), 'Downloads'),
        screenshotsFolder(said, app.getPath('home')),
      ])),
  });
  // The first-run hints at the end of the empty launcher.
  const hints = new Hints({
    store,
    useFinder: () => {
      store.setSettings({ useFinderSelection: true });
      // macOS asks now, with the launcher there to say why.
      void askForFinder();
    },
  });

  // What is pinned to the top, and what is never listed.
  const toolNames = loadNames();
  /** An item's name for Pins: undefined for an app before the apps are
   *  read, as it can't be told yet whether it is still there. */
  const pinName = (itemId: string) =>
    itemId.startsWith('app:') && (apps?.list().length ?? 0) === 0
      ? undefined
      : nameOfItem(itemId, { apps: appSearch, quicklinks, scripts });
  const pins: Pins = new Pins({
    store,
    nameOf: pinName,
    actionName: (key) => {
      const [toolId, choice] = key.split(':');
      const name = toolNames.get(toolId);
      if (!name) return null;
      if (choice === undefined) return name;
      return (
        launches.get(toolId)?.choices?.find(({ id }) => id === choice)?.title ??
        null
      );
    },
    heldRow: (itemId) => {
      const row = holding.lookup(itemId);
      return row && { row, kinds: holding.kinds() };
    },
  });
  // Quick conversions, shown under the panel's search field: at most four
  // times a second, and only while it shows.
  const pushJobs = () => {
    if (!panel || panel.window.isDestroyed() || !current.isVisible()) return;
    panel.window.webContents.send(LAUNCHER_IPC.jobs, quickRuns.list());
    panel.window.webContents.send(LAUNCHER_IPC.finished, quickRuns.finished());
  };
  const jobsThrottle = new Throttle(pushJobs, JOBS_MS);
  const sendJobs = () => jobsThrottle.call();
  const runNotes = new RunNotes({
    wanted: () => store.getSettings().notifyRuns,
    make: ({ title, body, buttons }) => {
      const note = new Notification({
        title,
        body,
        actions: buttons.map((text) => ({ type: 'button' as const, text })),
      });
      return note as NoteWindow;
    },
    open: () => {
      if (!current.isVisible()) current.show();
    },
    reveal: (made) => void reveal(...made),
    copy: (made) =>
      void copyFiles(made, electronFiles).catch((error) =>
        notify(null, error instanceof Error ? error.message : String(error)),
      ),
    log: (message, error) => console.warn(message, error),
  });
  const quickRuns: QuickRuns = new QuickRuns({
    queue: deps.tools,
    ready: (toolId) => ready.has(toolId),
    launchOf: (toolId) => launches.get(toolId),
    remembered: (toolId) => deps.toolSettings?.get(toolId),
    ran: (toolId, values) => deps.toolSettings?.note(toolId, values),
    mac: launchMac,
    visible: () => current.isVisible(),
    changed: () => {
      sendJobs();
      pill.changed();
    },
    notify: (note) => runNotes.ended(note),
    // What a run made is looked at as it ends, and again on Undo, which
    // moves it to the Trash.
    look: async (file) => {
      const info = await lstat(file).catch(() => null);
      return info
        ? {
            size: info.size,
            mtimeMs: info.mtimeMs,
            ino: info.ino,
            file: info.isFile(),
          }
        : null;
    },
    trash: (file) => shell.trashItem(file),
    // A folder a run made, once Undo has taken its files: only a real
    // folder, not a link to one, holding nothing but Finder's own file.
    emptyFolder: async (dir) => {
      const info = await lstat(dir).catch(() => null);
      if (!info?.isDirectory()) return false;
      const names = await readdir(dir).catch(() => null);
      return names !== null && names.every((name) => name === '.DS_Store');
    },
    // The conversion goes on, whether or not it can be listed.
    record: (run) =>
      void recordQuickRun(run, {
        sessions: deps.sessions,
        preview: deps.previewFile,
        aspectOf: (picture) => {
          const { width, height } = nativeImage
            .createFromDataURL(picture)
            .getSize();
          return height > 0 ? width / height : null;
        },
        changed: deps.sessionsChanged,
      }).catch((error) =>
        console.error('[launcher] History missed a run:', error),
      ),
  });
  const actionDeps: ActionDeps = {
    panel: current,
    externalTools: deps.externalTools,
    getMainWindow: deps.getMainWindow,
    createMainWindow: deps.createMainWindow,
    manager: deps.manager,
    getSaveFolder: deps.getSaveFolder,
    store,
    apps: appSearch,
    sessions: deps.sessions,
    files,
    outputs,
    copiedLink,
    finder,
    held: holding,
    chooseFiles,
    keepOpen: () => current.keepOpen(true),
    views,
    quicklinks,
    system,
    bindings,
    timers,
    quickRuns,
    clipboard: clipboardView,
    snippets,
    scripts,
    ready,
    launches,
    optionsOf,
    missingToolkit: missingToolkitOf,
    cantRun: cantRunOf,
    pins,
    hints,
    recent,
    actionHotkey: (itemId) => actionHotkeys.press(itemId),
    // The app in front, which a tool opened now goes back to; the panel
    // never makes Offlane the active app, so it is still that one.
    cameFrom: () =>
      handBackName(launcherNative()?.frontmostApp(), brand.appBundleId),
  };

  // A hotkey's run, shown near the pointer while there is no panel.
  const pill = new Pill((runId) => {
    const job = quickRuns.job(runId);
    return job && pillView(job);
  });
  // What is learnt of files an action's hotkey is pressed on.
  const hotkeyFacts = new Facts({
    ffmpeg: deps.ffmpegTools ?? (() => null),
    pdf: deps.readPdf,
  });
  // Hotkeys on actions: run on Finder's selection, with no panel.
  const actionHotkeys = new ActionHotkeys({
    finderOn: () => store.getSettings().useFinderSelection,
    selected: async () => {
      const found = await finderSelection().catch(() => null);
      return Array.isArray(found) ? found : [];
    },
    kindsOf: lookedKinds,
    learn: (files) => {
      const signal = AbortSignal.timeout(LEARN_MS);
      return Promise.all(
        files.map((file, at) =>
          at < LOOKED_AT ? hotkeyFacts.of(file, signal) : undefined,
        ),
      ).finally(() => hotkeyFacts.clear());
    },
    rows: rowDeps,
    sizeOf: async (paths) =>
      (
        await Promise.all(
          paths.map((file) =>
            stat(file).then(
              (info) => info.size,
              () => 0,
            ),
          ),
        )
      ).reduce((sum, size) => sum + size, 0),
    start: (start) => quickRuns.start(start),
    running: (id) => quickRuns.running(id),
    recordKind: (kind, toolId, choice) =>
      store.recordKind(kind, toolId, choice),
    openTool: async (toolId, paths, kinds) => {
      const tool = toolsForFiles(kinds, {
        externalTools: deps.externalTools,
        store,
        ready,
      }).find(({ id }) => id === toolId);
      return tool && paths.length > 0
        ? openFilesInTool(tool, paths, actionDeps, kinds)
        : openInMainWindow(`/${toolId}`, actionDeps);
    },
    ask: async (paths, kinds) => {
      current.show();
      holding.hold(paths, 'finder', { kinds });
      return { kind: 'done', hide: false };
    },
    pill: (runId) => pill.follow(runId),
  });

  /** Says something when the panel isn't there to; clicked, shows `file`. If
   *  macOS won't show it, the panel says it when next opened. */
  const notify = (title: string | null, body: string, file?: string) =>
    showNotification(title ?? brand.productName, body, file, () => {
      unsaid = title ?? body;
    });

  /** What was searched lately, the newest first: memory only, and gone
   *  when the launcher is turned off or reset. */
  let pastSearches: string[] = [];

  /** Items whose hotkey was pressed, and which are still at it. */
  const running = new Set<string>();
  /** An item's hotkey was pressed. What it has to show, if anything, is the
   *  panel's; what went wrong, a notification's. */
  const pressed = async (itemId: string) => {
    if (running.has(itemId)) return;
    running.add(itemId);
    try {
      const result = await runHotkey(itemId, actionDeps);
      if (result.kind === 'push') {
        const { viewId, view } = result;
        if (!panel || panel.window.isDestroyed()) return;
        if (!current.isVisible()) current.show();
        panel.window.webContents.send(LAUNCHER_IPC.pushView, { viewId, view });
      } else if (result.refused) notify(result.refused, openSettingsHint);
      // A note for the panel to show before hiding: with a hotkey there is
      // none to show it in, so the panel, if open, goes as it did.
      else if (result.thenHide) await current.hide();
    } catch (error) {
      console.error(`[launcher] hotkey of ${itemId} failed:`, error);
      notify(
        bindings.nameOf(itemId),
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      running.delete(itemId);
    }
  };

  registerLauncherIpc({
    ...actionDeps,
    launcherOrigin: launcherOrigin(),
    asked: () => holding.retell(),
    // What was searched lately, for ↑ in the empty field: memory only.
    searched: (text) => {
      pastSearches = addSearch(pastSearches, text);
    },
    pastSearches: () => [...pastSearches],
    icons: (keys) => icons.get(keys),
    letGo: (last) => {
      if (last) holding.dropLast();
      else {
        // Nor is what was still being looked at held after all.
        intake.stop();
        holding.release();
      }
      // Let go of entirely: Finder's selection, should it answer late,
      // isn't held again this show.
      if (!holding.state()) finder.drop();
    },
    recordHotkey: (recording) =>
      recording ? startRecording() : stopRecording(),
    holdFiles: async (paths, add) => {
      current.droppedOn();
      const state = await intake.files(paths, 'drop', add);
      // Learnt: its hint goes.
      hints.done('drop');
      return state;
    },
    holdLink: (url) => {
      current.droppedOn();
      intake.link(url, 'drop');
      hints.done('drop');
    },
    paste: async () => {
      const pasted = await readPasted(pasteboard, pastedImages, {
        home: app.getPath('home'),
        exists: (file) =>
          stat(file).then(
            () => true,
            () => false,
          ),
      });
      if (pasted.kind === 'text') return { held: false };
      if (pasted.kind === 'none') return { held: false, note: pasted.note };
      if (pasted.kind === 'link') intake.link(pasted.url, 'paste');
      else await intake.files(pasted.paths, 'paste', true);
      copied.pasted();
      hints.done('paste');
      return { held: true };
    },
  });

  // Files dropped or pasted on the main window's Home or History: the
  // rows the launcher would offer for them, to open a tool with.
  const windowFacts = new Facts({
    ffmpeg: deps.ffmpegTools ?? (() => null),
    pdf: deps.readPdf,
  });
  registerWindowIpc({
    appOrigin: deps.appOrigin,
    actionsFor: (given) =>
      actionsFor(given, {
        rows: rowDeps,
        filePath: (token) => deps.sessions.filePath(token),
        // What a run or a download made, by main's own records.
        outputPath: (ref) =>
          resolveOutputs([ref], {
            toolOutputs: (id) => deps.tools.outputsOf(id),
            download: (id) => deps.manager.get(id),
          })[0],
        valuesOf: (row, known) => valuesOf(row, known, { quickRuns, launches }),
        learn: (files, signal) =>
          Promise.all(
            files.map((file, at) =>
              at < LOOKED_AT ? windowFacts.of(file, signal) : undefined,
            ),
          ),
      }).finally(() => windowFacts.clear()),
    handBack: (jobId) =>
      handBack(jobId, {
        focused: () => deps.getMainWindow()?.isFocused() ?? false,
        hide: () => app.hide(),
        knownJob: (id) => deps.tools.outputsOf(id).length > 0,
        copyResult: (id) => copyFiles(deps.tools.outputsOf(id), electronFiles),
      }),
    // ⌘⇧K: the launcher, holding what the page gave it, as it was given.
    openLauncher: async (request) => {
      const paths = await launcherPaths(request, {
        filePath: (token) => deps.sessions.filePath(token),
        jobOutputs: (id) => deps.tools.outputsOf(id),
      });
      if (!panel) throw new Error('Turn the launcher on in Settings first');
      // Gone to another app while that was looked up: left there.
      if (!deps.getMainWindow()?.isFocused()) return;
      current.show();
      if (paths.length > 0) await intake.files(paths, 'app', false);
    },
  });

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

  /** Runs `fn` a second after the main window's page has loaded (or now
   *  plus a second, if it has), so a scan never slows the first paint. */
  const afterFirstPaint = (fn: () => void) => {
    const later = () => setTimeout(fn, 1000);
    const contents = deps.getMainWindow()?.webContents;
    if (contents?.isLoading()) contents.once('did-finish-load', later);
    else later();
  };

  /** The app list: the cached one at once, scanned again in the
   *  background, and again whenever an app folder changes. */
  const startApps = () => {
    const index = new AppIndex(appsFile, {
      roots,
      scan: (scanRoots) =>
        scanApps(scanRoots, {
          extraApps: DEFAULT_EXTRA_APPS,
          excludeBundleIds: [brand.appBundleId],
        }),
    });
    afterFirstPaint(() => {
      void index.refresh();
      void usage.refresh();
      index.watch();
    });
    return index;
  };

  /** Puts the icon in the menu bar, or takes it out, as it should be now. */
  const syncTray = () => {
    const wanted = panel !== null && store.getSettings().showInMenuBar;
    if (!wanted) {
      tray?.destroy();
      tray = null;
      return;
    }
    tray ??= createTray(() =>
      trayMenu(
        {
          hotkey: held?.ok ? held.accelerator : null,
          outputs: newestFiles(deps.savedFiles(), TRAY_OUTPUTS).map(
            (file) => file.path,
          ),
          downloads: deps.manager.list(),
          runs: quickRuns
            .list()
            .filter(({ state }) => state === 'running')
            .map(({ title, detail }) => ({ title, detail })),
          timers: timers.list().map((timer) => ({
            id: timer.id,
            name: timer.name,
            ends: timers.endsAt(timer),
          })),
          clipboard: clipboardFeature.menuState(),
        },
        {
          openLauncher: () => current.show(),
          reveal: (file) => void reveal(file),
          // Those under way are listed there.
          openDownloads: () => void openInMainWindow('/history', actionDeps),
          openSettings: () =>
            void openInMainWindow('/settings/launcher', actionDeps),
          cancelTimer: (id) => void timers.cancel(id),
          pauseClipboard: () => clipboardFeature.pause(),
          resumeClipboard: () => clipboardFeature.resume(),
        },
      ),
    );
    trayClock.update();
  };

  /** The middle of the window in front, if the panel is to show by it. */
  const frontWindow = () => {
    if (store.getSettings().showOn !== 'key-window') return null;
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

  const turnOn = () => {
    if (hidden || panel) return;
    panel = createPanel(
      deps.isQuitting,
      () => {
        const front = launcherNative()?.frontmostApp()?.name;
        if (front) sendContext({ frontApp: front });
        // Counted towards the hints' going.
        hints.opened();
        // Never waited for: a row that comes in time is said.
        void recent
          .look()
          .then((item) => item && sendContext({ justNow: item }));
        outputs.refresh();
        scripts.refresh();
        void copiedLink.look();
        // What was kept from a moment ago comes back, and wins over what
        // is selected in Finder now.
        holding.resume();
        if (holding.asksFinder()) void finder.look();
        void copied.look();
        if (unsaid) sendContext({ note: unsaid });
        unsaid = null;
        jobsThrottle.flush();
      },
      frontWindow,
      () => launcherNative()?.dragState() ?? null,
    );
    holdHotkey(store.getSettings().hotkey);
    bindings.sync();
    apps = startApps();
    syncTray();
    void syncClipboard();
    snippets
      .start()
      .catch((error) =>
        console.error('[launcher] Snippets couldn’t be read:', error),
      );
    scripts
      .sync()
      .catch((error) =>
        console.error('[launcher] The scripts folder couldn’t be read:', error),
      );
  };

  const turnOff = () => {
    if (held?.ok) unregisterHotkey(held.accelerator);
    held = null;
    apps?.close();
    apps = null;
    files.clear();
    outputs.clear();
    copiedLink.clear();
    finder.clear();
    intake.stop();
    holding.release();
    pastSearches = [];
    // What ended lately, and what it made, isn't offered once it is off.
    quickRuns.forget();
    views.clear();
    system.clear();
    clipboardView.clear();
    snippets.stop();
    scripts.stop();
    // Gone for good (not just hidden): its page and memory are freed.
    pill.destroy();
    panel?.window.destroy();
    panel = null;
    bindings.sync();
    syncTray();
    void syncClipboard();
  };

  /** What can't be read, if anything, and what resetting it deletes: the
   *  whole database, or only the copies in it that can't be decrypted. */
  const databaseProblem = (): LauncherSettingsState['databaseProblem'] => {
    const whole = database.state();
    if (whole.state === 'failed') {
      return { message: whole.message, resets: 'all' };
    }
    const copies = history.state();
    return copies.state === 'failed'
      ? { message: copies.message, resets: 'clipboard' }
      : undefined;
  };

  const state = (rejected?: string): LauncherSettingsState => {
    const problem = databaseProblem();
    return {
      ...store.getSettings(),
      hotkeyOk: held?.ok ?? true,
      openAtLogin: openAtLogin(app),
      bindings: bindings.rows(),
      pins: pins.rows(),
      permissions: permissions.list(),
      scripts: scripts.status(),
      ...(rejected && { rejected }),
      ...(problem && { databaseProblem: problem }),
    };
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

  registerLauncherSettingsIpc({
    appOrigin: deps.appOrigin,
    get: () => state(),
    set: async (patch: unknown) => {
      const {
        enabled,
        hotkey,
        useFinderSelection,
        showInMenuBar,
        showOn,
        notifyRuns,
        clipboardHistory: clip,
        returnOnFile,
        saveResults,
        confirmSeconds,
        justNow,
        ...rest
      } = checkPatch(patch);
      if (justNow !== undefined) {
        store.setSettings({ justNow });
        // Where screenshots go is read again, should it have moved.
        recentDirs = null;
      }
      // Each as asked: the next ↵, run and second ↵ follow them.
      if (returnOnFile !== undefined) store.setSettings({ returnOnFile });
      if (saveResults !== undefined) store.setSettings({ saveResults });
      if (confirmSeconds !== undefined) {
        store.setSettings({ confirmSeconds });
        setConfirmTime(confirmSeconds * 1000);
      }
      let rejected: string | undefined;
      if (hotkey !== undefined && hotkey !== store.getSettings().hotkey) {
        // While the launcher is on, a new hotkey is tried at once; one that
        // can't be had is refused, and the one before is held again.
        if (bindings.hotkeyTaken(hotkey)) rejected = hotkey;
        else if (panel && held) {
          const before = held.accelerator;
          if (holdHotkey(hotkey)) store.setSettings({ hotkey });
          else {
            rejected = hotkey;
            holdHotkey(before);
          }
        } else store.setSettings({ hotkey });
      }
      if (enabled !== undefined && enabled !== store.getSettings().enabled) {
        store.setSettings({ enabled });
        if (enabled) turnOn();
        else turnOff();
      }
      if (
        useFinderSelection !== undefined &&
        useFinderSelection !== store.getSettings().useFinderSelection
      ) {
        store.setSettings({ useFinderSelection });
        // Turned on: macOS asks now, with Settings there to say why.
        if (useFinderSelection) {
          void askForFinder();
          hints.done('finder');
        }
      }
      if (showInMenuBar !== undefined) {
        store.setSettings({ showInMenuBar });
        syncTray();
      }
      if (showOn !== undefined) store.setSettings({ showOn });
      if (notifyRuns !== undefined) store.setSettings({ notifyRuns });
      if (rest.openAtLogin !== undefined) setOpenAtLogin(app, rest.openAtLogin);
      if (clip) {
        const before = store.getSettings().clipboardHistory;
        store.setSettings({ clipboardHistory: { ...before, ...clip } });
        // On, its database is opened before Settings hears back, so a
        // problem with it is said at once.
        await syncClipboard();
      }
      return state(rejected);
    },
    startRecording,
    stopRecording,
    resetLearning: () => store.clearLearning(),
    removeBinding: (itemId: unknown) => {
      bindings.remove(itemId);
      return state();
    },
    removePin: (id: unknown) => {
      pins.remove(id);
      return state();
    },
    openLoginItems: () =>
      shell.openExternal(
        'x-apple.systempreferences:com.apple.LoginItems-Settings.extension',
      ),
    addExcludedApp: async () => {
      const chosen = await chooseApp(deps.getMainWindow());
      if (chosen) {
        const clip = store.getSettings().clipboardHistory;
        const others = clip.excludedApps.filter(
          ({ bundleId }) => bundleId !== chosen.bundleId,
        );
        if (others.length >= MAX_EXCLUDED) {
          throw new Error(`There can be ${MAX_EXCLUDED} apps at most`);
        }
        store.setSettings({
          clipboardHistory: { ...clip, excludedApps: [...others, chosen] },
        });
      }
      return state();
    },
    removeExcludedApp: (bundleId: unknown) => {
      const clip = store.getSettings().clipboardHistory;
      store.setSettings({
        clipboardHistory: {
          ...clip,
          excludedApps: clip.excludedApps.filter(
            (app) => app.bundleId !== bundleId,
          ),
        },
      });
      return state();
    },
    requestPermission: (name: unknown) => permissions.request(name),
    openScriptsFolder: async () => {
      let folder = store.getSettings().scriptsFolder;
      if (!folder) {
        // Offlane's own, made now that it is asked for: only the person may
        // read it or change what is in it.
        folder = path.join(path.dirname(deps.storeFile), 'Scripts');
        await mkdir(folder, { recursive: true, mode: 0o700 });
        await useScriptsFolder(folder);
      }
      const problem = await shell.openPath(folder);
      if (problem) throw new Error(problem);
      return state();
    },
    chooseScriptsFolder: async () => {
      const window = deps.getMainWindow();
      const options: Electron.OpenDialogOptions = {
        buttonLabel: 'Use Folder',
        properties: ['openDirectory', 'createDirectory'],
      };
      const { filePaths } = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      const [chosen] = filePaths;
      if (chosen) await useScriptsFolder(chosen);
      return state();
    },
    turnOffScripts: async () => {
      await useScriptsFolder(null);
      return state();
    },
    resetDatabase: async () => {
      // Only what can't be read goes, and only while it can't be.
      const problem = databaseProblem();
      if (!problem) throw new Error('There is nothing to reset');
      if (problem.resets === 'clipboard') await clearClipboard();
      else await eraseDatabase();
      return state();
    },
  });

  /** Deletes every copy clipboard history kept, and the pictures written out
   *  for tools, and starts afresh if it is on. The rest of the database, and
   *  its key, stay. */
  const clearClipboard = async () => {
    await clipboardFeature.sync(false);
    try {
      await history.clear();
      await removeOldImageFiles(clipboardImages, Date.now(), true);
    } finally {
      await syncClipboard();
    }
  };

  /** Deletes the whole database, its key too, with everything any feature
   *  kept in it, and starts clipboard history afresh if it is on: for a
   *  database that can't be read, and resetting the launcher. */
  const eraseDatabase = async () => {
    await clipboardFeature.sync(false);
    try {
      await database.erase();
      // What the launcher learnt of snippets that are gone.
      store.forgetWhere((itemId) => snippetIdOf(itemId) !== null);
      await removeOldImageFiles(clipboardImages, Date.now(), true);
    } finally {
      await syncClipboard();
    }
  };

  const reset = async () => {
    // Nothing held is kept through a reset, nor runs that ended, nor a
    // folder still being looked in.
    intake.stop();
    holding.release();
    quickRuns.forget();
    pastSearches = [];
    store.reset();
    setConfirmTime(store.getSettings().confirmSeconds * 1000);
    // The settings are the defaults now, so they are put into effect.
    const { enabled, hotkey } = store.getSettings();
    bindings.sync();
    scheduler.arm();
    if (!hidden) clipboardFeature.keepSweep();
    // Script commands are off again, and nothing of theirs is left running.
    scripts.stop();
    // Clipboard history is off again, and the database is deleted with all
    // that was kept in it.
    await eraseDatabase();
    if (!enabled) turnOff();
    else if (panel) {
      if (held?.accelerator !== hotkey) holdHotkey(hotkey);
    } else turnOn();
    syncTray();
    trayClock.update();
    await icons.clear();
    if (apps) await apps.rebuild();
    else await rm(appsFile, { force: true });
    if (openAtLogin(app) === 'on') setOpenAtLogin(app, false);
  };

  if (store.getSettings().enabled) turnOn();
  // What was pinned or hidden that is no longer there is let go of.
  pins.prune((itemId) => {
    const name = pinName(itemId);
    return name === undefined ? undefined : name !== null;
  });
  if (!hidden) {
    scheduler.arm();
    clipboardFeature.keepSweep();
    // Pictures written out for tools a day or more ago.
    void removeOldImageFiles(clipboardImages);
    // Its wait stands still while the Mac sleeps.
    powerMonitor.on('resume', () => scheduler.arm());
  }
  return {
    store,
    apps: () => apps,
    reachable: () => panel !== null && held?.ok === true,
    dismiss: () => {
      const showing = current.isVisible();
      if (showing) void current.hide();
      return showing;
    },
    reset,
    clearClipboard,
    take: (files) => {
      if (!panel) return false;
      if (!current.isVisible()) current.show();
      intake.files(files, 'dock', false).catch((error) =>
        sendContext({
          note: error instanceof Error ? error.message : String(error),
        }),
      );
      return true;
    },
    stopScripts: () => scripts.killAll(),
    macChanged: () => holding.redim(),
  };
}

/** Has the person choose an app; null if they don't. */
async function chooseApp(
  window: BrowserWindow | null,
): Promise<{ bundleId: string; name: string } | null> {
  const options = {
    defaultPath: '/Applications',
    buttonLabel: 'Choose',
    filters: [{ name: 'Applications', extensions: ['app'] }],
    properties: ['openFile' as const],
  };
  const { filePaths } = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const [chosen] = filePaths;
  if (!chosen) return null;
  const bundleId = await new Promise<string>((resolve) =>
    execFile(
      '/usr/bin/plutil',
      [
        '-extract',
        'CFBundleIdentifier',
        'raw',
        '-o',
        '-',
        path.join(chosen, 'Contents', 'Info.plist'),
      ],
      { timeout: 5000 },
      (error, stdout) => resolve(error ? '' : stdout.trim()),
    ),
  );
  if (!isBundleId(bundleId)) throw new Error('That isn’t an app');
  return { bundleId, name: path.basename(chosen, '.app') };
}

/** Where a copied picture is written for a tool to open: the system's
 *  temporary folder, which on macOS is the person's own. */
const clipboardImages = path.join(tmpdir(), 'offlane-clipboard');

/** Wraps clipboard history's keys with a key macOS keeps in the Keychain. */
const keychain: KeySealer = {
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
};

/** The picture on the clipboard, as PNG; one too big isn't read. */
async function readClipboardImage(
  max: number,
): Promise<Buffer | 'too-big' | null> {
  const items = await clipboard.read();
  const item = items.find(({ types }) => types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  if (blob.size > max) return 'too-big';
  return Buffer.from(await blob.arrayBuffer());
}

/** A picture's size, and its thumbnail, at most 160px a side. */
async function makeThumbnail(png: Buffer) {
  const image = nativeImage.createFromBuffer(png);
  if (image.isEmpty()) throw new Error('Not a picture');
  const { width, height } = image.getSize();
  const scale = Math.min(1, THUMBNAIL_PX / Math.max(width, height));
  const thumbnail = image
    .resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: 'best',
    })
    .toPNG();
  return { width, height, thumbnail };
}

/** What to do about something macOS won't let Offlane do. */
const openSettingsHint =
  'System Settings › Privacy & Security › Automation lists what Offlane may control.';

/** Notifications that can still be clicked: one that is collected as garbage
 *  no longer can. */
const shown = new Set<Notification>();

/** Shows a notification; clicked, shows `file` in Finder. */
function showNotification(
  title: string,
  body: string,
  file: string | undefined,
  onRefused: () => void,
): void {
  const notification = new Notification({
    title,
    body,
    ...(file && { actions: [{ type: 'button', text: 'Reveal' }] }),
  });
  shown.add(notification);
  const gone = () => void shown.delete(notification);
  const show = () => {
    gone();
    if (file) void reveal(file);
  };
  notification.on('click', show);
  notification.on('action', show);
  notification.on('close', gone);
  // The person turned them off, or the app isn't signed.
  notification.on('failed', (_event, error) => {
    gone();
    console.warn('[launcher] notification not shown:', error);
    onRefused();
  });
  notification.show();
}

/** Where macOS is set to save screenshots, as `defaults` says; null where
 *  it says nothing (the Desktop). Reads a preference, never a folder. */
function readScreenshotsFolder(): Promise<string | null> {
  return new Promise((resolve) =>
    execFile(
      '/usr/bin/defaults',
      ['read', 'com.apple.screencapture', 'location'],
      { timeout: 400 },
      (error, stdout) => resolve(error ? null : String(stdout)),
    ),
  );
}

/** Opens a link or a file in one app; no shell, so nothing in it is run. */
function openInApp(appPath: string, target: string): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile(
      '/usr/bin/open',
      ['-a', appPath, target],
      { timeout: 10_000 },
      (error) => (error ? reject(error) : resolve()),
    ),
  );
}

/** A settings change from the Settings page, which is untrusted: only
 *  known fields, of the right type, are taken. */
function checkPatch(patch: unknown): LauncherSettingsPatch {
  if (!patch || typeof patch !== 'object')
    throw new Error('Not a settings change');
  const {
    enabled,
    hotkey,
    useFinderSelection,
    showInMenuBar,
    openAtLogin: login,
    showOn,
    notifyRuns,
    clipboardHistory,
    returnOnFile,
    saveResults,
    confirmSeconds,
    justNow,
  } = patch as Record<string, unknown>;
  const checked: LauncherSettingsPatch = {};
  if (justNow !== undefined) {
    if (typeof justNow !== 'boolean')
      throw new Error('justNow is not on or off');
    checked.justNow = justNow;
  }
  if (returnOnFile !== undefined) {
    if (returnOnFile !== 'open' && returnOnFile !== 'actions')
      throw new Error('Not something ↵ can do on a file');
    checked.returnOnFile = returnOnFile;
  }
  if (saveResults !== undefined) {
    if (saveResults !== 'folder' && saveResults !== 'beside')
      throw new Error('Not a place to save results');
    checked.saveResults = saveResults;
  }
  if (confirmSeconds !== undefined) {
    if (confirmSeconds !== 2 && confirmSeconds !== 5)
      throw new Error('Not a time to confirm in');
    checked.confirmSeconds = confirmSeconds;
  }
  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean')
      throw new Error('enabled is not on or off');
    checked.enabled = enabled;
  }
  if (useFinderSelection !== undefined) {
    if (typeof useFinderSelection !== 'boolean')
      throw new Error('useFinderSelection is not on or off');
    checked.useFinderSelection = useFinderSelection;
  }
  if (showOn !== undefined) {
    if (showOn !== 'cursor' && showOn !== 'key-window')
      throw new Error('Not a display to show on');
    checked.showOn = showOn;
  }
  if (notifyRuns !== undefined) {
    if (typeof notifyRuns !== 'boolean')
      throw new Error('notifyRuns is not on or off');
    checked.notifyRuns = notifyRuns;
  }
  if (login !== undefined) {
    if (typeof login !== 'boolean')
      throw new Error('openAtLogin is not on or off');
    checked.openAtLogin = login;
  }
  if (showInMenuBar !== undefined) {
    if (typeof showInMenuBar !== 'boolean')
      throw new Error('showInMenuBar is not on or off');
    checked.showInMenuBar = showInMenuBar;
  }
  if (hotkey !== undefined) {
    if (!isValidAccelerator(hotkey))
      throw new Error('Not a hotkey the launcher can use');
    checked.hotkey = hotkey;
  }
  if (clipboardHistory !== undefined) {
    checked.clipboardHistory = checkClipboard(clipboardHistory);
  }
  return checked;
}

/** A change to clipboard history's settings: on or off, and for how long. */
function checkClipboard(
  value: unknown,
): Partial<Omit<ClipboardSettings, 'excludedApps'>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Not a clipboard history setting');
  }
  const { enabled, retentionDays } = value as Record<string, unknown>;
  const checked: Partial<ClipboardSettings> = {};
  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean') {
      throw new Error('clipboardHistory.enabled is not on or off');
    }
    checked.enabled = enabled;
  }
  if (retentionDays !== undefined) {
    if (!isRetention(retentionDays)) {
      throw new Error('Not a time clipboard history can be kept for');
    }
    checked.retentionDays = retentionDays;
  }
  return checked;
}
