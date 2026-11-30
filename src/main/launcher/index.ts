import { rm } from 'node:fs/promises';
import path from 'node:path';

import { app, type BrowserWindow, clipboard, nativeImage } from 'electron';

import { brand } from '../../shared/brand';

import { hostOf } from '../../shared/launcher/urls';
import { isValidAccelerator } from '../../shared/launcher/hotkey';
import {
  LAUNCHER_IPC,
  type LauncherContext,
  type LauncherSettings,
  type LauncherSettingsState,
} from '../../shared/launcher/types';
import type { DownloadManager } from '../downloads/manager';
import type { ExternalTools } from '../engine/external';
import type { SessionStore } from '../storage/sessions';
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
import { enabledExternal, toolsForFiles } from './actions';
import { CopiedLink } from './copiedLink';
import { FileSearch } from './providers/files';
import { askForFinder, FinderSelection } from './providers/finder';
import { IconCache, makeAppIcon } from './providers/icons';
import { Outputs } from './providers/outputs';
import { AppUsage } from './providers/usage';
import { AppSearch } from './search';
import { LauncherStore } from './store';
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
  /** Where downloads and tools save, for Show Save Folder. */
  getSaveFolder: () => string;
  /** Every file downloads and tools made that is still there. */
  savedFiles: () => string[];
  /** Keeps a file's path by a token, for opening it in a tool. */
  sessions: SessionStore;
  /** Where the launcher keeps what it remembers: userData/launcher.json.
   *  Its caches go beside it, in userData/launcher/. */
  storeFile: string;
  /** What every URL of the main window's page starts with: only it may
   *  change the launcher's settings. */
  appOrigin: string;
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
  /** Forgets everything it keeps, settings too, and starts afresh (for
   *  Settings › Storage). */
  reset: () => Promise<void>;
}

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

  /** The panel while the launcher is on; null while it's off. */
  let panel: PanelControl | null = null;
  /** The hotkey held now, and whether macOS gave it to us. */
  let held: { accelerator: string; ok: boolean } | null = null;
  /** The installed apps, while the launcher is on. */
  let apps: AppIndex | null = null;
  const appsFile = path.join(
    path.dirname(deps.storeFile),
    'launcher',
    'apps-index.json',
  );
  const roots = defaultRoots();
  // How much macOS says each app is used, to order those suggested.
  const usage = new AppUsage();
  // The apps found for the page this show: forgotten each time it hides.
  const appSearch = new AppSearch(
    () => apps?.list() ?? [],
    () => store.learnt(),
    Date.now,
    () => usage.current(),
  );
  // Files by name, sent to the page as Spotlight finds them.
  const files = new FileSearch((chunk) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(LAUNCHER_IPC.results, chunk);
  });
  // The files Offlane made lately.
  const outputs = new Outputs(deps.savedFiles);
  const sendContext = (context: LauncherContext) => {
    if (!panel || panel.window.isDestroyed()) return;
    panel.window.webContents.send(LAUNCHER_IPC.context, context);
  };
  // What is selected in Finder, asked on each show if that is turned on.
  const finder = new FinderSelection(
    () => store.getSettings().useFinderSelection,
    (kinds) =>
      toolsForFiles(kinds, { externalTools: deps.externalTools, store }),
    (selected) => sendContext({ finder: selected }),
    async (image) =>
      (
        await nativeImage.createThumbnailFromPath(image, {
          width: 64,
          height: 64,
        })
      )
        .resize({ height: 64, quality: 'best' })
        .toDataURL(),
  );
  // A web link on the clipboard, looked for on each show.
  const copiedLink = new CopiedLink(
    () => clipboard.readText(),
    () => enabledExternal(deps.externalTools).includes('ytdlp'),
    (link) => sendContext({ clipboardHost: hostOf(link) }),
  );
  // Icons from each app's .icns; for the few with none, a Quick Look
  // thumbnail, which macOS makes 256px whatever is asked, so it's made 64px.
  const iconsDir = path.join(path.dirname(deps.storeFile), 'launcher', 'icons');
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
    (entry) => makeAppIcon(entry, iconsDir, quickLookIcon),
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
      finder.clear();
      // For the next show, if it's been a while.
      if (panel) void usage.refresh();
    },
    preview: (file) => panel?.preview(file),
    painted: () => panel?.painted(),
  };
  registerLauncherIpc({
    panel: current,
    externalTools: deps.externalTools,
    getMainWindow: deps.getMainWindow,
    createMainWindow: deps.createMainWindow,
    manager: deps.manager,
    getSaveFolder: deps.getSaveFolder,
    store,
    launcherOrigin: launcherOrigin(),
    icons: (keys) => icons.get(keys),
    apps: appSearch,
    sessions: deps.sessions,
    files,
    outputs,
    copiedLink,
    finder,
  });

  /** Takes `accelerator` as the hotkey, letting go of any held before. */
  const holdHotkey = (accelerator: string) => {
    if (held) unregisterHotkey(held.accelerator);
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

  const turnOn = () => {
    if (hidden || panel) return;
    panel = createPanel(deps.isQuitting, () => {
      outputs.refresh();
      void copiedLink.look();
      void finder.look();
    });
    holdHotkey(store.getSettings().hotkey);
    apps = startApps();
  };

  const turnOff = () => {
    if (held) unregisterHotkey(held.accelerator);
    held = null;
    apps?.close();
    apps = null;
    files.clear();
    outputs.clear();
    copiedLink.clear();
    finder.clear();
    // Gone for good (not just hidden): its page and memory are freed.
    panel?.window.destroy();
    panel = null;
  };

  const state = (rejected?: string): LauncherSettingsState => ({
    ...store.getSettings(),
    hotkeyOk: held?.ok ?? true,
    ...(rejected && { rejected }),
  });

  let recordingTimer: ReturnType<typeof setTimeout> | null = null;
  const stopRecording = () => {
    if (recordingTimer) clearTimeout(recordingTimer);
    recordingTimer = null;
    setHotkeysSuspended(false);
  };

  registerLauncherSettingsIpc({
    appOrigin: deps.appOrigin,
    get: () => state(),
    set: (patch: unknown) => {
      const { enabled, hotkey, useFinderSelection } = checkPatch(patch);
      let rejected: string | undefined;
      if (hotkey !== undefined && hotkey !== store.getSettings().hotkey) {
        // While the launcher is on, a new hotkey is tried at once; one that
        // can't be had is refused, and the one before is held again.
        if (panel && held) {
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
        if (useFinderSelection) void askForFinder();
      }
      return state(rejected);
    },
    startRecording: () => {
      // The hotkey mustn't fire while the person presses a new one.
      setHotkeysSuspended(true);
      if (recordingTimer) clearTimeout(recordingTimer);
      recordingTimer = setTimeout(stopRecording, MAX_RECORDING_MS);
    },
    stopRecording,
    resetLearning: () => store.clearLearning(),
  });

  const reset = async () => {
    store.reset();
    // The settings are the defaults now, so they are put into effect.
    const { enabled, hotkey } = store.getSettings();
    if (!enabled) turnOff();
    else if (panel) {
      if (held?.accelerator !== hotkey) holdHotkey(hotkey);
    } else turnOn();
    await icons.clear();
    if (apps) await apps.rebuild();
    else await rm(appsFile, { force: true });
  };

  if (store.getSettings().enabled) turnOn();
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
  };
}

/** A settings change from the Settings page, which is untrusted: only
 *  known fields, of the right type, are taken. */
function checkPatch(patch: unknown): Partial<LauncherSettings> {
  if (!patch || typeof patch !== 'object')
    throw new Error('Not a settings change');
  const { enabled, hotkey, useFinderSelection } = patch as Record<
    string,
    unknown
  >;
  const checked: Partial<LauncherSettings> = {};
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
  if (hotkey !== undefined) {
    if (!isValidAccelerator(hotkey))
      throw new Error('Not a hotkey the launcher can use');
    checked.hotkey = hotkey;
  }
  return checked;
}
