// The boundary between the renderer and the main process. Every handler:
//   1. answers only our own page (a page that navigated elsewhere gets
//      nothing);
//   2. validates its arguments, treating the renderer as untrusted input,
//      so markup in a video title can never become yt-dlp options;
//   3. answers with an { ok, value | error } envelope.
import {
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  shell,
  webContents,
} from 'electron';

import { existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  LOCAL_CONNECTION,
  onConnection,
  type OwnerKey,
  pageOf,
} from '../shared/core/owner';
import { IPC, type IpcResult, maxWaveformPeaks } from '../shared/ipc';
import { SECRET_MARKERS } from '../shared/launcher/clipboard';
import { PAGE_INPUT_IPC, type PageFiles } from '../shared/pageInput';
import { launcherNative } from './launcher/native';
import {
  expandPaths,
  type FoundFiles,
  PastedImages,
  readPaste,
} from './pageFiles';
import { readClipboardPng } from './clipboardPng';
import { isStorageItemId, type StorageItemId } from '../shared/storage';
import { isToolkitId, type ToolkitId } from '../shared/toolkits';
import type {
  FilePreview,
  SessionMeta,
  SessionStatus,
  Settings,
} from '../shared/types';
import type { DownloadManager } from './downloads/manager';
import type { ExternalTools } from './engine/external';
import type { Player } from './player';
import type { StorageInventory } from './storage/inventory';
import { registerResults } from './results';
import { Registry } from './api/registry';
import { callForPage, ipcAdapter } from './ipc/adapter';
import {
  checkDownloadId,
  type DownloadFile,
  addDownloadMethods,
} from './methods/downloads';
import type { SessionStore } from './storage/sessions';
import type { ToolSettings } from './storage/tool-settings';
import { installedBrowsers } from './engine/browsers';
import { ProbeError } from './engine/probe';
import { fetchThumbnail } from './engine/thumbnail';
import { audioFileInfo, audioTracks, frameAt, waveform } from './media';
import { addJobMethods } from './methods/jobs';
import { addRecordingMethods } from './methods/recordings';
import {
  addToolMethods,
  type CatalogEntry,
  type ToolCatalog,
} from './methods/tools';
import { resolveOutputs } from './tools/outputs';
import { renameInfo } from './tools/renameInfo';
import type { SettingsStore } from './storage/settings';
import type { ToolQueue } from './tools/queue';
import type { Recordings } from './tools/recordings';
import type { Toolkits } from './toolkits/service';
import { ToolkitMissingError } from './toolkits/store';

export type IpcDeps = {
  manager: DownloadManager;
  /** Plays finished downloads in the app (see player.ts). */
  player: Player;
  /** Tool sessions, for History (see storage/sessions.ts). */
  sessions: SessionStore;
  /** A file's picture and length, for History (see preview.ts). */
  previewFile: (file: string) => Promise<FilePreview>;
  /** The app's ffmpeg, for an editor's frames and waveform, or null. */
  ffmpeg: () => string | null;
  /** The app's ffprobe, for an editor's audio tracks, or null. */
  ffprobe: () => string | null;
  /** Every other tool's jobs (see src/tools). */
  tools: ToolQueue;
  /** What the tool list says of each tool (see methods/tools.ts). */
  catalog: ToolCatalog;
  /** Recordings made in the page, until a tool runs on them. */
  recordings: Recordings;
  /** Why the Mac's own sound can't be recorded here, or null when it can
   *  (see shared/media/recordInputs.ts). */
  systemAudioReason?: () => string | null;
  settings: SettingsStore;
  /** Installs, updates and removes toolkits (see toolkits/service.ts). */
  toolkits: Toolkits;
  /** yt-dlp as the person installed it (engine/external.ts). */
  externalTools: ExternalTools;
  /** What the app keeps on disk, for Settings › Storage. */
  storage: StorageInventory;
  /** The settings each tool was last run with, noted as a page runs it. */
  toolSettings?: Pick<ToolSettings, 'note'>;
  /** Tickets for passwords, which a run names in place of a password
   *  (see pdf/secrets.ts). None: a run can't name one. */
  secrets?: { claim: (owner: OwnerKey, ticket: unknown) => boolean };
  /** Where tools' previews are written, each deleted once it is read. */
  previewDir: string;
  /** URL prefix our page is loaded from. */
  appOrigin: string;
  getMainWindow: () => BrowserWindow | null;
};

const isString = (value: unknown, max = 4096): value is string =>
  typeof value === 'string' && value.length <= max;

const assertToolkit = (value: unknown): ToolkitId => {
  if (!isToolkitId(value)) throw new Error('Unknown toolkit');
  return value;
};

const assertStorageItem = (value: unknown): StorageItemId => {
  if (!isStorageItemId(value)) throw new Error('Unknown storage item');
  return value;
};

const assertId = (value: unknown): string => {
  if (!isString(value, 64) || !/^[0-9a-f-]{36}$/i.test(value)) {
    throw new Error('Invalid job id');
  }
  return value;
};

/** A file a page names for a run: a path only the preload can see, for one
 *  the person dropped or picked, or a saved file's token. */
const pageFile = (file: unknown) =>
  typeof file === 'string'
    ? { picked: file }
    : { token: (file as { token?: unknown } | null)?.token };

/** What the main window's handlers give back to whoever wires them up. */
export interface MainIpc {
  /** Lets go of what every page on `connection` owned: which runs it
   *  started, and recordings it was making (kept on disk, to be offered). */
  forgetConnection(connection: string): void;
}

export function registerIpc(deps: IpcDeps): MainIpc {
  const { manager, settings } = deps;

  /** Registers a handler behind the sender check and the envelope, told
   *  which page asked. */
  function handleFrom<A extends unknown[], R>(
    channel: string,
    fn: (sender: { id: number }, ...args: A) => R | Promise<R>,
  ) {
    ipcMain.handle(
      channel,
      async (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ): Promise<IpcResult<Awaited<R>>> => {
        if (!(event.senderFrame?.url ?? '').startsWith(deps.appOrigin)) {
          return { ok: false, error: { message: 'Forbidden' } };
        }
        try {
          return {
            ok: true,
            value: await fn(event.sender, ...(args as A)),
          };
        } catch (error) {
          if (error instanceof ProbeError) {
            const { message, category, action, toolkit } = error.jobError;
            return { ok: false, error: { message, category, action, toolkit } };
          }
          if (error instanceof ToolkitMissingError) {
            return {
              ok: false,
              error: {
                message: error.message,
                category: 'toolkit_missing',
                action: 'install_toolkit',
                toolkit: error.toolkit,
              },
            };
          }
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

  /** Registers a handler behind the sender check and the envelope. */
  function handle<A extends unknown[], R>(
    channel: string,
    fn: (...args: A) => R | Promise<R>,
  ) {
    handleFrom(channel, (_sender, ...args: A) => fn(...args));
  }

  // A video's own picture from the site it came from, fetched and inlined
  // here (the page may only show inline images), once per address.
  const thumbnails = new Map<string, Promise<string | null>>();
  const siteThumbnail = (url: string) => {
    let image = thumbnails.get(url);
    if (!image) {
      image = fetchThumbnail(url, settings.get().proxy).catch(() => null);
      thumbnails.set(url, image);
    }
    return image;
  };
  /**
   * The site's picture for a file, if it was downloaded, or made by a tool
   * (or several, one after another) from a file that was: so a muted or
   * compressed download shows the video's own thumbnail, not a frame.
   */
  const sourceThumbnail = async (
    file: string,
    depth = 0,
  ): Promise<string | null> => {
    const download = manager
      .list()
      .find((job) => job.status === 'completed' && job.outputPath === file);
    if (download?.thumbnail) return siteThumbnail(download.thumbnail);
    const input = deps.tools.inputOf(file);
    return input && depth < 10 ? sourceThumbnail(input, depth + 1) : null;
  };

  // Downloads are methods: each channel is one line naming its method, and
  // what touches the screen asks for the file and does the rest here.
  const registry = new Registry();
  addDownloadMethods(registry, {
    manager,
    ytdlpReady: () => void deps.externalTools.forJob(),
    siteThumbnail,
    previewFile: deps.previewFile,
  });
  const ipcHandle = ipcAdapter({
    ipcMain,
    registry,
    appOrigin: deps.appOrigin,
  });
  const byId = (id: unknown) => ({ id });

  ipcHandle(IPC.probe, 'dl.probe', (url) => ({ url }));
  ipcHandle(IPC.enqueue, 'dl.enqueue', (requests) => ({ requests }));
  ipcHandle(IPC.listJobs, 'dl.list');
  ipcHandle(IPC.cancel, 'dl.cancel', byId);
  ipcHandle(IPC.pause, 'dl.pause', byId);
  ipcHandle(IPC.resume, 'dl.resume', byId);
  ipcHandle(IPC.retry, 'dl.retry', byId);
  ipcHandle(IPC.remove, 'dl.remove', byId);
  ipcHandle(IPC.downloadPreview, 'dl.preview', byId);
  // A playlist video's picture, named by the lookup and its place in it.
  ipcHandle(IPC.entryThumbnail, 'dl.entryThumbnail', (token, index) => ({
    token,
    index,
  }));

  /** The file a download saved, asked for as the page that wants it. */
  const downloadFile = (page: { id: number }, id: unknown) =>
    callForPage<DownloadFile | null>(registry, page, 'dl.outputPath', { id });

  handleFrom(IPC.revealFile, async (page, id: unknown) => {
    // The path comes from our own job record, never from the renderer.
    const file = await downloadFile(page, id);
    if (file) shell.showItemInFolder(file.path);
  });

  handleFrom(IPC.openFile, async (page, id: unknown) => {
    // As above: only a path from our own job record is ever opened.
    const file = await downloadFile(page, id);
    if (!file) return;
    const error = await shell.openPath(file.path);
    if (error) throw new Error(error);
  });

  handleFrom(IPC.preparePlayback, async (page, id: unknown, track: unknown) => {
    const file = await downloadFile(page, id);
    if (!file?.completed) {
      throw new Error('This download has not finished.');
    }
    if (!existsSync(file.path)) {
      throw new Error('The file is no longer where it was saved.');
    }
    // The audio was saved chosen language first, then the original.
    return deps.player.prepare(
      checkDownloadId(id),
      file.path,
      typeof track === 'number' && Number.isInteger(track) && track >= 0
        ? track
        : 0,
      {
        languages: [file.audioLanguage, file.originalLanguage],
        original: file.originalLanguage,
      },
    );
  });
  handle(IPC.cancelPlayback, (id: unknown) => deps.player.cancel(assertId(id)));

  handleFrom(IPC.copyDebugInfo, async (page, id: unknown) =>
    clipboard.writeText(
      await callForPage<string>(registry, page, 'dl.debugInfo', { id }),
    ),
  );

  handle(IPC.getSettings, () => settings.get());
  handle(IPC.browsers, () => installedBrowsers());
  handle(IPC.openPrivacySettings, async () => {
    if (process.platform !== 'darwin') return;
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
    );
  });
  handle(IPC.updateSettings, (patch: unknown) => {
    if (typeof patch !== 'object' || patch === null) {
      throw new Error('Invalid settings');
    }
    // The folder changes only through chooseDownloadDir's native dialog.
    const { downloadDir: _, ...rest } = patch as Partial<Settings>;
    return settings.update(rest);
  });
  handle(IPC.chooseDownloadDir, async () => {
    const window = deps.getMainWindow();
    const options: Electron.OpenDialogOptions = {
      defaultPath: settings.get().downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const dir = result.canceled ? null : (result.filePaths[0] ?? null);
    if (dir) settings.update({ downloadDir: dir });
    return dir;
  });

  // Tools and their jobs are methods: a page names its files by tokens or as
  // the person dropped or picked them, and what touches the screen asks for
  // a file and does the rest here.

  // Whether `owner` names a page that is open now. A page on another
  // connection counts as open until that connection closes and lets go of
  // its runs (see ToolQueue.releaseConnection).
  const pageOpen = (owner: OwnerKey) => {
    if (!onConnection(owner, LOCAL_CONNECTION)) return true;
    const page = Number(pageOf(owner));
    if (!Number.isSafeInteger(page)) return false;
    const contents = webContents.fromId(page);
    return !!contents && !contents.isDestroyed();
  };
  const saveFile = (
    file: string,
    info: { name: string; size: number; type: string },
  ) => deps.sessions.addFile(file, info);
  const fileOfToken = (token: string) => deps.sessions.filePath(token);
  addToolMethods(registry, {
    queue: deps.tools,
    catalog: deps.catalog,
    fileOfToken,
    download: (id) => manager.get(id),
    secrets: deps.secrets,
    noteSettings: (toolId, values) => deps.toolSettings?.note(toolId, values),
    renameInfo,
  });
  addJobMethods(registry, {
    queue: deps.tools,
    pageOpen,
    saveFile,
    fileOfToken,
    mediaFile: (ref) => mediaOf(ref).file,
    previewFile: deps.previewFile,
    sourceThumbnail,
    previewProgress: (_owner, progress) =>
      deps.getMainWindow()?.webContents.send(IPC.toolPreviewProgress, progress),
    previewDir: deps.previewDir,
  });
  addRecordingMethods(registry, {
    recordings: deps.recordings,
    saveFile,
    systemAudioReason: deps.systemAudioReason,
  });
  const byOutput = (id: unknown, index: unknown) => ({ id, index });

  // The ids of the tools a run can be started for, from the tool list.
  handleFrom(IPC.toolsConnected, async (page) =>
    (await callForPage<CatalogEntry[]>(registry, page, 'catalog.list')).map(
      (tool) => tool.id,
    ),
  );
  // Each file is a path from the preload, for one the person dropped or
  // picked, or a saved session file's token; order is kept.
  ipcHandle(IPC.toolsRun, 'tools.run', (toolId, request) => {
    const { files, links, outputs, values, attachments, shown } = (request ??
      {}) as Record<string, unknown>;
    return {
      toolId,
      files: Array.isArray(files) ? files.map(pageFile) : files,
      links,
      outputs,
      values,
      attachments:
        typeof attachments === 'object' &&
        attachments !== null &&
        !Array.isArray(attachments)
          ? Object.fromEntries(
              Object.entries(attachments).map(([key, file]) => [
                key,
                pageFile(file),
              ]),
            )
          : attachments,
      shown,
    };
  });
  ipcHandle(IPC.toolsList, 'jobs.list');

  // Batch Rename's list: what is known of the page's files and the names
  // in their folders, by keys in place of paths (see tools/renameInfo.ts).
  ipcHandle(IPC.toolsRenameInfo, 'tools.renameInfo', (given) => ({
    files: Array.isArray(given) ? given.map(pageFile) : given,
  }));

  // Sessions: saved from the page, listed and opened again from History.
  const sessionsChanged = () =>
    deps.getMainWindow()?.webContents.send(IPC.sessionsChanged, null);
  handle(IPC.sessionsSave, (input: unknown) => {
    const { id, toolId, title, summary, meta, state } = (input ?? {}) as Record<
      string,
      unknown
    >;
    if (
      !isString(id, 64) ||
      !/^[0-9a-f-]{36}$/i.test(id) ||
      !isString(toolId, 128) ||
      !isString(title, 100_000) ||
      !isString(summary, 100_000) ||
      typeof state !== 'string' ||
      state.length > 8 * 1024 * 1024
    ) {
      throw new Error('Invalid session');
    }
    const saved = deps.sessions.save({
      id,
      toolId,
      title: title.slice(0, 500),
      summary: summary.slice(0, 500),
      meta: checkMeta(meta),
      state,
    });
    sessionsChanged();
    return saved;
  });
  handle(IPC.sessionsList, () => deps.sessions.list());
  handle(IPC.sessionsGet, (id: unknown) => deps.sessions.get(assertId(id)));
  handle(IPC.sessionsRemove, (id: unknown) => {
    deps.sessions.remove(assertId(id));
    sessionsChanged();
  });
  handle(IPC.sessionsClear, () => {
    deps.sessions.clear();
    sessionsChanged();
  });
  handle(IPC.sessionsAddFile, (filePath: unknown, file: unknown) => {
    const { name, size, type } = (file ?? {}) as Record<string, unknown>;
    if (
      !isString(filePath) ||
      !path.isAbsolute(filePath) ||
      !isString(name, 1024) ||
      typeof size !== 'number' ||
      !isString(type, 256)
    ) {
      throw new Error('Invalid file');
    }
    return deps.sessions.addFile(filePath, { name, size, type });
  });
  // Made once per file, and kept with it; asked again while it is being
  // made, it answers both at once.
  const previews = new Map<string, Promise<FilePreview>>();
  handle(IPC.sessionsPreview, (token: unknown) => {
    const none = { thumbnail: null, duration: null };
    const file = isString(token, 64) ? deps.sessions.filePath(token) : null;
    if (!file || typeof token !== 'string') return none;
    const kept = deps.sessions.preview(token);
    if (kept) return kept;
    let pending = previews.get(token);
    if (!pending) {
      pending = deps
        .previewFile(file)
        .then((preview) => {
          deps.sessions.setPreview(token, preview);
          return preview;
        })
        .finally(() => previews.delete(token));
      previews.set(token, pending);
    }
    return pending;
  });
  // An editor's file (see media.ts): one the user added, by its token, or
  // an earlier output, by its job; its path comes from our own records.
  const mediaOf = (raw: unknown): { id: string; file: string } => {
    const ref = (raw ?? {}) as { source?: unknown; token?: unknown };
    let id: string;
    let file: string | null;
    if (ref.source === 'file') {
      if (!isString(ref.token, 64)) throw new Error('Invalid request');
      id = `file-${ref.token}`;
      file = deps.sessions.filePath(ref.token);
    } else {
      const output = raw as { jobId: string; index: number };
      [file] = resolveOutputs([raw], {
        toolOutputs: (jobId) => deps.tools.outputsOf(jobId),
        download: (jobId) => manager.get(jobId),
      });
      id = output.index ? `${output.jobId}-${output.index}` : output.jobId;
    }
    if (!file || !existsSync(file)) {
      throw new Error('That file is no longer available.');
    }
    return { id, file };
  };
  const ffmpegOrFail = () => {
    const ffmpeg = deps.ffmpeg();
    if (!ffmpeg) throw new Error('FFmpeg isn’t installed yet.');
    return ffmpeg;
  };
  handle(IPC.mediaPlay, (ref: unknown) => {
    const { id, file } = mediaOf(ref);
    return deps.player.prepare(id, file);
  });
  handle(IPC.mediaCancelPlay, (ref: unknown) => {
    const { id } = mediaOf(ref);
    deps.player.cancel(id);
    deps.player.cancelStartingWith(`${id}-a`);
  });
  // One audio track heard alone, under an id of its own per track, so it
  // never replaces the file's video, or another track, in another player.
  handle(IPC.mediaPlayTrack, (ref: unknown, track: unknown) => {
    const { id, file } = mediaOf(ref);
    if (!Number.isInteger(track) || (track as number) < 0) {
      throw new Error('Invalid request');
    }
    return deps.player.prepare(
      `${id}-a${track as number}`,
      file,
      track as number,
      {},
      true,
    );
  });
  handle(IPC.mediaAudioTracks, (ref: unknown) => {
    const { file } = mediaOf(ref);
    const ffprobe = deps.ffprobe();
    if (!ffprobe) throw new Error('FFmpeg isn’t installed yet.');
    return audioTracks(ffprobe, file);
  });
  handle(IPC.mediaAudioInfo, (ref: unknown) => {
    const { file } = mediaOf(ref);
    const ffprobe = deps.ffprobe();
    if (!ffprobe) throw new Error('FFmpeg isn’t installed yet.');
    return audioFileInfo(ffprobe, file);
  });
  handle(IPC.mediaFrame, (ref: unknown, seconds: unknown, height: unknown) => {
    const { file } = mediaOf(ref);
    if (
      typeof seconds !== 'number' ||
      !Number.isFinite(seconds) ||
      typeof height !== 'number' ||
      !(height >= 16 && height <= 720)
    ) {
      throw new Error('Invalid request');
    }
    return frameAt(ffmpegOrFail(), file, seconds, height);
  });
  // Read once per file and length: it reads the whole of its sound.
  const waveforms = new Map<string, Promise<number[] | null>>();
  handle(IPC.mediaWaveform, (ref: unknown, count: unknown, track: unknown) => {
    const { file } = mediaOf(ref);
    const which = track ?? 0;
    if (
      !Number.isInteger(count) ||
      (count as number) < 1 ||
      (count as number) > maxWaveformPeaks ||
      !Number.isInteger(which) ||
      (which as number) < 0
    ) {
      throw new Error('Invalid request');
    }
    const key = `${file}:${count}:${which}`;
    let found = waveforms.get(key);
    if (!found) {
      found = waveform(ffmpegOrFail(), file, count as number, which as number);
      found.catch(() => waveforms.delete(key));
      waveforms.set(key, found);
    }
    return found;
  });
  // A recording is written as it is made, a piece at a time, by the page
  // that started it; only that page can add to it, finish it or throw it
  // away (see methods/recordings.ts).
  ipcHandle(IPC.toolsRecordingBegin, 'recordings.begin', (type) => ({ type }));
  ipcHandle(IPC.toolsRecordingAppend, 'recordings.append', (id, data) => ({
    id,
    data,
  }));
  ipcHandle(IPC.toolsRecordingFinish, 'recordings.finish', byId);
  ipcHandle(IPC.toolsRecordingDiscard, 'recordings.discard', byId);
  ipcHandle(IPC.toolsRecordingLeftover, 'recordings.leftover');
  ipcHandle(IPC.toolsRecordingSystemAudio, 'recordings.systemAudio');
  // Files a tool page was given that only main can read: the files or
  // picture on the clipboard, read when ⌘V is pressed and only then, and
  // the files in a dropped folder. Each is registered like a dropped file,
  // so the page gets a token and never a path.
  const pasted = new PastedImages(path.join(tmpdir(), 'offlane-pasted'));
  pasted.sweep();
  const saved = (found: FoundFiles) =>
    found.paths.flatMap((file) => {
      try {
        return [
          deps.sessions.addFile(file, {
            name: path.basename(file),
            size: statSync(file).size,
            type:
              path.extname(file).toLowerCase() === '.png' ? 'image/png' : '',
          }),
        ];
      } catch {
        return [];
      }
    });
  handle(PAGE_INPUT_IPC.paste, async (): Promise<PageFiles> => {
    const found = await readPaste(
      {
        concealed: async () => {
          const marked = await Promise.all(
            SECRET_MARKERS.map((marker) => clipboard.has(marker)),
          );
          return marked.some(Boolean);
        },
        filePaths: () => launcherNative()?.filePaths() ?? [],
        readPng: readClipboardPng,
      },
      pasted,
    );
    return {
      files: saved(found),
      left: found.left,
      ...(found.concealed && { concealed: true }),
      ...(found.tooBig && { tooBig: true }),
    };
  });
  handle(PAGE_INPUT_IPC.folder, (folder: unknown): PageFiles => {
    if (!isString(folder) || !path.isAbsolute(folder)) {
      throw new Error('Invalid folder');
    }
    const found = expandPaths([folder]);
    return { files: saved(found), left: found.left };
  });
  ipcHandle(IPC.toolsCancel, 'jobs.cancel', byId);
  ipcHandle(IPC.toolsRemove, 'jobs.remove', byId);
  // Batch Rename's Undo: what it renamed is renamed back, by the queue's
  // own journal of it.
  ipcHandle(IPC.toolsUndo, 'jobs.undo', byId);
  handleFrom(IPC.toolsReveal, async (page, id: unknown, index: unknown) => {
    // The path comes from the queue's own record, never from the renderer.
    const file = await callForPage<string | null>(
      registry,
      page,
      'jobs.revealPath',
      byOutput(id, index),
    );
    if (file) shell.showItemInFolder(file);
  });
  // A frame of a finished output, for its card.
  ipcHandle(IPC.toolsPreview, 'jobs.preview', byId);
  handleFrom(IPC.toolsOpen, async (page, id: unknown, index: unknown) => {
    const file = await callForPage<string | null>(
      registry,
      page,
      'jobs.outputPath',
      byOutput(id, index),
    );
    if (!file) return;
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });
  // A finished output given to another tool's page, as What's Next? does.
  ipcHandle(IPC.toolsOutputFile, 'jobs.outputFile', byOutput);
  // A run's text, what it was made from, and the file a transcript was
  // made from go only to the main window's page, and only for a run it may
  // read (see mayReadText in methods/jobs.ts).
  const forMainPage = <T>(
    page: { id: number },
    method: string,
    params: unknown,
  ) => {
    if (deps.getMainWindow()?.webContents.id !== page.id) {
      throw new Error('Forbidden');
    }
    return callForPage<T>(registry, page, method, params);
  };
  handleFrom(IPC.toolsOutputText, (page, id: unknown, index: unknown) =>
    forMainPage(page, 'jobs.outputText', byOutput(id, index)),
  );
  handleFrom(IPC.toolsOriginalText, (page, id: unknown) =>
    forMainPage(page, 'jobs.originalText', byId(id)),
  );
  handleFrom(IPC.toolsSubtitledVideo, (page, id: unknown, index: unknown) =>
    forMainPage(page, 'jobs.subtitledVideo', byOutput(id, index)),
  );
  // The file a transcript was made from, played from its times on the
  // transcript's card. Its path comes from the queue's own record; the page
  // gets only a URL to play.
  const sourceId = (jobId: string) => `source-${jobId}`;
  handleFrom(IPC.toolsPlaySource, async (page, id: unknown) => {
    const jobId = assertId(id);
    const source = await forMainPage<string>(page, 'jobs.sourcePath', {
      id: jobId,
    });
    return deps.player.prepare(sourceId(jobId), source);
  });
  handle(IPC.toolsCancelSource, (id: unknown) =>
    deps.player.cancel(sourceId(assertId(id))),
  );
  // Copied, dragged out, or moved to the Trash from its card.
  registerResults(handle, {
    window: deps.getMainWindow,
    toolFiles: (id) => deps.tools.outputsOf(id),
    downloadFile: (id) => {
      const job = manager.get(id);
      return job?.status === 'completed' ? job.outputPath : undefined;
    },
    forget: (source, id) =>
      source === 'tool' ? deps.tools.remove(id) : void manager.remove(id),
  });
  // A tool's output plays in the same player as a download, by the job's
  // id (both are random UUIDs, so they never clash).
  handle(IPC.toolsPreparePlayback, (id: unknown, track: unknown) => {
    const jobId = assertId(id);
    const [output] = deps.tools.outputsOf(jobId);
    if (!output) throw new Error('This file is not ready yet.');
    if (!existsSync(output)) {
      throw new Error('The file is no longer where it was saved.');
    }
    return deps.player.prepare(
      jobId,
      output,
      typeof track === 'number' && Number.isInteger(track) && track >= 0
        ? track
        : 0,
    );
  });
  handle(IPC.toolsCancelPlayback, (id: unknown) =>
    deps.player.cancel(assertId(id)),
  );

  // Previews: a tool run on an editor's file without a job, its file
  // handed back as bytes and then deleted (see methods/jobs.ts).
  ipcHandle(
    IPC.toolsMakePreview,
    'jobs.makePreview',
    (id, toolId, media, values, attachments = {}) => ({
      id,
      toolId,
      media,
      values,
      attachments,
    }),
  );
  ipcHandle(IPC.toolsCancelPreview, 'jobs.cancelPreview', byId);
  // A finished GIF, for the app's GIF player, which draws its frames itself.
  ipcHandle(IPC.toolsGifBytes, 'jobs.gifBytes', byId);

  // Toolkits: the page names one by id, and a variant from its offers;
  // where it is downloaded from is the catalog's business, never the page's.
  const { toolkits } = deps;
  handle(IPC.toolkitsList, () => toolkits.list());
  handle(IPC.toolkitsInstall, async (id: unknown, variant: unknown) => {
    if (variant !== undefined && !isString(variant, 64)) {
      throw new Error('Unknown variant');
    }
    await toolkits.install(assertToolkit(id), variant);
    return toolkits.list();
  });
  handle(IPC.toolkitsCancel, (id: unknown) =>
    toolkits.cancel(assertToolkit(id)),
  );
  handle(IPC.toolkitsRemove, async (id: unknown) => {
    await toolkits.remove(assertToolkit(id));
    return toolkits.list();
  });
  // Storage: the page names an item; which files that is, and how they are
  // cleared, is decided here.
  const { storage } = deps;
  handle(IPC.storageReport, () => storage.report());
  handle(IPC.storageClear, async (id: unknown) => {
    await storage.clear(assertStorageItem(id));
    return storage.report();
  });
  handle(IPC.storageReveal, async (id: unknown) => {
    const target = await storage.revealPath(assertStorageItem(id));
    if (!target) return;
    // A folder opens; a file is shown selected in its folder.
    if (statSync(target).isDirectory()) await shell.openPath(target);
    else shell.showItemInFolder(target);
  });
  handle(IPC.storageEraseAll, async () => {
    await storage.eraseAll();
    return storage.report();
  });

  handle(IPC.toolkitsCheckUpdates, async () => {
    await toolkits.checkForUpdates();
    return toolkits.list();
  });

  // Programs the person installed: the page never names a path; a chosen
  // yt-dlp comes from the system's own file dialog.
  const { externalTools } = deps;
  handle(IPC.externalToolsStatus, () => externalTools.status());
  handle(IPC.externalToolsRescan, () => externalTools.scan());
  handle(IPC.externalToolsChoose, async () => {
    const win = deps.getMainWindow();
    const options = {
      title: 'Choose yt-dlp',
      buttonLabel: 'Use This yt-dlp',
      properties: ['openFile' as const],
      ...(process.platform === 'win32'
        ? { filters: [{ name: 'Programs', extensions: ['exe'] }] }
        : {}),
    };
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return externalTools.status();
    return externalTools.choose(file);
  });
  handle(IPC.externalToolsForget, () => externalTools.forgetChosen());
  handle(IPC.externalToolsSetEnabled, (id: unknown, on: unknown) => {
    if (id !== 'ytdlp' || typeof on !== 'boolean') {
      throw new Error('Unknown program');
    }
    return externalTools.setEnabled(id, on);
  });

  return {
    forgetConnection(connection) {
      deps.tools.releaseConnection(connection);
      deps.recordings.forgetConnection(connection);
    },
  };
}

const statuses = new Set<SessionStatus>([
  'draft',
  'running',
  'paused',
  'done',
  'failed',
  'cancelled',
]);

/** A session's meta from the page, keeping only what is well formed. */
function checkMeta(value: unknown): SessionMeta {
  const input = (value ?? {}) as Record<string, unknown>;
  const meta: SessionMeta = {};
  const { thumbnail, duration, aspect, jobs, doing, done, playlist } = input;
  if (
    isString(thumbnail, 512 * 1024) &&
    /^data:image\/(jpeg|png|webp);base64,/.test(thumbnail)
  ) {
    meta.thumbnail = thumbnail;
  }
  if (typeof duration === 'number' && Number.isFinite(duration)) {
    meta.duration = Math.max(0, duration);
  }
  if (typeof aspect === 'number' && aspect > 0.1 && aspect < 10) {
    meta.aspect = aspect;
  }
  if (jobs && typeof jobs === 'object') {
    const entries = Object.entries(jobs as Record<string, unknown>)
      .filter(
        (entry): entry is [string, SessionStatus] =>
          entry[0].length <= 64 && statuses.has(entry[1] as SessionStatus),
      )
      .slice(0, 1000);
    meta.jobs = Object.fromEntries(entries);
  }
  if (isString(doing, 64)) meta.doing = doing;
  if (isString(done, 64)) meta.done = done;
  if (Number.isInteger(playlist) && (playlist as number) > 0) {
    meta.playlist = playlist as number;
  }
  return meta;
}
