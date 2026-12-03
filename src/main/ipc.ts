// The boundary between the renderer and the main process. Every handler:
//   1. answers only our own page (a page that navigated elsewhere gets
//      nothing);
//   2. validates its arguments, treating the renderer as untrusted input,
//      so markup in a video title can never become yt-dlp options;
//   3. answers with an { ok, value | error } envelope.
import { cleanDownloadRequest } from './downloads/requests';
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
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  LOCAL_CONNECTION,
  localOwner,
  onConnection,
  type OwnerKey,
  pageOf,
} from '../shared/core/owner';
import { gifDelays } from '../shared/gif';
import { IPC, type IpcResult, maxWaveformPeaks } from '../shared/ipc';
import { SECRET_MARKERS } from '../shared/launcher/clipboard';
import {
  MAX_PAGE_FILES,
  PAGE_INPUT_IPC,
  type PageFiles,
} from '../shared/pageInput';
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
import { checkListShown, isSecretTicket, secretKeys } from '../shared/tools';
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
import type { SessionStore } from './storage/sessions';
import type { ToolSettings } from './storage/tool-settings';
import { installedBrowsers } from './engine/browsers';
import { ProbeError } from './engine/probe';
import { fetchThumbnail } from './engine/thumbnail';
import { audioFileInfo, audioTracks, frameAt, waveform } from './media';
import { TICKET_GONE } from './pdf/secrets';
import {
  RunOwners,
  checkOutputIndex,
  readOriginalText,
  readOutputText,
  resolveOutputs,
} from './tools/outputs';
import { videoUnderSubtitles } from '../shared/text/subtitleVideo';
import { showsOriginal } from '../shared/textResult';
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

/** Which of a job's outputs: the first unless a whole number says; any
 *  other value is refused (see checkOutputIndex). */
const outputIndex = (value: unknown) => checkOutputIndex(value);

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

  handle(IPC.probe, (url: unknown) => {
    if (!isString(url)) throw new Error('Invalid URL');
    return manager.probe(url);
  });

  handle(IPC.enqueue, (requests: unknown) => {
    // Nothing is queued while Download Video is off or yt-dlp is gone.
    deps.externalTools.forJob();
    if (
      !Array.isArray(requests) ||
      requests.length === 0 ||
      requests.length > 1000
    ) {
      throw new Error('Nothing to download');
    }
    const clean = requests.map(cleanDownloadRequest);
    return manager.enqueue(clean);
  });

  handle(IPC.listJobs, () => manager.list());
  handle(IPC.cancel, (id: unknown) => manager.cancel(assertId(id)));
  handle(IPC.pause, (id: unknown) => manager.pause(assertId(id)));
  handle(IPC.resume, (id: unknown) => manager.resume(assertId(id)));
  handle(IPC.retry, (id: unknown) => manager.retry(assertId(id)));
  handle(IPC.remove, (id: unknown) => manager.remove(assertId(id)));

  handle(IPC.revealFile, (id: unknown) => {
    // The path comes from our own job record, never from the renderer.
    const job = manager.get(assertId(id));
    if (job?.outputPath) shell.showItemInFolder(job.outputPath);
  });

  // A picture for a download's card when the lookup gave none (a playlist's
  // videos): the site's thumbnail, known once the download has looked its
  // video up, fetched and inlined here (the page may only show inline
  // images); else, once saved, a frame of the file. Each is fetched once.
  const thumbnails = new Map<string, Promise<string | null>>();
  const frames = new Map<string, Promise<string | null>>();
  handle(IPC.entryThumbnail, (token: unknown, index: unknown) => {
    if (!isString(token, 64) || typeof index !== 'number') return null;
    return manager.entryThumbnail(token, index);
  });
  /** A video's own picture from the site it came from, fetched once. */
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
  handle(IPC.downloadPreview, async (id: unknown) => {
    const job = manager.get(assertId(id));
    if (!job) return null;
    if (job.thumbnail) {
      const found = await siteThumbnail(job.thumbnail);
      if (found) return found;
    }
    const file = job.status === 'completed' ? job.outputPath : undefined;
    if (!file || !existsSync(file)) return null;
    let frame = frames.get(file);
    if (!frame) {
      frame = deps
        .previewFile(file)
        .then((preview) => preview.thumbnail)
        .catch(() => null);
      frames.set(file, frame);
    }
    return frame;
  });

  handle(IPC.openFile, async (id: unknown) => {
    // As above: only a path from our own job record is ever opened.
    const job = manager.get(assertId(id));
    if (!job?.outputPath) return;
    const error = await shell.openPath(job.outputPath);
    if (error) throw new Error(error);
  });

  handle(IPC.preparePlayback, (id: unknown, track: unknown) => {
    const job = manager.get(assertId(id));
    if (job?.status !== 'completed' || !job.outputPath) {
      throw new Error('This download has not finished.');
    }
    if (!existsSync(job.outputPath)) {
      throw new Error('The file is no longer where it was saved.');
    }
    // The audio was saved chosen language first, then the original.
    return deps.player.prepare(
      job.id,
      job.outputPath,
      typeof track === 'number' && Number.isInteger(track) && track >= 0
        ? track
        : 0,
      {
        languages: [job.audioLanguage, job.originalLanguage],
        original: job.originalLanguage,
      },
    );
  });
  handle(IPC.cancelPlayback, (id: unknown) => deps.player.cancel(assertId(id)));

  handle(IPC.copyDebugInfo, (id: unknown) =>
    clipboard.writeText(manager.debugInfo(assertId(id))),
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

  const isStrings = (value: unknown): value is string[] =>
    Array.isArray(value) &&
    value.length <= 1000 &&
    value.every((item) => isString(item));

  handle(IPC.toolsConnected, () => deps.tools.connected());
  // Which page started each run, for its text (see toolsOutputText).
  const runOwners = new RunOwners();
  deps.tools.on('job-removed', (id) => runOwners.forget(id));
  handleFrom(IPC.toolsRun, (page, toolId: unknown, request: unknown) => {
    const {
      files: given,
      links,
      outputs,
      values,
      attachments: attached = {},
      shown: said,
    } = (request ?? {}) as Record<string, unknown>;
    if (
      !isString(toolId, 128) ||
      !Array.isArray(given) ||
      !isStrings(links) ||
      typeof attached !== 'object' ||
      attached === null ||
      Array.isArray(attached)
    ) {
      throw new Error('Invalid request');
    }
    // Each file is a path from the preload, or a saved session file's
    // token, whose path comes from our own records; order is kept.
    const pathOf = (file: unknown) => {
      if (isString(file)) return file;
      const token = (file as { token?: unknown } | null)?.token;
      const found = isString(token, 64) ? deps.sessions.filePath(token) : null;
      if (!found) throw new Error('A saved file is no longer known.');
      return found;
    };
    const files = given.map(pathOf);
    if (files.length > 1000) throw new Error('Invalid request');
    // The file chosen for each file option, the same way.
    const entries = Object.entries(attached);
    if (entries.length > 20 || !entries.every(([key]) => isString(key, 128))) {
      throw new Error('Invalid request');
    }
    const attachments = Object.fromEntries(
      entries.map(([key, file]) => [key, pathOf(file)]),
    );
    // Earlier outputs, as in a chain of steps, come as references to the
    // jobs that wrote them; their paths come from our own records.
    const earlier = resolveOutputs(outputs, {
      toolOutputs: (id) => deps.tools.outputsOf(id),
      download: (id) => manager.get(id),
    });
    // A password is named by a ticket this page was given, good for this
    // one run; any other value there is let go of in the queue.
    for (const key of secretKeys(deps.tools.optionsOf(toolId) ?? {})) {
      const ticket = (values as Record<string, unknown> | null)?.[key];
      if (
        isSecretTicket(ticket) &&
        !deps.secrets?.claim(localOwner(page.id), ticket)
      ) {
        throw new Error(TICKET_GONE);
      }
    }
    // What a tool's list showed of the files it was given: its shape is
    // checked here, and what it says is held to by the tool's handler.
    const shown =
      said === undefined ? undefined : checkListShown(said, files.length);
    if (shown === null || (shown && earlier.length > 0)) {
      throw new Error('Invalid request');
    }
    // The queue checks each file exists and each link is http(s), and
    // checks the values against the tool's own options.
    const jobs = deps.tools.run(toolId, {
      files: [...files, ...earlier],
      links,
      values,
      attachments,
      ...(shown && { shown }),
    });
    // Started: what it was run with is remembered, of what it keeps.
    deps.toolSettings?.note(toolId, values);
    runOwners.claim(
      jobs.map((job) => job.id),
      localOwner(page.id),
    );
    return jobs;
  });
  handle(IPC.toolsList, () => deps.tools.list());

  // Batch Rename's list: what is known of the page's files and the names
  // in their folders, by keys in place of paths (see tools/renameInfo.ts).
  handle(IPC.toolsRenameInfo, (given: unknown) => {
    if (!Array.isArray(given) || given.length > MAX_PAGE_FILES) {
      throw new Error('Invalid request');
    }
    // A path from the preload, only ever for a file the person gave the
    // page, or a saved file's token, whose path comes from our records. One
    // no longer known is told as gone; the others still answer.
    const files = given.map((file: unknown) => {
      if (isString(file) && path.isAbsolute(file)) return file;
      const token = (file as { token?: unknown } | null)?.token;
      return isString(token, 64) ? deps.sessions.filePath(token) : null;
    });
    return renameInfo(files);
  });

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
  // away (see tools/recordings.ts).
  handleFrom(IPC.toolsRecordingBegin, (page, type: unknown) => {
    if (!isString(type, 128)) throw new Error('Invalid recording');
    return deps.recordings.begin(localOwner(page.id), type);
  });
  handleFrom(IPC.toolsRecordingAppend, (page, id: unknown, data: unknown) => {
    const bytes =
      data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : data instanceof Uint8Array
          ? data
          : null;
    if (!bytes) throw new Error('Invalid recording');
    deps.recordings.append(localOwner(page.id), assertId(id), bytes);
  });
  handleFrom(IPC.toolsRecordingFinish, (page, id: unknown) => {
    const saved = deps.recordings.finish(localOwner(page.id), assertId(id));
    // Registered like a dropped file, so `run` takes it by its token.
    return deps.sessions.addFile(saved.path, {
      name: saved.name,
      size: saved.size,
      type: saved.type,
    });
  });
  handleFrom(IPC.toolsRecordingDiscard, (page, id: unknown) =>
    deps.recordings.discard(localOwner(page.id), assertId(id)),
  );
  handleFrom(IPC.toolsRecordingLeftover, (page) =>
    deps.recordings.leftover(localOwner(page.id)),
  );
  handleFrom(
    IPC.toolsRecordingSystemAudio,
    () => deps.systemAudioReason?.() ?? null,
  );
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
  handle(IPC.toolsCancel, (id: unknown) => deps.tools.cancel(assertId(id)));
  handle(IPC.toolsRemove, (id: unknown) => deps.tools.remove(assertId(id)));
  // Batch Rename's Undo: what it renamed is renamed back, by the queue's
  // own journal of it.
  handle(IPC.toolsUndo, (id: unknown) => deps.tools.undo(assertId(id)));
  handle(IPC.toolsReveal, (id: unknown, index: unknown) => {
    // The path comes from the queue's own record, never from the renderer.
    const output = deps.tools.shownFiles(assertId(id))[outputIndex(index)];
    if (output) shell.showItemInFolder(output);
  });
  // A frame of a finished output, for its card: made once per file.
  const outputPreviews = new Map<string, Promise<FilePreview>>();
  handle(IPC.toolsPreview, (id: unknown) => {
    const [output] = deps.tools.outputsOf(assertId(id));
    if (!output || !existsSync(output)) {
      return { thumbnail: null, duration: null };
    }
    let preview = outputPreviews.get(output);
    if (!preview) {
      // The picture of the video it came from, if that was downloaded;
      // else a frame of its own. Its length is always its own.
      preview = Promise.all([
        deps
          .previewFile(output)
          .catch(() => ({ thumbnail: null, duration: null })),
        sourceThumbnail(output).catch(() => null),
      ]).then(async ([own, source]) => {
        // A GIF: its frames, and its length from their delays (FFmpeg
        // reads it as a still picture).
        const gif =
          path.extname(output).toLowerCase() === '.gif'
            ? await readFile(output)
                .then((bytes) => gifDelays(bytes))
                .catch(() => null)
            : null;
        return {
          thumbnail: source ?? own.thumbnail,
          duration: gif
            ? gif.reduce((total, delay) => total + delay, 0) / 1000
            : own.duration,
          ...(gif && { frames: gif.length }),
        };
      });
      outputPreviews.set(output, preview);
    }
    return preview;
  });
  handle(IPC.toolsOpen, async (id: unknown, index: unknown) => {
    const output = deps.tools.outputsOf(assertId(id))[outputIndex(index)];
    if (!output) return;
    const error = await shell.openPath(output);
    if (error) throw new Error(error);
  });
  // A finished output given to another tool's page, as What's Next? does:
  // registered like a dropped file, so the page names it by a token. The
  // path comes from the queue's own record.
  handle(IPC.toolsOutputFile, (id: unknown, index: unknown) => {
    const output = deps.tools.outputsOf(assertId(id))[outputIndex(index)];
    if (!output || !existsSync(output)) {
      throw new Error('That result is no longer there.');
    }
    return deps.sessions.addFile(output, {
      name: path.basename(output),
      size: statSync(output).size,
      type:
        path.extname(output).toLowerCase() === '.pdf' ? 'application/pdf' : '',
    });
  });
  // Whether `page` may have run `id`'s text, or the file it was made from:
  // only the main window's page, and only for a run it started (or one no
  // open page started).
  const mayReadRun = (page: { id: number }, id: string) => {
    // A run another connection started counts as open until that
    // connection closes and lets go of it.
    const open = (owner: OwnerKey) => {
      if (!onConnection(owner, LOCAL_CONNECTION)) return true;
      const contents = webContents.fromId(Number(pageOf(owner)));
      return !!contents && !contents.isDestroyed();
    };
    return (
      deps.getMainWindow()?.webContents.id === page.id &&
      runOwners.mayRead(id, localOwner(page.id), open)
    );
  };
  // A text result's words, for its card: only to the main window's page,
  // only for a run it started (or one no open page started), and only a
  // text file of a run that finished; the path comes from the queue's own
  // record. See readOutputText for what is read.
  handleFrom(IPC.toolsOutputText, (page, id: unknown, index: unknown) => {
    const jobId = assertId(id);
    const at = outputIndex(index);
    if (!mayReadRun(page, jobId)) throw new Error('Forbidden');
    const output = deps.tools.outputsOf(jobId)[at];
    if (!output) throw new Error('That result is no longer there.');
    return readOutputText(output);
  });
  // The file a transcript was made from, played from its times on the
  // transcript's card: held to the same page as its words, and only for a
  // run whose times are that file's (see ToolQueue.sourceOf). Its path
  // comes from the queue's own record; the page gets only a URL to play.
  const sourceId = (jobId: string) => `source-${jobId}`;
  handleFrom(IPC.toolsPlaySource, (page, id: unknown) => {
    const jobId = assertId(id);
    if (!mayReadRun(page, jobId)) throw new Error('Forbidden');
    const source = deps.tools.sourceOf(jobId);
    if (!source) throw new Error('This transcript has no file to play.');
    if (!existsSync(source)) {
      throw new Error('The file it was made from is no longer there.');
    }
    return deps.player.prepare(sourceId(jobId), source);
  });
  handle(IPC.toolsCancelSource, (id: unknown) =>
    deps.player.cancel(sourceId(assertId(id))),
  );
  // What a translation was made from, beside it on its card: by the same
  // rules, and only for a tool whose card shows it. The input is the one
  // the queue ran it on; the page never names it.
  handleFrom(IPC.toolsOriginalText, (page, id: unknown) => {
    const jobId = assertId(id);
    if (!mayReadRun(page, jobId)) throw new Error('Forbidden');
    const job = deps.tools.list().find((one) => one.id === jobId);
    const output = deps.tools.outputsOf(jobId)[0];
    const input = output && deps.tools.inputOf(output);
    if (!job || !showsOriginal(job.toolId) || !input) {
      throw new Error('That result is no longer there.');
    }
    return readOriginalText(input, output);
  });
  // The video a subtitle output's times are from, for Burn In Subtitles
  // offered under it: by the same rules, for this run and every run it
  // came through, and found from the queue's own records. The page gets it
  // as a saved file's token, never its path.
  handleFrom(IPC.toolsSubtitledVideo, (page, id: unknown, index: unknown) => {
    const jobId = assertId(id);
    if (!mayReadRun(page, jobId)) throw new Error('Forbidden');
    const output = deps.tools.outputsOf(jobId)[outputIndex(index)];
    if (!output) throw new Error('That result is no longer there.');
    const video = videoUnderSubtitles(
      output,
      {
        // The latest, should a file have been made again where one was.
        madeBy: (file) =>
          deps.tools
            .list()
            .filter((job) => deps.tools.outputsOf(job.id).includes(file))
            .at(-1),
        sourceOf: (run) => deps.tools.sourceOf(run),
        inputOf: (file) => deps.tools.inputOf(file),
      },
      (run) => mayReadRun(page, run),
    );
    if (!video || !existsSync(video)) return null;
    return deps.sessions.addFile(video, {
      name: path.basename(video),
      size: statSync(video).size,
      type: '',
    });
  });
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

  // Previews: a tool run on an editor's file without a job (see
  // ToolQueue.preview), its file handed back as bytes and then deleted.
  // One at a time per id: a new one with the same id stops the last.
  const previewRuns = new Map<string, AbortController>();
  handle(
    IPC.toolsMakePreview,
    async (
      id: unknown,
      toolId: unknown,
      ref: unknown,
      values: unknown,
      attached: unknown = {},
    ) => {
      const previewId = assertId(id);
      if (!isString(toolId, 128)) throw new Error('Invalid request');
      const { file } = mediaOf(ref);
      // The file chosen for each file option, by the token it was saved
      // with: its path comes from our own records, never from the page.
      if (
        typeof attached !== 'object' ||
        attached === null ||
        Array.isArray(attached)
      ) {
        throw new Error('Invalid request');
      }
      const given = Object.entries(attached);
      if (
        given.length > 20 ||
        !given.every(
          ([key, token]) => isString(key, 128) && isString(token, 64),
        )
      ) {
        throw new Error('Invalid request');
      }
      const attachments = Object.fromEntries(
        given.map(([key, token]) => {
          const found = deps.sessions.filePath(token as string);
          if (!found) throw new Error('A saved file is no longer known.');
          return [key, found];
        }),
      );
      previewRuns.get(previewId)?.abort();
      const controller = new AbortController();
      previewRuns.set(previewId, controller);
      try {
        const { output, note } = await deps.tools.preview(
          toolId,
          { file, values, attachments },
          {
            dir: deps.previewDir,
            signal: controller.signal,
            onProgress: (percent) =>
              deps.getMainWindow()?.webContents.send(IPC.toolPreviewProgress, {
                id: previewId,
                percent,
              }),
          },
        );
        try {
          const bytes = await readFile(output);
          return {
            bytes: new Uint8Array(bytes),
            size: bytes.byteLength,
            ...(note && { note }),
          };
        } finally {
          await rm(output, { force: true });
        }
      } finally {
        if (previewRuns.get(previewId) === controller) {
          previewRuns.delete(previewId);
        }
      }
    },
  );
  handle(IPC.toolsCancelPreview, (id: unknown) => {
    previewRuns.get(assertId(id))?.abort();
  });
  // A finished GIF, for the app's GIF player, which draws its frames
  // itself; the path comes from the queue's own record.
  handle(IPC.toolsGifBytes, async (id: unknown) => {
    const [output] = deps.tools.outputsOf(assertId(id));
    if (!output || path.extname(output).toLowerCase() !== '.gif') {
      throw new Error('This isn’t a GIF.');
    }
    if (!existsSync(output)) {
      throw new Error('The file is no longer where it was saved.');
    }
    if (statSync(output).size > 1024 * 1024 * 1024) {
      throw new Error('This GIF is too large to play in the app.');
    }
    return new Uint8Array(await readFile(output));
  });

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
      runOwners.forgetConnection(connection);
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
