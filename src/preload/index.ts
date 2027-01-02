// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
//
// The page gets a fixed set of functions, never ipcRenderer itself, which
// could call any channel.
import {
  contextBridge,
  ipcRenderer,
  type IpcRendererEvent,
  webUtils,
} from 'electron';

import type {
  ExternalToolsApi,
  ExternalToolsStatus,
} from 'offlane-core/shared/externalTools';
import { IPC, type IpcResult } from 'offlane-core/shared/ipc';
import {
  APP_OPEN,
  LAUNCHER_SETTINGS_IPC,
  type LauncherSettingsApi,
} from 'offlane-core/shared/launcher/types';
import {
  PAGE_INPUT_IPC,
  type PageInputApi,
} from 'offlane-core/shared/pageInput';
import { PDF_IPC, type PdfApi } from 'offlane-core/shared/pdf/types';
import type { StorageApi } from 'offlane-core/shared/storage';
import type { ToolkitStatus, ToolkitsApi } from 'offlane-core/shared/toolkits';
import { signatures } from './signatures';
import { connectedApps } from './connectedApps';
import { background } from './background';
import { support } from './support';
import { recordings } from './recordings';
import { recordScreen } from './recordScreen';
import { recipes } from './recipes';
import { rules } from './rules';
import {
  FOLDER_TRACE_IPC,
  type FolderTraceEntry,
  folderTraceOn,
} from '../shared/folderTrace';
import { TWEAKS_IPC, type TweaksApi } from '../shared/tweaks';
import { meetings } from './meetings';
import { shortCommitOf } from '../shared/buildCommit';
import type { PageRequest } from '../shared/usage';
import { usage } from './usage';
import { account } from './account';
import { toolSettings } from './toolSettings';
import { silences } from './silences';
import { savesTo } from './savesTo';
import { cutWords } from './cutWords';
import { mac } from './mac';
import { engineDownloads, engines } from './engines';
import { launcherSchemes } from './schemes';
import { windowActions } from './windowActions';
import type {
  PreviewProgress,
  ToolJob,
  ToolsApi,
} from 'offlane-core/shared/tools';
import type {
  DownloaderApi,
  Job,
  PlaybackProgress,
  ProbeResult,
  SavedFile,
  MediaApi,
} from 'offlane-core/shared/types';

import { RESULTS_IPC, type ResultsApi } from 'offlane-core/shared/results';
import { CORE_STATE_IPC, type CoreAway } from '../shared/coreState';
import type { SessionsApi } from '../shared/sessions';
import { KEYS_IPC, type KeysApi } from '../shared/launcher/keysPage';
import {
  ACTIVITY_IPC,
  type ActivityBoardApi,
} from '../shared/launcher/activityBoard';
import { TIDY_IPC, type DiskTidyApi } from '../shared/launcher/diskTidy';
import {
  LAST_WINDOW_IPC,
  type LastWindowAppsApi,
} from '../shared/launcher/macSwitches';
import {
  FILE_SEARCH_IPC,
  type FileSearchApi,
} from '../shared/launcher/fileSearch';
import {
  WORK_SESSIONS_IPC,
  type WorkSessionsApi,
} from '../shared/launcher/workSessions';
import {
  CAPTURE_OPTIONS_IPC,
  type CaptureOptionsApi,
} from '../shared/capture/cardScreen';
import { NOTES_FOLDER_IPC, type NotesFolderApi } from '../shared/notesFolder';
import {
  OFFLANE_FOLDER_IPC,
  type OfflaneFolderApi,
} from '../shared/offlaneFolder';
import { STILL_NEEDED_IPC, type StillNeededApi } from '../shared/stillNeeded';
import { BREAKS_IPC, type BreakNudgesApi } from '../shared/breakNudges';
import { AGENDA_IPC, type AgendaApi } from '../shared/agenda';
import { TODAY_IPC, type TodayApi } from '../shared/today';
import { PROJECTS_IPC, type ProjectsApi } from '../shared/projects';
import {
  RECORDING_SEARCH_IPC,
  type RecordingSearchApi,
} from '../shared/recordingSearch';
import {
  MEETING_NOTES_IPC,
  type MeetingNotesApi,
} from '../shared/meetingNotes';
import {
  SPEAK_HISTORY_IPC,
  type SpeakHistoryApi,
} from '../shared/launcher/speakHistory';
import {
  SPEAK_TO_TYPE_IPC,
  type SpeakToTypeApi,
} from '../shared/launcher/speakSettings';
import { READ_ALOUD_IPC, type ReadAloudApi } from '../shared/launcher/reading';
import {
  LAUNCHER_KIND_IPC,
  type LauncherKindApi,
} from '../shared/launcherKind';
import {
  APP_LOOK_IPC,
  type AppLook,
  lookAtLoad,
  lookRelay,
  materialFollowsFromArgs,
} from '../shared/appLook';
import { accentOf, APP_ACCENT_IPC } from '../shared/focusRing';

type MenuLine = { id: string; label: string; enabled?: boolean } | null;

// Pages picked in the launcher, to open here. One can arrive before
// the page is listening (a window just opened for it), so they wait here
// until it is.
const openRequests: PageRequest[] = [];
let openListener: ((request: PageRequest) => void) | null = null;
ipcRenderer.on(APP_OPEN, (_event, request: PageRequest) => {
  if (openListener) openListener(request);
  else openRequests.push(request);
});

// Whether Offlane's core is away, as main last said; kept here, as it may
// say so before the page listens.
let coreAway: CoreAway = null;
const coreAwayListeners = new Set<(away: CoreAway) => void>();
ipcRenderer.on(CORE_STATE_IPC.main, (_event, away: unknown) => {
  coreAway = typeof away === 'string' ? away : null;
  for (const listener of coreAwayListeners) listener(coreAway);
});

contextBridge.exposeInMainWorld('coreState', {
  /** Calls `cb` with the words to show while the core is away, or null,
   *  now and on every change. Returns an unsubscribe. */
  onAway: (cb: (away: CoreAway) => void): (() => void) => {
    coreAwayListeners.add(cb);
    cb(coreAway);
    return () => coreAwayListeners.delete(cb);
  },
});

// The look macOS is in, which the page is drawn in: asked of main as the
// page loads, so a page loaded again doesn't show the look its window was
// made in first, then as main last said, as it may say so before the page
// listens.
const look = lookRelay(
  lookAtLoad(() => ipcRenderer.sendSync(APP_LOOK_IPC.now), process.argv),
  (error) => console.error('[look] a listener failed:', error),
);
ipcRenderer.on(APP_LOOK_IPC.changed, (_event, raw: unknown) => look.set(raw));

// The Mac's accent colour as main last said, for the focus ring: kept, as main
// may say it before the page listens.
let accent: string | null = null;
const accentListeners = new Set<(accent: string) => void>();
ipcRenderer.on(APP_ACCENT_IPC.changed, (_event, raw: unknown) => {
  const next = accentOf(raw);
  if (next === null) return;
  accent = next;
  for (const listener of accentListeners) listener(next);
});

contextBridge.exposeInMainWorld('app', {
  // The window has macOS's sidebar material behind it (see the main process).
  vibrancy: process.platform === 'darwin',
  // That material follows macOS's appearance too, dark in Dark Mode; else
  // it is always light, and the page paints over it in Dark Mode.
  materialFollowsLook: materialFollowsFromArgs(process.argv),
  /** Calls `cb` with the look macOS is in now, and on every change.
   *  Returns an unsubscribe. */
  onLook: (cb: (look: AppLook) => void): (() => void) => look.subscribe(cb),
  /** Calls `cb` with the Mac's accent colour, once known and on every change.
   *  Returns an unsubscribe. */
  onAccent: (cb: (accent: string) => void): (() => void) => {
    accentListeners.add(cb);
    if (accent !== null) cb(accent);
    return () => accentListeners.delete(cb);
  },
  quit: () => ipcRenderer.send('quit'),
  setCanvasShown: (shown: boolean) => ipcRenderer.send('canvas-shown', shown),
  setSaving: (saving: boolean) => ipcRenderer.send('page-saving', saving),
  /** Calls `cb` when the window is to close and waits for what the page
   *  has yet to save. Returns an unsubscribe. */
  onSaveNow: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('save-now', listener);
    return () => void ipcRenderer.removeListener('save-now', listener);
  },
  version: (): Promise<string> => ipcRenderer.invoke('app-version'),
  /** The commit the app was built from, shortened, or '' when the build
   *  wrote none. Anything else main answered is taken as none. */
  commit: async (): Promise<string> => {
    const answer = (await ipcRenderer.invoke(
      'app-commit',
    )) as IpcResult<unknown>;
    return answer.ok ? shortCommitOf(answer.value) : '';
  },
  /** Calls `cb` with the save folder, as words, each time it changes.
   *  Anything but words is dropped. Returns an unsubscribe. */
  onSaveFolder: (cb: (words: string) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, words: unknown) => {
      if (typeof words === 'string') cb(words);
    };
    ipcRenderer.on('save-folder-changed', listener);
    return () =>
      void ipcRenderer.removeListener('save-folder-changed', listener);
  },
  contextMenu: (lines: MenuLine[]): Promise<string | null> =>
    ipcRenderer.invoke('context-menu', lines),
  /** A page picked in the launcher; any that came before this is called
   *  are passed on at once. Returns an unsubscribe. */
  onOpen: (cb: (request: PageRequest) => void): (() => void) => {
    openListener = cb;
    for (const request of openRequests.splice(0)) cb(request);
    return () => {
      if (openListener === cb) openListener = null;
    };
  },
});

/** Invokes a channel and unwraps the { ok, value | error } envelope. */
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (result.ok) return result.value;
  // Only an Error's message survives the context bridge; a call whose
  // page needs the category or action answers them instead (see probe).
  throw new Error(result.error.message);
}

/** Subscribes to an event from the main process; returns an unsubscribe. */
function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const downloader: DownloaderApi = {
  probe: async (url) => {
    const answer = (await ipcRenderer.invoke(IPC.probe, url)) as IpcResult<
      ProbeResult & { probeToken: string }
    >;
    return answer.ok
      ? { ok: true, result: answer.value }
      : { ok: false, error: answer.error };
  },
  enqueue: (requests) => call(IPC.enqueue, requests),
  listJobs: () => call(IPC.listJobs),
  cancel: (id) => call(IPC.cancel, id),
  pause: (id) => call(IPC.pause, id),
  resume: (id) => call(IPC.resume, id),
  retry: (id) => call(IPC.retry, id),
  remove: (id) => call(IPC.remove, id),
  revealFile: (id) => call(IPC.revealFile, id),
  preview: (id) => call(IPC.downloadPreview, id),
  entryThumbnail: (probeToken, index) =>
    call(IPC.entryThumbnail, probeToken, index),
  openFile: (id) => call(IPC.openFile, id),
  preparePlayback: (id, audioTrack) =>
    call(IPC.preparePlayback, id, audioTrack),
  cancelPlayback: (id) => call(IPC.cancelPlayback, id),
  onPlaybackProgress: (cb) => on<PlaybackProgress>(IPC.playbackProgress, cb),
  copyDebugInfo: (id) => call(IPC.copyDebugInfo, id),
  getSettings: () => call(IPC.getSettings),
  browsers: () => call(IPC.browsers),
  openPrivacySettings: () => call(IPC.openPrivacySettings),
  updateSettings: (patch) => call(IPC.updateSettings, patch),
  chooseDownloadDir: () => call(IPC.chooseDownloadDir),
  onJobUpdated: (cb) => on<Job>(IPC.jobUpdated, cb),
  onJobRemoved: (cb) => on<string>(IPC.jobRemoved, cb),
};

const toolkits: ToolkitsApi = {
  list: () => call(IPC.toolkitsList),
  install: (id, variant) => call(IPC.toolkitsInstall, id, variant),
  cancel: (id) => call(IPC.toolkitsCancel, id),
  remove: (id) => call(IPC.toolkitsRemove, id),
  checkForUpdates: () => call(IPC.toolkitsCheckUpdates),
  onChanged: (cb) => on<ToolkitStatus[]>(IPC.toolkitsChanged, cb),
};

const externalTools: ExternalToolsApi = {
  status: () => call(IPC.externalToolsStatus),
  rescan: () => call(IPC.externalToolsRescan),
  chooseYtdlp: () => call(IPC.externalToolsChoose),
  forgetChosenYtdlp: () => call(IPC.externalToolsForget),
  setEnabled: (id, on) => call(IPC.externalToolsSetEnabled, id, on),
  onChanged: (cb) => on<ExternalToolsStatus>(IPC.externalToolsChanged, cb),
};

const tools: ToolsApi = {
  connected: () => call(IPC.toolsConnected),
  // A page cannot see where a file is on disk; only the preload can, and
  // only for files the user dropped or picked.
  run: (
    toolId,
    { files, links, outputs = [], values, attachments = {}, shown },
  ) => {
    // A saved file goes by its token; the main process looks its path up.
    const pathOf = (file: File | SavedFile) =>
      file instanceof File
        ? webUtils.getPathForFile(file)
        : { token: file.token };
    return call(IPC.toolsRun, toolId, {
      files: files.map(pathOf),
      links,
      outputs,
      values,
      attachments: Object.fromEntries(
        Object.entries(attachments).map(([key, file]) => [key, pathOf(file)]),
      ),
      ...(shown && { shown }),
    });
  },
  undo: (id) => call(IPC.toolsUndo, id),
  recording: {
    begin: (type) => call(IPC.toolsRecordingBegin, type),
    append: (id, data) => call(IPC.toolsRecordingAppend, id, data),
    finish: (id) => call(IPC.toolsRecordingFinish, id),
    discard: (id) => call(IPC.toolsRecordingDiscard, id),
    leftover: () => call(IPC.toolsRecordingLeftover),
    systemAudio: () => call(IPC.toolsRecordingSystemAudio),
  },
  list: () => call(IPC.toolsList),
  cancel: (id) => call(IPC.toolsCancel, id),
  remove: (id) => call(IPC.toolsRemove, id),
  reveal: (id, index) => call(IPC.toolsReveal, id, index),
  open: (id, index) => call(IPC.toolsOpen, id, index),
  outputFile: (id, index) => call(IPC.toolsOutputFile, id, index),
  outputText: (id, index) => call(IPC.toolsOutputText, id, index),
  playSource: (id) => call(IPC.toolsPlaySource, id),
  cancelSource: (id) => call(IPC.toolsCancelSource, id),
  originalText: (id) => call(IPC.toolsOriginalText, id),
  subtitledVideo: (id, index) => call(IPC.toolsSubtitledVideo, id, index),
  preview: (id) => call(IPC.toolsPreview, id),
  preparePlayback: (id, audioTrack) =>
    call(IPC.toolsPreparePlayback, id, audioTrack),
  cancelPlayback: (id) => call(IPC.toolsCancelPlayback, id),
  // The same channel as downloads': the player reports either by job id.
  onPlaybackProgress: (cb) => on<PlaybackProgress>(IPC.playbackProgress, cb),
  onJob: (cb) => on<ToolJob>(IPC.toolJobUpdated, cb),
  onJobRemoved: (cb) => on<string>(IPC.toolJobRemoved, cb),
  makePreview: (id, toolId, media, values, attachments = {}) =>
    call(IPC.toolsMakePreview, id, toolId, media, values, attachments),
  cancelPreview: (id) => call(IPC.toolsCancelPreview, id),
  onPreviewProgress: (cb) => on<PreviewProgress>(IPC.toolPreviewProgress, cb),
  gifBytes: (id) => call(IPC.toolsGifBytes, id),
  // As for a run: a dropped file goes by its path, a saved one by token.
  renameInfo: (files) =>
    call(
      IPC.toolsRenameInfo,
      files.map((file) =>
        file instanceof File
          ? webUtils.getPathForFile(file)
          : { token: file.token },
      ),
    ),
};

// A file an editor shows, named by token or job, never by path.
const media: MediaApi = {
  play: (ref) => call(IPC.mediaPlay, ref),
  cancelPlay: (ref) => call(IPC.mediaCancelPlay, ref),
  picture: (ref) => call(IPC.mediaPicture, ref),
  noted: (ref) => call(IPC.mediaNoted, ref),
  frame: (ref, seconds, height) => call(IPC.mediaFrame, ref, seconds, height),
  waveform: (ref, count, track) =>
    call(IPC.mediaWaveform, ref, count, track ?? 0),
  audioTracks: (ref) => call(IPC.mediaAudioTracks, ref),
  audioInfo: (ref) => call(IPC.mediaAudioInfo, ref),
  playTrack: (ref, track) => call(IPC.mediaPlayTrack, ref, track),
};

const sessions: SessionsApi = {
  save: (session) => call(IPC.sessionsSave, session),
  list: () => call(IPC.sessionsList),
  get: (id) => call(IPC.sessionsGet, id),
  remove: (id) => call(IPC.sessionsRemove, id),
  clear: () => call(IPC.sessionsClear),
  preview: (token) => call(IPC.sessionsPreview, token),
  // Only the preload can see where a file is, and only for a real File the
  // user dropped or picked; the page gets back a token, not the path.
  saveFile: (file) => {
    const path = file instanceof File ? webUtils.getPathForFile(file) : '';
    if (!path) return Promise.reject(new Error('Not a file on disk'));
    return call(IPC.sessionsAddFile, path, {
      name: file.name,
      size: file.size,
      type: file.type,
    });
  },
  onChanged: (cb) => on<null>(IPC.sessionsChanged, () => cb()),
};

// Files given to a tool page that only main can read. A folder goes by its
// path, which only the preload can see, and only for one the person dropped.
const pageInput: PageInputApi = {
  paste: () => call(PAGE_INPUT_IPC.paste),
  folder: (file) => {
    const path = file instanceof File ? webUtils.getPathForFile(file) : '';
    if (!path) return Promise.reject(new Error('Not a folder on disk'));
    return call(PAGE_INPUT_IPC.folder, path);
  },
};

// PDFs a page works on, named by a saved file's token and then by the id
// main gives back; the page never gets the file's path or its bytes.
const pdf: PdfApi = {
  open: (token) => call(PDF_IPC.open, token),
  close: (id) => {
    // Nothing waits for a close; main lets go of it either way when the
    // page goes.
    call(PDF_IPC.close, id).catch(() => {});
  },
  unlock: (id, password) => call(PDF_IPC.unlock, id, password),
  setSecret: (id, password) => call(PDF_IPC.setSecret, id, password),
  outline: (id) => call(PDF_IPC.outline, id),
  text: (id, page) => call(PDF_IPC.text, id, page),
  search: (id, query, from = 0) => call(PDF_IPC.search, id, query, from),
  fields: (id) => call(PDF_IPC.fields, id),
  links: (id, page) => call(PDF_IPC.links, id, page),
  openLink: (id, page, index) => call(PDF_IPC.openLink, id, page, index),
  onDisk: (id) => call(PDF_IPC.onDisk, id),
  reload: (id) => call(PDF_IPC.reload, id),
  reveal: (id) => call(PDF_IPC.reveal, id),
  setSecrets: (ids) => call(PDF_IPC.setSecrets, ids),
  estimate: (id) => call(PDF_IPC.estimate, id),
  compare: (id, page, preset, width) =>
    call(PDF_IPC.compare, id, page, preset, width),
  weights: (id) => call(PDF_IPC.weights, id),
  pagesOut: (pages, how) => call(PDF_IPC.pagesOut, pages, how),
  locale: () => call(PDF_IPC.locale),
  metadata: (id) => call(PDF_IPC.metadata, id),
  ink: (id, page) => call(PDF_IPC.ink, id, page),
};

const results: ResultsApi = {
  copy: (result) => call(RESULTS_IPC.copy, result),
  drag: (result) => call(RESULTS_IPC.drag, result),
  trash: (result) => call(RESULTS_IPC.trash, result),
};

contextBridge.exposeInMainWorld('results', results);
contextBridge.exposeInMainWorld('pdf', pdf);
contextBridge.exposeInMainWorld('downloader', downloader);
contextBridge.exposeInMainWorld('pageInput', pageInput);
contextBridge.exposeInMainWorld('sessions', sessions);
contextBridge.exposeInMainWorld('media', media);
contextBridge.exposeInMainWorld('tools', tools);
contextBridge.exposeInMainWorld('externalTools', externalTools);
const storage: StorageApi = {
  report: () => call(IPC.storageReport),
  clear: (id) => call(IPC.storageClear, id),
  reveal: (id) => call(IPC.storageReveal, id),
  eraseAll: () => call(IPC.storageEraseAll),
};

contextBridge.exposeInMainWorld('toolkits', toolkits);
contextBridge.exposeInMainWorld('storage', storage);
contextBridge.exposeInMainWorld('toolSettings', toolSettings);
// Cut Silences: what would be cut of the file its page shows.
contextBridge.exposeInMainWorld('silences', silences);
// Every tool's page: where its results will be saved, said by its Run button.
contextBridge.exposeInMainWorld('savesTo', savesTo);
// Cut by Words: the words of the file its page shows.
contextBridge.exposeInMainWorld('cutWords', cutWords);
contextBridge.exposeInMainWorld('signatures', signatures);
// Settings › Connected Apps: the AI apps let use Offlane.
contextBridge.exposeInMainWorld('connectedApps', connectedApps);
// Settings › Background: Offlane's background part, Stop and Restart.
contextBridge.exposeInMainWorld('background', background);
// Settings › Support: Send Diagnostics and Send Feedback.
contextBridge.exposeInMainWorld('support', support);
// Settings › Tweaks: the switches that change how the Mac behaves.
const tweaks: TweaksApi = {
  list: () => call(TWEAKS_IPC.list),
  set: (change) => call(TWEAKS_IPC.set, change),
  openSettings: (need) => call(TWEAKS_IPC.openSettings, need),
  chooseApp: () => call(TWEAKS_IPC.chooseApp),
  onChanged: (cb) => on(TWEAKS_IPC.changed, () => cb()),
};
contextBridge.exposeInMainWorld('tweaks', tweaks);
// The Recordings Library: its list, a take kept, and the edits.
contextBridge.exposeInMainWorld('recordings', recordings);
// Record Screen: the sound chosen, a start, and how a recording stands.
contextBridge.exposeInMainWorld('recordScreen', recordScreen);
// Recipes: the list, the editor, and Save as Recipe.
contextBridge.exposeInMainWorld('recipes', recipes);
// Folder rules, on the Recipes page's Folder Rules tab.
contextBridge.exposeInMainWorld('rules', rules);
// Record Meeting: its window, the meeting and its transcript.
contextBridge.exposeInMainWorld('meetings', meetings);
// Sharing anonymous usage data: the person's answer, and what is sent.
contextBridge.exposeInMainWorld('usage', usage);
// The person's Offlane account: how it stands, signing in and out.
contextBridge.exposeInMainWorld('account', account);
// What tools' pages are told of this Mac.
contextBridge.exposeInMainWorld('mac', mac);
// The engines each tool offers, for its Engine option.
contextBridge.exposeInMainWorld('engines', engines);
// Downloading engines: the sheet, their progress, Settings › Engines.
contextBridge.exposeInMainWorld('engineDownloads', engineDownloads);

// Settings › Launcher. The launcher is macOS only, so only there; the
// Settings window shows the group only when this exists.
if (process.platform === 'darwin') {
  const launcherSettings: LauncherSettingsApi = {
    get: () => call(LAUNCHER_SETTINGS_IPC.get),
    set: (patch) => call(LAUNCHER_SETTINGS_IPC.set, patch),
    startRecording: () => call(LAUNCHER_SETTINGS_IPC.startRecording),
    stopRecording: () => call(LAUNCHER_SETTINGS_IPC.stopRecording),
    resetLearning: () => call(LAUNCHER_SETTINGS_IPC.resetLearning),
    removeBinding: (itemId) =>
      call(LAUNCHER_SETTINGS_IPC.removeBinding, itemId),
    removePin: (id) => call(LAUNCHER_SETTINGS_IPC.removePin, id),
    openLoginItems: () => call(LAUNCHER_SETTINGS_IPC.openLoginItems),
    resetDatabase: () => call(LAUNCHER_SETTINGS_IPC.resetDatabase),
    openScriptsFolder: () => call(LAUNCHER_SETTINGS_IPC.openScriptsFolder),
    chooseScriptsFolder: () => call(LAUNCHER_SETTINGS_IPC.chooseScriptsFolder),
    turnOffScripts: () => call(LAUNCHER_SETTINGS_IPC.turnOffScripts),
    addExcludedApp: () => call(LAUNCHER_SETTINGS_IPC.addExcludedApp),
    removeExcludedApp: (bundleId) =>
      call(LAUNCHER_SETTINGS_IPC.removeExcludedApp, bundleId),
    requestPermission: (name) =>
      call(LAUNCHER_SETTINGS_IPC.requestPermission, name),
  };
  contextBridge.exposeInMainWorld('launcherSettings', launcherSettings);
  // Settings › Launcher's apps that stay open as their last window closes.
  const lastWindowApps: LastWindowAppsApi = {
    add: () => call(LAST_WINDOW_IPC.add),
    remove: (bundleId) => call(LAST_WINDOW_IPC.remove, bundleId),
  };
  contextBridge.exposeInMainWorld('lastWindowApps', lastWindowApps);
  // Settings › Launcher › File Search: the folders looked in, Look Again,
  // Delete Index and the Full Disk Access pane; and word that the
  // settings changed, which the page answers by asking for them again.
  // What the core sent with it isn't handed on.
  const fileSearch: FileSearchApi = {
    addFolder: () => call(FILE_SEARCH_IPC.addFolder),
    removeFolder: (folder) => call(FILE_SEARCH_IPC.removeFolder, folder),
    lookAgain: () => call(FILE_SEARCH_IPC.lookAgain),
    deleteIndex: () => call(FILE_SEARCH_IPC.deleteIndex),
    openFullDisk: () => call(FILE_SEARCH_IPC.openFullDisk),
    onChanged: (listener) => on(FILE_SEARCH_IPC.changed, () => listener()),
  };
  contextBridge.exposeInMainWorld('fileSearch', fileSearch);
  // The Activity Board: its readings and history, and opening its window.
  const activityBoard: ActivityBoardApi = {
    live: () => call(ACTIVITY_IPC.live),
    stop: () => call(ACTIVITY_IPC.stop),
    history: (after) => call(ACTIVITY_IPC.history, after),
    open: () => call(ACTIVITY_IPC.open),
  };
  contextBridge.exposeInMainWorld('activityBoard', activityBoard);
  // Disk Tidy: each part's scan, its rows a page at a time, and what is
  // ticked moved to the Trash, named by the ids a scan gave.
  const diskTidy: DiskTidyApi = {
    reports: () => call(TIDY_IPC.reports),
    scan: (downloadAge) => call(TIDY_IPC.scan, downloadAge),
    items: (rule, offset) => call(TIDY_IPC.items, rule, offset),
    trash: (ids) => call(TIDY_IPC.trash, ids),
    emptyTrash: () => call(TIDY_IPC.emptyTrash),
    duplicatesScan: (choice) => call(TIDY_IPC.duplicatesScan, choice),
    duplicatesGroups: (kind, offset) =>
      call(TIDY_IPC.duplicatesGroups, kind, offset),
    duplicatesTrash: (ids) => call(TIDY_IPC.duplicatesTrash, ids),
    appsScan: (months) => call(TIDY_IPC.appsScan, months),
    appsItems: (section, offset) => call(TIDY_IPC.appsItems, section, offset),
    appsTrash: (ids) => call(TIDY_IPC.appsTrash, ids),
    open: () => call(TIDY_IPC.open),
  };
  contextBridge.exposeInMainWorld('diskTidy', diskTidy);
  // Settings › Launcher › Work Sessions: the lists saved and the time kept.
  const workSessions: WorkSessionsApi = {
    state: () => call(WORK_SESSIONS_IPC.state),
    history: (before) => call(WORK_SESSIONS_IPC.history, before),
    deleteList: (name) => call(WORK_SESSIONS_IPC.deleteList, name),
    clearHistory: () => call(WORK_SESSIONS_IPC.clearHistory),
  };
  contextBridge.exposeInMainWorld('workSessions', workSessions);
  // Settings › Launcher › Captures: the wait before a capture, and a
  // window's shadow.
  const captureOptions: CaptureOptionsApi = {
    get: () => call(CAPTURE_OPTIONS_IPC.get),
    set: (patch) => call(CAPTURE_OPTIONS_IPC.set, patch),
  };
  contextBridge.exposeInMainWorld('captureOptions', captureOptions);
  // Settings › Launcher › Notes Folder: the folder, chosen in macOS's own
  // dialog, the pattern of the day's note, and Turn Off.
  const notesFolder: NotesFolderApi = {
    state: () => call(NOTES_FOLDER_IPC.state),
    choose: () => call(NOTES_FOLDER_IPC.choose),
    setPattern: (pattern) => call(NOTES_FOLDER_IPC.setPattern, pattern),
    turnOff: () => call(NOTES_FOLDER_IPC.turnOff),
  };
  contextBridge.exposeInMainWorld('notesFolder', notesFolder);
  // The Offlane folder, asked for on first start, from Home and in
  // Settings: the page is told words, and never names a folder.
  const offlaneFolder: OfflaneFolderApi = {
    state: () => call(OFFLANE_FOLDER_IPC.state),
    suggest: () => call(OFFLANE_FOLDER_IPC.suggest),
    change: () => call(OFFLANE_FOLDER_IPC.change),
    open: () => call(OFFLANE_FOLDER_IPC.open),
    use: (choice) => call(OFFLANE_FOLDER_IPC.use, choice),
    setPassword: (password) => call(OFFLANE_FOLDER_IPC.setPassword, password),
    unlock: (password) => call(OFFLANE_FOLDER_IPC.unlock, password),
    details: () => call(OFFLANE_FOLDER_IPC.details),
    size: () => call(OFFLANE_FOLDER_IPC.size),
    move: () => call(OFFLANE_FOLDER_IPC.move),
    confirmMove: () => call(OFFLANE_FOLDER_IPC.confirmMove),
    useHere: () => call(OFFLANE_FOLDER_IPC.useHere),
    check: () => call(OFFLANE_FOLDER_IPC.check),
    stop: () => call(OFFLANE_FOLDER_IPC.stop),
    reveal: () => call(OFFLANE_FOLDER_IPC.reveal),
    resultsHere: () => call(OFFLANE_FOLDER_IPC.resultsHere),
    changePassword: (change) => call(OFFLANE_FOLDER_IPC.changePassword, change),
    trashOld: () => call(OFFLANE_FOLDER_IPC.trashOld),
    keepOld: () => call(OFFLANE_FOLDER_IPC.keepOld),
    // Only while the trace is on: otherwise the page has nothing to send.
    ...(folderTraceOn(process.env) && {
      trace: (entry: FolderTraceEntry) =>
        ipcRenderer.send(FOLDER_TRACE_IPC.report, entry),
    }),
  };
  contextBridge.exposeInMainWorld('offlaneFolder', offlaneFolder);
  // What this Mac still needs once a folder is opened: the page names each
  // thing by its key alone.
  const stillNeeded: StillNeededApi = {
    list: (caller, cursor) => call(STILL_NEEDED_IPC.list, caller, cursor),
    press: (caller, key) => call(STILL_NEEDED_IPC.press, caller, key),
  };
  contextBridge.exposeInMainWorld('stillNeeded', stillNeeded);
  // Settings › Launcher › Break Nudges: the switch and its two lengths.
  const breakNudges: BreakNudgesApi = {
    state: () => call(BREAKS_IPC.state),
    set: (change) => call(BREAKS_IPC.set, change),
  };
  contextBridge.exposeInMainWorld('breakNudges', breakNudges);
  // Settings › Launcher › Agenda: the notification, the menu bar line, the
  // calendars read, and Calendar's permission.
  const agenda: AgendaApi = {
    alerts: () => call(AGENDA_IPC.alerts),
    setAlerts: (change) => call(AGENDA_IPC.setAlerts, change),
    calendars: () => call(AGENDA_IPC.calendars),
    choose: (calendars) => call(AGENDA_IPC.choose, calendars),
    allow: () => call(AGENDA_IPC.allow),
    openSettings: (pane) => call(AGENDA_IPC.openSettings, pane),
  };
  contextBridge.exposeInMainWorld('agenda', agenda);
  // The Today page: the day's events, reminders and free time.
  const today: TodayApi = {
    day: () => call(TODAY_IPC.day),
    tick: (id, done) => call(TODAY_IPC.tick, id, done),
    move: (id) => call(TODAY_IPC.move, id),
    focus: (on) => call(TODAY_IPC.focus, on),
    allowReminders: () => call(TODAY_IPC.allowReminders),
    join: (id) => call(TODAY_IPC.join, id),
    record: () => call(TODAY_IPC.record),
  };
  contextBridge.exposeInMainWorld('today', today);
  // Settings › Launcher › Save as Project: the browsers whose tabs it may
  // read, each of which can be stopped.
  const projects: ProjectsApi = {
    browsers: () => call(PROJECTS_IPC.browsers),
    stopReading: (bundleId) => call(PROJECTS_IPC.stopReading, bundleId),
  };
  contextBridge.exposeInMainWorld('projects', projects);
  // Search Recordings: its switches, and recordings left out of it.
  const recordingSearch: RecordingSearchApi = {
    state: () => call(RECORDING_SEARCH_IPC.state),
    set: (change) => call(RECORDING_SEARCH_IPC.set, change),
    leaveOut: (recording) => call(RECORDING_SEARCH_IPC.leaveOut, recording),
    leftOut: () => call(RECORDING_SEARCH_IPC.leftOut),
    putBack: (id) => call(RECORDING_SEARCH_IPC.putBack, id),
  };
  contextBridge.exposeInMainWorld('recordingSearch', recordingSearch);
  // Make Notes: notes from a recording, its switch, and the reminder to
  // tell the others before the first meeting is recorded.
  const meetingNotes: MeetingNotesApi = {
    state: () => call(MEETING_NOTES_IPC.state),
    set: (on) => call(MEETING_NOTES_IPC.set, on),
    make: (recording) => call(MEETING_NOTES_IPC.make, recording),
    cancel: () => call(MEETING_NOTES_IPC.cancel),
    remind: (notes, point) => call(MEETING_NOTES_IPC.remind, notes, point),
    addToFolder: (notes) => call(MEETING_NOTES_IPC.addToFolder, notes),
    openInPad: (notes) => call(MEETING_NOTES_IPC.openInPad, notes),
    play: (recording, at) => call(MEETING_NOTES_IPC.play, recording, at),
    reminder: () => call(MEETING_NOTES_IPC.reminder),
    reminderSeen: () => call(MEETING_NOTES_IPC.reminderSeen),
  };
  contextBridge.exposeInMainWorld('meetingNotes', meetingNotes);
  // Settings › Launcher › Speak to Type: what was said, and how much.
  const speakHistory: SpeakHistoryApi = {
    history: (before, query) => call(SPEAK_HISTORY_IPC.history, before, query),
    remove: (id) => call(SPEAK_HISTORY_IPC.remove, id),
    clearHistory: () => call(SPEAK_HISTORY_IPC.clearHistory),
    stats: () => call(SPEAK_HISTORY_IPC.stats),
    clearStats: () => call(SPEAK_HISTORY_IPC.clearStats),
  };
  contextBridge.exposeInMainWorld('speakHistory', speakHistory);
  // And the microphones it can hear, for the one it listens with.
  const speakToType: SpeakToTypeApi = {
    microphones: () => call(SPEAK_TO_TYPE_IPC.microphones),
  };
  contextBridge.exposeInMainWorld('speakToType', speakToType);
  // Read Aloud, for a run's text result, by the run's id and its place.
  const readAloud: ReadAloudApi = {
    result: (jobId, index = 0) => call(READ_ALOUD_IPC.result, jobId, index),
  };
  contextBridge.exposeInMainWorld('readAloud', readAloud);
  // Settings › Keys and Names: every short name and hotkey in the launcher.
  const launcherKeys: KeysApi = {
    get: (from) => call(KEYS_IPC.get, from),
    set: (itemId, change) => call(KEYS_IPC.set, itemId, change),
  };
  contextBridge.exposeInMainWorld('launcherKeys', launcherKeys);
  // Settings › Launcher's choice between the app's own launcher and the
  // native one.
  const launcherKind: LauncherKindApi = {
    get: () => call(LAUNCHER_KIND_IPC.get),
    set: (kind) => call(LAUNCHER_KIND_IPC.set, kind),
  };
  contextBridge.exposeInMainWorld('launcherKind', launcherKind);
  // Settings › Launcher's colour schemes.
  contextBridge.exposeInMainWorld('launcherSchemes', launcherSchemes);
  contextBridge.exposeInMainWorld('windowActions', windowActions);
}
