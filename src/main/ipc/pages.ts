// Which of the app's pages may send each message to main, and which method
// it reaches. The app holds every scope, so the methods can't tell its pages
// apart: this table is where they are kept apart, as they were before
// methods, each page keeping exactly what its preload gives it. A channel
// answers one page only, and a message from any other page, or from a page
// that went elsewhere, is refused before it is looked at.
//
// Data and pure functions only: no Electron value is imported, so tests read
// the table as it is.
import { IPC } from 'offlane-core/shared/ipc';
import { ENGINE_DOWNLOADS_IPC } from 'offlane-core/shared/engineDownloads';
import { ENGINE_IPC } from 'offlane-core/shared/engines';
import { MAC_IPC } from 'offlane-core/shared/helper/reasons';
import {
  APP_OPEN,
  LAUNCHER_IPC,
  LAUNCHER_SETTINGS_IPC,
} from 'offlane-core/shared/launcher/types';
import { WINDOW_IPC } from 'offlane-core/shared/launcher/window';
import { PAGE_INPUT_IPC } from 'offlane-core/shared/pageInput';
import { SIGNATURES_IPC } from 'offlane-core/shared/pdf/signatures';
import { PDF_IPC } from 'offlane-core/shared/pdf/types';
import { RESULTS_IPC } from 'offlane-core/shared/results';
import { TOOL_SETTINGS_IPC } from 'offlane-core/shared/toolSettings';
import { ACCOUNT_IPC } from '../../shared/account';
import { BACKGROUND_IPC } from '../../shared/background';
import { CONNECTED_APPS_IPC } from '../../shared/connectedApps';
import { CORE_STATE_IPC } from '../../shared/coreState';
import { ACTIVITY_IPC } from '../../shared/launcher/activityBoard';
import { TIDY_IPC } from '../../shared/launcher/diskTidy';
import { KEYS_IPC } from '../../shared/launcher/keysPage';
import { LAST_WINDOW_IPC } from '../../shared/launcher/macSwitches';
import { FILE_SEARCH_IPC } from '../../shared/launcher/fileSearch';
import { PREPARING_IPC } from '../../shared/launcher/preparing';
import { WORK_SESSIONS_IPC } from '../../shared/launcher/workSessions';
import { SPEAK_HISTORY_IPC } from '../../shared/launcher/speakHistory';
import { SPEAK_TO_TYPE_IPC } from '../../shared/launcher/speakSettings';
import { READ_ALOUD_IPC } from '../../shared/launcher/reading';
import { SCHEMES_IPC } from '../../shared/launcher/schemeList';
import { EDGE_TRAY_IPC } from '../../shared/launcher/edgeTray';
import {
  CAPTURE_OPTIONS_IPC,
  CAPTURE_SCREEN_IPC,
} from '../../shared/capture/cardScreen';
import { FILE_ACCESS_IPC } from '../../shared/launcher/filesView';
import { GRID_IPC } from '../../shared/launcher/gridView';
import { OVERLAY_IPC } from '../../shared/launcher/overlay';
import { PANEL_IPC } from '../../shared/launcher/size';
import { UNDO_NEXT_IPC } from '../../shared/launcher/undoNext';
import { FOLDER_TRACE_IPC } from '../../shared/folderTrace';
import { TRACE_IPC } from '../../shared/launcher/trace';
import { WALKTHROUGH_IPC } from '../../shared/launcher/walkthrough';
import { LAUNCHER_KIND_IPC } from '../../shared/launcherKind';
import { RECORDINGS_IPC } from '../../shared/recordings';
import { SILENCES_IPC } from '../../shared/silences';
import { SAVES_TO_IPC } from '../../shared/savesTo';
import { CUT_WORDS_IPC } from '../../shared/cutWords';
import { RECORD_SCREEN_IPC } from '../../shared/recordScreen';
import { RECIPES_IPC } from '../../shared/recipes/ipc';
import { RULES_IPC } from '../../shared/rules/ipc';
import { MEETING_IPC } from '../../shared/meetings';
import { NOTES_FOLDER_IPC } from '../../shared/notesFolder';
import { OFFLANE_FOLDER_IPC } from '../../shared/offlaneFolder';
import { STILL_NEEDED_IPC } from '../../shared/stillNeeded';
import { BREAKS_IPC } from '../../shared/breakNudges';
import { AGENDA_IPC } from '../../shared/agenda';
import { TODAY_IPC } from '../../shared/today';
import { PROJECTS_IPC } from '../../shared/projects';
import { RECORDING_SEARCH_IPC } from '../../shared/recordingSearch';
import { MEETING_NOTES_IPC } from '../../shared/meetingNotes';
import { SUPPORT_IPC } from '../../shared/support';
import { TWEAKS_IPC } from '../../shared/tweaks';
import { USAGE_IPC } from '../../shared/usage';
import { PAD_IPC } from '../../shared/pad/window';
import { APP_LOOK_IPC } from '../../shared/appLook';
import { APP_ACCENT_IPC } from '../../shared/focusRing';

/** The app's pages: the main window's, the launcher's panel (and the pill
 *  it shows, which is the same page), and Pad's window. */
export type PageName = 'main' | 'launcher' | 'pad';

/** What every URL of each page starts with. */
export type PageOrigins = Readonly<Record<PageName, string>>;

/**
 * One message a page may send. `method` is the one method it reaches: all
 * of it, or, where the app does screen work too (a dialog, the Finder, the
 * clipboard, a drag), the method it asks first. Null for the app's own
 * work, which reaches no method at all.
 */
export type PageChannel = { page: PageName; method: string | null };

/** The main window's own messages, which name no table of their own. */
export const APP_IPC = {
  /** page → main, one way: ⌘W with only the pinned Home tab left. */
  quit: 'quit',
  /** page → main, one way: whether a tool's canvas is on screen. */
  canvasShown: 'canvas-shown',
  /** page → main, one way: whether it has something to save to History. */
  saving: 'page-saving',
  /** main → page: the window is to close, and waits for the page to save
   *  what it has yet to. */
  saveNow: 'save-now',
  version: 'app-version',
  /** The commit the app was built from, shortened; '' when not known. */
  commit: 'app-commit',
  /** main → page: the save folder changed, with the new one as words. */
  saveFolderChanged: 'save-folder-changed',
  contextMenu: 'context-menu',
} as const;

const main = (method: string | null): PageChannel => ({
  page: 'main',
  method,
});
const launcher = (method: string | null): PageChannel => ({
  page: 'launcher',
  method,
});
const pad = (method: string | null): PageChannel => ({ page: 'pad', method });

/** Every message a page may send, by channel. */
export const PAGE_CHANNELS: Readonly<Record<string, PageChannel>> =
  Object.freeze({
    // The window itself.
    [APP_IPC.quit]: main(null),
    [APP_IPC.canvasShown]: main(null),
    [APP_IPC.saving]: main(null),
    [APP_IPC.version]: main(null),
    [APP_IPC.commit]: main(null),
    [APP_IPC.contextMenu]: main(null),
    // The look macOS is in, asked as the page loads.
    [APP_LOOK_IPC.now]: main(null),

    // Downloads.
    [IPC.probe]: main('dl.probe'),
    [IPC.enqueue]: main('dl.enqueue'),
    [IPC.listJobs]: main('dl.list'),
    [IPC.cancel]: main('dl.cancel'),
    [IPC.pause]: main('dl.pause'),
    [IPC.resume]: main('dl.resume'),
    [IPC.retry]: main('dl.retry'),
    [IPC.remove]: main('dl.remove'),
    [IPC.downloadPreview]: main('dl.preview'),
    [IPC.entryThumbnail]: main('dl.entryThumbnail'),
    [IPC.revealFile]: main('dl.outputPath'),
    [IPC.openFile]: main('dl.outputPath'),
    [IPC.preparePlayback]: main('dl.outputPath'),
    [IPC.cancelPlayback]: main(null),
    [IPC.copyDebugInfo]: main('dl.debugInfo'),

    // Settings and what each tool was last run with.
    [IPC.getSettings]: main('settings.get'),
    [IPC.browsers]: main('settings.browsers'),
    [IPC.openPrivacySettings]: main(null),
    [IPC.updateSettings]: main('settings.update'),
    [IPC.chooseDownloadDir]: main('settings.update'),
    [TOOL_SETTINGS_IPC.all]: main('toolSettings.all'),

    // Toolkits and yt-dlp.
    [IPC.toolkitsList]: main('toolkits.list'),
    [IPC.toolkitsInstall]: main('toolkits.install'),
    [IPC.toolkitsCancel]: main('toolkits.cancel'),
    [IPC.toolkitsRemove]: main('toolkits.remove'),
    [IPC.toolkitsCheckUpdates]: main('toolkits.checkUpdates'),
    [IPC.externalToolsStatus]: main('external.status'),
    [IPC.externalToolsRescan]: main('external.rescan'),
    [IPC.externalToolsChoose]: main('external.setPath'),
    [IPC.externalToolsForget]: main('external.forget'),
    [IPC.externalToolsSetEnabled]: main('external.setEnabled'),

    // Settings › Storage.
    [IPC.storageReport]: main('storage.report'),
    [IPC.storageClear]: main('storage.clear'),
    [IPC.storageReveal]: main('storage.revealPath'),
    [IPC.storageEraseAll]: main('storage.eraseAll'),

    // Tools and their jobs.
    [IPC.toolsConnected]: main('catalog.list'),
    [IPC.toolsRun]: main('tools.run'),
    [IPC.toolsRenameInfo]: main('tools.renameInfo'),
    [SAVES_TO_IPC.tools]: main('tools.saveTargets'),
    [IPC.toolsList]: main('jobs.list'),
    [IPC.toolsCancel]: main('jobs.cancel'),
    [IPC.toolsRemove]: main('jobs.remove'),
    [IPC.toolsUndo]: main('jobs.undo'),
    [IPC.toolsReveal]: main('jobs.revealPath'),
    [IPC.toolsOpen]: main('jobs.outputPath'),
    [IPC.toolsOutputFile]: main('jobs.outputFile'),
    [IPC.toolsPreview]: main('jobs.preview'),
    [IPC.toolsPreparePlayback]: main('jobs.outputPath'),
    [IPC.toolsCancelPlayback]: main(null),
    [IPC.toolsOutputText]: main('jobs.outputText'),
    [IPC.toolsOriginalText]: main('jobs.originalText'),
    [IPC.toolsSubtitledVideo]: main('jobs.subtitledVideo'),
    // A run's text, read by main and then read aloud by the core.
    [READ_ALOUD_IPC.result]: main('launcher.readAloud'),
    [IPC.toolsPlaySource]: main('jobs.sourcePath'),
    [IPC.toolsCancelSource]: main(null),
    [IPC.toolsMakePreview]: main('jobs.makePreview'),
    [IPC.toolsCancelPreview]: main('jobs.cancelPreview'),
    [IPC.toolsGifBytes]: main('jobs.gifBytes'),
    [IPC.toolsRecordingBegin]: main('recordings.begin'),
    [IPC.toolsRecordingAppend]: main('recordings.append'),
    [IPC.toolsRecordingFinish]: main('recordings.finish'),
    [IPC.toolsRecordingDiscard]: main('recordings.discard'),
    [IPC.toolsRecordingLeftover]: main('recordings.leftover'),
    [IPC.toolsRecordingSystemAudio]: main('recordings.systemAudio'),
    // Record Meeting, a window of the main window's page: the meeting the
    // core records, each stream's pieces, and its transcript; opening the
    // window, and showing what a meeting became in the main window.
    [MEETING_IPC.state]: main('meetings.state'),
    [MEETING_IPC.lines]: main('meetings.lines'),
    [MEETING_IPC.begin]: main('meetings.begin'),
    [MEETING_IPC.append]: main('meetings.append'),
    [MEETING_IPC.finish]: main('meetings.finish'),
    [MEETING_IPC.discard]: main('meetings.discard'),
    [MEETING_IPC.open]: main(null),
    [MEETING_IPC.show]: main(null),
    // Record Screen: how a recording stands, the sound chosen, and a start,
    // pause or stop, each the core's to do.
    [RECORD_SCREEN_IPC.state]: main('capture.record.state'),
    [RECORD_SCREEN_IPC.setOptions]: main('capture.record.setOptions'),
    [RECORD_SCREEN_IPC.start]: main('capture.record.start'),
    [RECORD_SCREEN_IPC.cancel]: main('capture.record.cancel'),
    [RECORD_SCREEN_IPC.pause]: main('capture.record.pause'),
    [RECORD_SCREEN_IPC.resume]: main('capture.record.resume'),
    [RECORD_SCREEN_IPC.stop]: main('capture.record.stop'),

    // History, and the files a page was given.
    [IPC.sessionsSave]: main('sessions.save'),
    [IPC.sessionsList]: main('sessions.page'),
    [IPC.sessionsGet]: main('sessions.get'),
    [IPC.sessionsRemove]: main('sessions.remove'),
    [IPC.sessionsClear]: main('sessions.clear'),
    [IPC.sessionsAddFile]: main('sessions.addFile'),
    [IPC.sessionsPreview]: main('sessions.preview'),
    [PAGE_INPUT_IPC.paste]: main('sessions.addFile'),
    [PAGE_INPUT_IPC.folder]: main('sessions.addFile'),

    // An editor's file. Playing it is the app's, as its player is.
    [IPC.mediaFrame]: main('media.frame'),
    [IPC.mediaNoted]: main('media.noted'),
    [IPC.mediaWaveform]: main('media.waveform'),
    [IPC.mediaAudioTracks]: main('media.audioTracks'),
    [IPC.mediaAudioInfo]: main('media.audioInfo'),
    [SILENCES_IPC.pauses]: main('media.pauses'),
    [CUT_WORDS_IPC.words]: main('media.words'),
    [CUT_WORDS_IPC.stop]: main(null),
    [IPC.mediaPlay]: main(null),
    [IPC.mediaPicture]: main(null),
    [IPC.mediaCancelPlay]: main(null),
    [IPC.mediaPlayTrack]: main(null),

    // What runs and downloads made, copied, dragged out or trashed.
    [RESULTS_IPC.copy]: main('results.files'),
    [RESULTS_IPC.drag]: main('results.files'),
    [RESULTS_IPC.trash]: main('results.trash'),

    // PDFs and saved signatures.
    [PDF_IPC.open]: main('pdf.open'),
    [PDF_IPC.close]: main('pdf.close'),
    [PDF_IPC.unlock]: main('pdf.unlock'),
    [PDF_IPC.setSecret]: main('pdf.setSecret'),
    [PDF_IPC.setSecrets]: main('pdf.setSecrets'),
    [PDF_IPC.outline]: main('pdf.outline'),
    [PDF_IPC.text]: main('pdf.text'),
    [PDF_IPC.search]: main('pdf.search'),
    [PDF_IPC.fields]: main('pdf.fields'),
    [PDF_IPC.links]: main('pdf.links'),
    [PDF_IPC.ink]: main('pdf.ink'),
    [PDF_IPC.weights]: main('pdf.weights'),
    [PDF_IPC.metadata]: main('pdf.metadata'),
    [PDF_IPC.onDisk]: main('pdf.onDisk'),
    [PDF_IPC.reload]: main('pdf.reload'),
    [PDF_IPC.locale]: main('pdf.locale'),
    [PDF_IPC.estimate]: main('pdf.estimate'),
    [PDF_IPC.compare]: main('pdf.compare'),
    [PDF_IPC.openLink]: main('pdf.linkToOpen'),
    [PDF_IPC.reveal]: main('pdf.filePath'),
    [PDF_IPC.pagesOut]: main('pdf.makePages'),
    [SIGNATURES_IPC.list]: main('signatures.list'),
    [SIGNATURES_IPC.picture]: main('signatures.picture'),
    [SIGNATURES_IPC.add]: main('signatures.add'),
    [SIGNATURES_IPC.remove]: main('signatures.remove'),

    // Settings › Connected Apps: the AI apps let in, as the core's grants.
    // The folder dialog and the clipboard are the app's own; the folders
    // the dialog gives reach a grant only through Add.
    [CONNECTED_APPS_IPC.list]: main('grants.list'),
    [CONNECTED_APPS_IPC.activity]: main('audit.list'),
    [CONNECTED_APPS_IPC.chooseFolder]: main(null),
    [CONNECTED_APPS_IPC.add]: main('grants.create'),
    [CONNECTED_APPS_IPC.revoke]: main('grants.revoke'),
    [CONNECTED_APPS_IPC.rotate]: main('grants.rotate'),
    [CONNECTED_APPS_IPC.copy]: main(null),

    // Settings › Background: the core's own process, what it is doing,
    // Stop and Restart, asked on the app's own connection.
    [BACKGROUND_IPC.status]: main('core.status'),
    [BACKGROUND_IPC.stop]: main('core.stop'),
    [BACKGROUND_IPC.restart]: main('core.restart'),
    // Start at Login is macOS's to keep, asked by the app itself.
    [BACKGROUND_IPC.startAtLogin]: main(null),
    [BACKGROUND_IPC.setStartAtLogin]: main(null),
    [BACKGROUND_IPC.openLoginItems]: main(null),

    // Settings › Support: the diagnostics file and the feedback email,
    // both made by the core, asked on the app's own connection.
    [SUPPORT_IPC.diagnostics]: main('diagnostics.send'),
    [SUPPORT_IPC.feedback]: main('feedback.send'),

    // Settings › Tweaks: the core's list of tweaks and a change to one,
    // asked on the app's own connection. Opening System Settings where a
    // permission is allowed, and the dialog an app is chosen in, are the
    // app's own.
    [TWEAKS_IPC.list]: main('tweaks.list'),
    [TWEAKS_IPC.set]: main('tweaks.set'),
    [TWEAKS_IPC.openSettings]: main(null),
    [TWEAKS_IPC.chooseApp]: main(null),

    // The Recordings Library: the core's list of the chosen folder, a take
    // kept, and the edits. The folder dialog is the app's own, and what it
    // gives reaches the core only through Choose Folder.
    [RECORDINGS_IPC.state]: main('recordingsLibrary.state'),
    [RECORDINGS_IPC.chooseFolder]: main('recordingsLibrary.setFolder'),
    [RECORDINGS_IPC.setMicrophone]: main('recordingsLibrary.setMicrophone'),
    [RECORDINGS_IPC.list]: main('recordingsLibrary.list'),
    [RECORDINGS_IPC.rename]: main('recordingsLibrary.rename'),
    [RECORDINGS_IPC.trim]: main('recordingsLibrary.trim'),
    [RECORDINGS_IPC.cutOut]: main('recordingsLibrary.cutOut'),
    [RECORDINGS_IPC.split]: main('recordingsLibrary.split'),
    [RECORDINGS_IPC.keep]: main('recordingsLibrary.keep'),
    [RECORDINGS_IPC.waveform]: main('recordingsLibrary.waveform'),
    [RECORDINGS_IPC.file]: main('recordingsLibrary.file'),
    [RECORDINGS_IPC.transcribe]: main('recordingsLibrary.transcribe'),

    // Recipes: the core's, asked as the page. The file a recipe is read
    // from and the folder one saves in are chosen in the app's own
    // dialogs; what was saved is shown in Finder by main.
    [RECIPES_IPC.list]: main('recipes.list'),
    [RECIPES_IPC.get]: main('recipes.get'),
    [RECIPES_IPC.check]: main('recipes.check'),
    [RECIPES_IPC.save]: main('recipes.save'),
    [RECIPES_IPC.remove]: main('recipes.remove'),
    [RECIPES_IPC.importFile]: main('recipes.import'),
    [RECIPES_IPC.exportFile]: main('recipes.export'),
    [RECIPES_IPC.chooseFolder]: main(null),
    [RECIPES_IPC.run]: main('recipes.run'),
    [RECIPES_IPC.saveTargets]: main('recipes.saveTargets'),
    [RECIPES_IPC.runs]: main('recipes.runs'),
    [RECIPES_IPC.cancelRun]: main('recipes.cancelRun'),
    [RECIPES_IPC.undoRun]: main('recipes.undoRun'),
    [RECIPES_IPC.revealRun]: main('recipes.runs'),
    // Finder's right-click menu: which recipes are in it, and a switch on
    // each; the core writes and removes its Quick Actions.
    [RECIPES_IPC.finder]: main('recipes.finder'),
    [RECIPES_IPC.setFinder]: main('recipes.setFinder'),

    // Folder rules, on the Recipes page: kept, checked, paused and run by
    // the core. A rule's folders reach the page as tokens, and what a rule
    // did by file names; folders are chosen in the app's own dialog.
    [RULES_IPC.list]: main('rules.list'),
    [RULES_IPC.save]: main('rules.save'),
    [RULES_IPC.remove]: main('rules.remove'),
    [RULES_IPC.pause]: main('rules.pause'),
    [RULES_IPC.dryRun]: main('rules.dryRun'),
    [RULES_IPC.runHere]: main('rules.runHere'),
    [RULES_IPC.log]: main('rules.log'),
    [RULES_IPC.undo]: main('rules.undo'),
    [RULES_IPC.chooseFolder]: main(null),

    // Sharing anonymous usage data: the person's answer, what was sent,
    // and what the window reports of itself, checked before it goes on.
    [USAGE_IPC.state]: main('usage.state'),
    [USAGE_IPC.set]: main('usage.set'),
    [USAGE_IPC.asked]: main('usage.asked'),
    [USAGE_IPC.track]: main('usage.track'),
    [USAGE_IPC.recent]: main('usage.recent'),

    // The person's Offlane account. Finishing a sign-in is not here: only
    // a link into the app does that, never a page. Nor is deleting the
    // account, which is done only on its page on the website.
    [ACCOUNT_IPC.get]: main('account.get'),
    [ACCOUNT_IPC.signIn]: main('account.signIn'),
    [ACCOUNT_IPC.cancelSignIn]: main('account.cancelSignIn'),
    [ACCOUNT_IPC.signOut]: main('account.signOut'),
    [ACCOUNT_IPC.refresh]: main('account.refresh'),
    [ACCOUNT_IPC.manage]: main('account.manageUrl'),

    // Engines and this Mac.
    [ENGINE_IPC.view]: main('engines.view'),
    [ENGINE_DOWNLOADS_IPC.view]: main('engines.downloads'),
    [ENGINE_DOWNLOADS_IPC.languages]: main('engines.languages'),
    [ENGINE_DOWNLOADS_IPC.sheet]: main('engines.sheet'),
    [ENGINE_DOWNLOADS_IPC.start]: main('engines.download'),
    [ENGINE_DOWNLOADS_IPC.cancel]: main('engines.cancel'),
    [ENGINE_DOWNLOADS_IPC.remove]: main('engines.remove'),
    [ENGINE_DOWNLOADS_IPC.update]: main('engines.update'),
    [MAC_IPC.view]: main('mac.view'),
    [MAC_IPC.recheck]: main('mac.refresh'),
    [MAC_IPC.installSpeech]: main('mac.installSpeech'),
    [MAC_IPC.openSettings]: main(null),

    // Settings › Launcher: the launcher's settings, from the main window.
    [LAUNCHER_SETTINGS_IPC.get]: main('launcher.settings.get'),
    [LAUNCHER_SETTINGS_IPC.set]: main('launcher.settings.set'),
    [LAUNCHER_SETTINGS_IPC.resetLearning]: main(
      'launcher.settings.resetLearning',
    ),
    [LAUNCHER_SETTINGS_IPC.resetDatabase]: main(
      'launcher.settings.resetDatabase',
    ),
    [LAUNCHER_SETTINGS_IPC.removeBinding]: main('launcher.bindings.remove'),
    [LAUNCHER_SETTINGS_IPC.removePin]: main('launcher.pins.remove'),
    [LAUNCHER_SETTINGS_IPC.addExcludedApp]: main('launcher.excludedApps.add'),
    [LAUNCHER_SETTINGS_IPC.removeExcludedApp]: main(
      'launcher.excludedApps.remove',
    ),
    [LAUNCHER_SETTINGS_IPC.requestPermission]: main(
      'launcher.permissions.request',
    ),
    // The apps that stay open as their last window closes.
    [LAST_WINDOW_IPC.add]: main('launcher.lastWindowApps.add'),
    [LAST_WINDOW_IPC.remove]: main('launcher.lastWindowApps.remove'),
    // Settings › Launcher › File Search: a folder added or taken off, every
    // folder looked through again, the index deleted, and the pane where
    // Full Disk Access is turned on, which main opens.
    [FILE_SEARCH_IPC.addFolder]: main('launcher.fileIndex.addFolder'),
    [FILE_SEARCH_IPC.removeFolder]: main('launcher.fileIndex.removeFolder'),
    [FILE_SEARCH_IPC.lookAgain]: main('launcher.fileIndex.lookAgain'),
    [FILE_SEARCH_IPC.deleteIndex]: main('launcher.fileIndex.delete'),
    [FILE_SEARCH_IPC.openFullDisk]: main(null),
    // The Activity Board, a window of the main window's page: its readings
    // and history, and opening it from Settings.
    [ACTIVITY_IPC.live]: main('launcher.activity.watch'),
    [ACTIVITY_IPC.stop]: main('launcher.activity.watch'),
    [ACTIVITY_IPC.history]: main('launcher.activity.history'),
    [ACTIVITY_IPC.open]: main(null),
    // Disk Tidy, a window of the main window's page: each part's scan, its
    // rows a page at a time and what is ticked moved to the Trash; the
    // Trash emptied; and opening it from Settings.
    [TIDY_IPC.reports]: main('tidy.reports'),
    [TIDY_IPC.scan]: main('tidy.scan'),
    [TIDY_IPC.items]: main('tidy.items'),
    [TIDY_IPC.trash]: main('tidy.trash'),
    [TIDY_IPC.emptyTrash]: main('tidy.emptyTrash'),
    [TIDY_IPC.duplicatesScan]: main('tidy.duplicates.scan'),
    [TIDY_IPC.duplicatesGroups]: main('tidy.duplicates.groups'),
    [TIDY_IPC.duplicatesTrash]: main('tidy.duplicates.trash'),
    [TIDY_IPC.appsScan]: main('tidy.apps.scan'),
    [TIDY_IPC.appsItems]: main('tidy.apps.items'),
    [TIDY_IPC.appsTrash]: main('tidy.apps.trash'),
    [TIDY_IPC.open]: main(null),
    [LAUNCHER_SETTINGS_IPC.openScriptsFolder]: main(
      'launcher.scripts.openFolder',
    ),
    [LAUNCHER_SETTINGS_IPC.chooseScriptsFolder]: main(
      'launcher.scripts.chooseFolder',
    ),
    [LAUNCHER_SETTINGS_IPC.turnOffScripts]: main('launcher.scripts.turnOff'),
    [LAUNCHER_SETTINGS_IPC.startRecording]: main(null),
    [LAUNCHER_SETTINGS_IPC.stopRecording]: main(null),
    [LAUNCHER_SETTINGS_IPC.openLoginItems]: main(null),
    // Settings › Launcher › Work Sessions: the lists and the time kept,
    // the history page by page, a list deleted and the history forgotten.
    // Settings › Launcher › Captures: the choices, and a change to them.
    [CAPTURE_OPTIONS_IPC.get]: main('capture.options'),
    [CAPTURE_OPTIONS_IPC.set]: main('capture.setOptions'),
    // Settings › Launcher › Notes Folder: the folder, chosen in the dialog
    // main shows, the pattern of the day's note, and Turn Off.
    [NOTES_FOLDER_IPC.state]: main('notes.state'),
    [NOTES_FOLDER_IPC.choose]: main('notes.choose'),
    [NOTES_FOLDER_IPC.setPattern]: main('notes.choose'),
    [NOTES_FOLDER_IPC.turnOff]: main('notes.choose'),
    // The Offlane folder, asked for on first start, from Home and in
    // Settings. The folder dialog is the app's own; the folder it gives, or
    // the one suggested, is kept by main and reaches the core only through
    // Use, and a place to move it to only through Move Here.
    [OFFLANE_FOLDER_IPC.state]: main('folder.state'),
    [OFFLANE_FOLDER_IPC.suggest]: main('folder.choose'),
    [OFFLANE_FOLDER_IPC.change]: main('folder.choose'),
    [OFFLANE_FOLDER_IPC.open]: main('folder.choose'),
    [OFFLANE_FOLDER_IPC.use]: main('folder.choose'),
    [OFFLANE_FOLDER_IPC.setPassword]: main('folder.setPassword'),
    [OFFLANE_FOLDER_IPC.unlock]: main('folder.unlock'),
    // Settings › Offlane Folder: how it stands, and the folder's own
    // actions. Each names the method it asks first.
    [OFFLANE_FOLDER_IPC.details]: main('folder.state'),
    [OFFLANE_FOLDER_IPC.size]: main('storage.report'),
    [OFFLANE_FOLDER_IPC.move]: main('folder.state'),
    [OFFLANE_FOLDER_IPC.confirmMove]: main('folder.move'),
    [OFFLANE_FOLDER_IPC.useHere]: main('folder.useHere'),
    [OFFLANE_FOLDER_IPC.check]: main('folder.check'),
    [OFFLANE_FOLDER_IPC.stop]: main('folder.stop'),
    [OFFLANE_FOLDER_IPC.reveal]: main('folder.state'),
    [OFFLANE_FOLDER_IPC.resultsHere]: main('folder.state'),
    [OFFLANE_FOLDER_IPC.changePassword]: main('folder.setPassword'),
    [OFFLANE_FOLDER_IPC.trashOld]: main('folder.trashOld'),
    [OFFLANE_FOLDER_IPC.keepOld]: main('folder.keepOld'),
    // A moment of the folder's screens, when the trace is on, for main to
    // write.
    [FOLDER_TRACE_IPC.report]: main(null),
    // What this Mac still needs once a folder is opened, and each thing's
    // button: a download asks the core for it; the rest is main's own.
    [STILL_NEEDED_IPC.list]: main('folder.stillNeeded'),
    [STILL_NEEDED_IPC.press]: main('folder.stillNeeded'),
    // Settings › Launcher › Break Nudges: the switch and its two lengths.
    [BREAKS_IPC.state]: main('breaks.state'),
    [BREAKS_IPC.set]: main('breaks.set'),
    // Settings › Launcher › Agenda: the notification, the menu bar line,
    // the calendars read, and Allow Calendar, which alone asks macOS.
    [AGENDA_IPC.alerts]: main('agenda.alerts'),
    [AGENDA_IPC.setAlerts]: main('agenda.setAlerts'),
    [AGENDA_IPC.calendars]: main('agenda.calendars'),
    [AGENDA_IPC.choose]: main('agenda.choose'),
    [AGENDA_IPC.allow]: main('agenda.allow'),
    [AGENDA_IPC.openSettings]: main(null),
    // The Today page: the day, and what can be done to each part of it.
    // Join and Record This Meeting carry out what the core answers.
    [TODAY_IPC.day]: main('today.day'),
    [TODAY_IPC.tick]: main('today.tick'),
    [TODAY_IPC.move]: main('today.moveToTomorrow'),
    [TODAY_IPC.focus]: main('today.focus'),
    [TODAY_IPC.allowReminders]: main('today.allowReminders'),
    [TODAY_IPC.join]: main('agenda.join'),
    [TODAY_IPC.record]: main('agenda.record'),
    // Settings › Launcher › Save as Project: the browsers read, each of
    // which can be stopped; allowing one is done in Save as Project.
    [PROJECTS_IPC.browsers]: main('projects.browsers'),
    [PROJECTS_IPC.stopReading]: main('projects.allowBrowser'),
    // Search Recordings: its switches and those left out, in Settings ›
    // Launcher, and a recording left out from the Recordings page.
    [RECORDING_SEARCH_IPC.state]: main('recordingSearch.state'),
    [RECORDING_SEARCH_IPC.set]: main('recordingSearch.set'),
    [RECORDING_SEARCH_IPC.leaveOut]: main('recordingSearch.leaveOut'),
    [RECORDING_SEARCH_IPC.leftOut]: main('recordingSearch.leftOut'),
    [RECORDING_SEARCH_IPC.putBack]: main('recordingSearch.putBack'),
    // Make Notes: its switch in Settings › Engines, the reminder before the
    // first meeting is recorded, and notes made from a recording, in Record
    // Meeting's window and the Recordings page.
    [MEETING_NOTES_IPC.state]: main('meetingNotes.state'),
    [MEETING_NOTES_IPC.set]: main('meetingNotes.set'),
    [MEETING_NOTES_IPC.make]: main('meetingNotes.make'),
    [MEETING_NOTES_IPC.cancel]: main(null),
    [MEETING_NOTES_IPC.remind]: main('meetingNotes.remind'),
    [MEETING_NOTES_IPC.addToFolder]: main('meetingNotes.addToFolder'),
    [MEETING_NOTES_IPC.openInPad]: main('meetingNotes.openInPad'),
    [MEETING_NOTES_IPC.play]: main(null),
    [MEETING_NOTES_IPC.reminder]: main('meetings.recordingReminder'),
    [MEETING_NOTES_IPC.reminderSeen]: main('meetings.recordingReminderSeen'),
    [WORK_SESSIONS_IPC.state]: main('launcher.workSessions.state'),
    [WORK_SESSIONS_IPC.history]: main('launcher.workSessions.history'),
    [WORK_SESSIONS_IPC.deleteList]: main('launcher.workSessions.deleteList'),
    [WORK_SESSIONS_IPC.clearHistory]: main(
      'launcher.workSessions.clearHistory',
    ),
    // Settings › Launcher › Speak to Type: what was said, page by page and
    // searched, one deleted or all of it, and how much was spoken.
    [SPEAK_HISTORY_IPC.history]: main('launcher.speakToType.history'),
    [SPEAK_HISTORY_IPC.remove]: main('launcher.speakToType.remove'),
    [SPEAK_HISTORY_IPC.clearHistory]: main('launcher.speakToType.clearHistory'),
    [SPEAK_HISTORY_IPC.stats]: main('launcher.speakToType.stats'),
    [SPEAK_HISTORY_IPC.clearStats]: main('launcher.speakToType.clearStats'),
    // And the microphones it can hear, for the one it listens with.
    [SPEAK_TO_TYPE_IPC.microphones]: main('launcher.microphones'),
    // Settings › Keys and Names: every short name and hotkey, and a change
    // to one.
    [KEYS_IPC.get]: main('launcher.keys.get'),
    [KEYS_IPC.set]: main('launcher.keys.set'),
    // Which launcher draws the launcher: the app's own or the native one.
    // The app's to decide; no method is reached.
    [LAUNCHER_KIND_IPC.get]: main(null),
    [LAUNCHER_KIND_IPC.set]: main(null),
    // Settings › Launcher's colour schemes: the list, each change to it,
    // and a scheme out to a file or a link or in from a file, through
    // dialogs main shows. Main passes each to the core's schemes methods
    // and keeps what the core says, to draw the launcher by.
    [SCHEMES_IPC.view]: main(null),
    [SCHEMES_IPC.choose]: main(null),
    [SCHEMES_IPC.appearance]: main(null),
    [SCHEMES_IPC.add]: main(null),
    [SCHEMES_IPC.change]: main(null),
    [SCHEMES_IPC.remove]: main(null),
    [SCHEMES_IPC.exportFile]: main(null),
    [SCHEMES_IPC.importFile]: main(null),
    [SCHEMES_IPC.copyLink]: main(null),

    // The main window's way into the launcher: rows for its files, back to
    // the app it was opened from, and ⌘⇧K.
    [WINDOW_IPC.actionsFor]: main(null),
    [WINDOW_IPC.handBack]: main(null),
    [WINDOW_IPC.openLauncher]: main(null),

    // The launcher's page.
    [LAUNCHER_IPC.state]: launcher('launcher.state'),
    [LAUNCHER_IPC.search]: launcher('launcher.search'),
    [LAUNCHER_IPC.cancel]: launcher('launcher.cancel'),
    [LAUNCHER_IPC.searched]: launcher('launcher.searched'),
    [LAUNCHER_IPC.actions]: launcher('launcher.actions'),
    [LAUNCHER_IPC.run]: launcher('launcher.run'),
    [LAUNCHER_IPC.undo]: launcher('launcher.undo'),
    [LAUNCHER_IPC.icons]: launcher('launcher.icons'),
    [LAUNCHER_IPC.viewSearch]: launcher('launcher.viewSearch'),
    [GRID_IPC.search]: launcher('launcher.gridSearch'),
    [LAUNCHER_IPC.formResolve]: launcher('launcher.resolveForm'),
    [LAUNCHER_IPC.formSubmit]: launcher('launcher.submitForm'),
    [LAUNCHER_IPC.formTool]: launcher('launcher.formTool'),
    [LAUNCHER_IPC.holdItems]: launcher('launcher.hold'),
    [LAUNCHER_IPC.holdFiles]: launcher('launcher.holdFiles'),
    [LAUNCHER_IPC.holdLink]: launcher('launcher.holdLink'),
    [LAUNCHER_IPC.paste]: launcher('launcher.paste'),
    [LAUNCHER_IPC.choose]: launcher('launcher.choose'),
    [LAUNCHER_IPC.release]: launcher('launcher.release'),
    [LAUNCHER_IPC.dragOut]: launcher('launcher.dragOut'),
    [LAUNCHER_IPC.typed]: launcher('launcher.typed'),
    [LAUNCHER_IPC.jobAction]: launcher('launcher.jobAction'),
    // Where a held row's run would save its results, said in the footer.
    [SAVES_TO_IPC.launcher]: launcher('launcher.saveTargets'),
    [LAUNCHER_IPC.hide]: launcher(null),
    [LAUNCHER_IPC.keepOpen]: launcher(null),
    [LAUNCHER_IPC.recordHotkey]: launcher(null),
    [LAUNCHER_IPC.menuHeight]: launcher(null),
    [LAUNCHER_IPC.menuReady]: launcher(null),
    [LAUNCHER_IPC.ready]: launcher(null),
    [LAUNCHER_IPC.painted]: launcher(null),
    // A button of the view that asks for access to files.
    [FILE_ACCESS_IPC.choose]: launcher('launcher.fileAccess'),
    // The panel's own height, while only its search field shows.
    [PANEL_IPC.slim]: launcher(null),
    // A query's times, when the trace is on, for main to write.
    [TRACE_IPC.report]: launcher(null),
    // A show's times, likewise.
    [TRACE_IPC.show]: launcher(null),
    // A view's first frame, or a scroll's frames, likewise.
    [TRACE_IPC.frames]: launcher(null),
    // A press on an overlay, which the screen passes on by its own way to
    // the service once it has checked it.
    [OVERLAY_IPC.press]: launcher(null),
    // A key or a drag on a grid overlay, passed on the same way.
    [OVERLAY_IPC.input]: launcher(null),
    // Files let go of on the Top-Edge Tray, and what is done to its rows,
    // checked by the tray that shows them.
    [EDGE_TRAY_IPC.drop]: launcher(null),
    [EDGE_TRAY_IPC.act]: launcher(null),
    // What is done to a capture's card or pinned picture, checked by the
    // screen that shows them.
    [CAPTURE_SCREEN_IPC.act]: launcher(null),
    // Pause, Resume or Stop on the recording's bar, taken only from the
    // bar's own window and checked by main, which asks the core.
    [RECORD_SCREEN_IPC.barAct]: launcher(null),
    // The colours it is drawn by.
    [SCHEMES_IPC.inUse]: launcher(null),
    // Its first-run walkthrough: the buttons, a new hotkey (the one setting
    // the panel's page may change) and asking for Accessibility.
    [WALKTHROUGH_IPC.next]: launcher('launcher.walkthrough.next'),
    [WALKTHROUGH_IPC.skip]: launcher('launcher.walkthrough.skip'),
    [WALKTHROUGH_IPC.hotkey]: launcher('launcher.settings.set'),
    [WALKTHROUGH_IPC.allow]: launcher('launcher.permissions.request'),

    // Pad's window: the core's pages, and a picture of one sent in parts.
    // Putting the window away and opening a link are the app's own.
    [PAD_IPC.list]: pad('pad.list'),
    [PAD_IPC.search]: pad('pad.search'),
    [PAD_IPC.get]: pad('pad.get'),
    [PAD_IPC.create]: pad('pad.create'),
    [PAD_IPC.update]: pad('pad.update'),
    [PAD_IPC.pin]: pad('pad.pin'),
    [PAD_IPC.remove]: pad('pad.remove'),
    [PAD_IPC.restore]: pad('pad.restore'),
    [PAD_IPC.pictureStart]: pad('pad.pictureStart'),
    [PAD_IPC.picturePart]: pad('pad.picturePart'),
    [PAD_IPC.pictureFinish]: pad('pad.pictureFinish'),
    [PAD_IPC.pictureCancel]: pad('pad.pictureCancel'),
    [PAD_IPC.picture]: pad('pad.picture'),
    [PAD_IPC.hide]: pad(null),
    [PAD_IPC.openLink]: pad(null),
  });

/**
 * What main sends a page, rather than hears from it: never answered, so a
 * page that sends one is ignored, as no handler is registered for it.
 */
export const PAGE_EVENTS: Readonly<Record<string, PageName>> = Object.freeze({
  // The launcher's hidden panel is to forget what it kept of its place.
  [PANEL_IPC.forget]: 'launcher',
  // What an overlay shows, to its own window's page.
  [OVERLAY_IPC.view]: 'launcher',
  // What the Top-Edge Tray shows, to its own window's page.
  [EDGE_TRAY_IPC.view]: 'launcher',
  // What the capture cards, each pinned picture and a scrolling capture's
  // preview show, to their own windows' pages.
  [CAPTURE_SCREEN_IPC.cards]: 'launcher',
  [CAPTURE_SCREEN_IPC.pin]: 'launcher',
  [CAPTURE_SCREEN_IPC.preview]: 'launcher',
  // Whether capture cards are on screen, to the panel, which lists Go to
  // Capture Cards only while they are.
  [CAPTURE_SCREEN_IPC.shown]: 'launcher',
  // The colour schemes changed, and so may what the launcher is drawn by.
  [SCHEMES_IPC.changed]: 'main',
  [SCHEMES_IPC.inUseChanged]: 'launcher',
  // The save folder changed, from Preferences or the Offlane Folder pane:
  // the new one as words, never where it is.
  [APP_IPC.saveFolderChanged]: 'main',
  // The window is to close: the page saves what it has yet to at once.
  [APP_IPC.saveNow]: 'main',
  [IPC.jobUpdated]: 'main',
  [IPC.jobRemoved]: 'main',
  [IPC.playbackProgress]: 'main',
  [IPC.toolkitsChanged]: 'main',
  [IPC.externalToolsChanged]: 'main',
  [IPC.toolJobUpdated]: 'main',
  [IPC.toolJobRemoved]: 'main',
  [IPC.toolPreviewProgress]: 'main',
  [IPC.sessionsChanged]: 'main',
  [ENGINE_IPC.changed]: 'main',
  [ENGINE_DOWNLOADS_IPC.changed]: 'main',
  [MAC_IPC.changed]: 'main',
  // The launcher's settings changed, the file index's status among them,
  // so Settings › Launcher asks for them again.
  [FILE_SEARCH_IPC.changed]: 'main',
  // The tweaks changed, so Settings › Tweaks asks for them again.
  [TWEAKS_IPC.changed]: 'main',
  // How sharing anonymous usage data stands, whenever it changes.
  [USAGE_IPC.changed]: 'main',
  // How the person's account stands, whenever it changes, and that a
  // sign-in link wasn't taken.
  [ACCOUNT_IPC.changed]: 'main',
  [ACCOUNT_IPC.linkExpired]: 'main',
  [APP_OPEN]: 'main',
  [LAUNCHER_IPC.results]: 'launcher',
  [LAUNCHER_IPC.viewPatch]: 'launcher',
  [LAUNCHER_IPC.pushView]: 'launcher',
  [LAUNCHER_IPC.held]: 'launcher',
  // What the core's Top-Edge Tray holds, after each change to it. Main
  // keeps it for the tray, and hands it to no page (see MAINS_OWN in
  // adapter.ts).
  [LAUNCHER_IPC.edgeTray]: 'launcher',
  [LAUNCHER_IPC.jobs]: 'launcher',
  [LAUNCHER_IPC.finished]: 'launcher',
  [LAUNCHER_IPC.context]: 'launcher',
  [LAUNCHER_IPC.shown]: 'launcher',
  [LAUNCHER_IPC.willHide]: 'launcher',
  [LAUNCHER_IPC.keptOpen]: 'launcher',
  [LAUNCHER_IPC.pill]: 'launcher',
  // How a recording stands, to its bar and to the Record Screen page.
  [RECORD_SCREEN_IPC.barView]: 'launcher',
  [RECORD_SCREEN_IPC.changed]: 'main',
  // The wait for Full Disk Access ended by itself.
  [FILE_ACCESS_IPC.answer]: 'launcher',
  // What ⌘Z would undo now, each time that changes.
  [UNDO_NEXT_IPC.changed]: 'launcher',
  // The launcher's settings changed, the file index's progress among them,
  // so the main results are searched again for "Preparing Offlane…".
  [PREPARING_IPC.changed]: 'launcher',
  // A recipe's run moved on, as main tells it the page, without paths.
  [RECIPES_IPC.runChanged]: 'main',
  // A rule, its state or the log changed: the core's ping, which holds
  // nothing but that.
  [RULES_IPC.changed]: 'main',
  // Whether the core is away (see core/lifecycle.ts).
  [CORE_STATE_IPC.main]: 'main',
  // The look macOS went to (see appLook.ts).
  [APP_LOOK_IPC.changed]: 'main',
  // The Mac's accent colour, for the focus ring.
  [APP_ACCENT_IPC.changed]: 'main',
  [CORE_STATE_IPC.launcher]: 'launcher',
  // Which page Pad's window is to show.
  [PAD_IPC.open]: 'pad',
  // How a meeting stands, and each line of its transcript, to Record
  // Meeting's window, a window of the main window's page.
  [MEETING_IPC.changed]: 'main',
  [MEETING_IPC.line]: 'main',
});

/** The page and method of `channel`, or undefined for one no page sends. */
export function channelOf(channel: string): PageChannel | undefined {
  return Object.hasOwn(PAGE_CHANNELS, channel)
    ? PAGE_CHANNELS[channel]
    : undefined;
}

/**
 * Whether `url` is one of `origin`'s: the origin itself, or it followed by a
 * path, a query or a fragment. A URL that only starts with the same letters
 * (`…/main_window2`) is another page's.
 */
export function isUnder(url: string, origin: string): boolean {
  if (origin === '' || !url.startsWith(origin)) return false;
  if (url.length === origin.length) return true;
  return origin.endsWith('/') || '/?#'.includes(url[origin.length]);
}

/** Which of the app's pages `url` is, if any. */
export function pageAt(
  url: string | undefined,
  origins: PageOrigins,
): PageName | null {
  if (typeof url !== 'string') return null;
  const pages = (Object.keys(origins) as PageName[]).filter((page) =>
    isUnder(url, origins[page]),
  );
  // Origins that nest would make a page both; it is then neither.
  return pages.length === 1 ? pages[0] : null;
}
