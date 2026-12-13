// Playing files for the main window's page: a finished download, a tool's
// output, an editor's file and one track of it heard alone, and the file a
// transcript was made from. Making a file playable is the core's method
// (`media.prepare`): it finds the file by its own records, rewraps or
// converts it into its cache when it must, and answers with the file to
// play. The page is given a URL for it (see `played`), never its path.
// Each page waits for its own; one that stops waiting (`media.cancel`)
// stops only its own, and the core stops the work once no one waits.
//
// Kept apart from ipc.ts, which needs Electron, so tests can drive it.
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';

import { IPC } from 'offlane-core/shared/ipc';
import type { PlaybackSource } from 'offlane-core/shared/types';
import type { DownloadFile } from 'offlane-core/dist/types/src/methods/downloads.js';
import { callForPage, type MethodTable } from '../ipc/adapter';

/** The page a call came from, by its window's number. */
type Page = { id: number };

export type PlayingDeps = {
  /** Registers a handler for a page's channel, told which page asked (see
   *  screenHandlers in ipc/adapter.ts). */
  handleFrom: <A extends unknown[], R>(
    channel: string,
    fn: (page: Page, ...args: A) => R | Promise<R>,
  ) => void;
  registry: MethodTable;
  /** What a page is given for a file the core made playable. */
  played: (page: Page, answer: unknown) => PlaybackSource;
  /** The main window's page's number, or null while there is none. */
  mainPage: () => number | null;
};

const assertId = (value: unknown): string => {
  if (
    typeof value !== 'string' ||
    value.length > 64 ||
    !/^[0-9a-f-]{36}$/i.test(value)
  ) {
    throw new Error('Invalid job id');
  }
  return value;
};

/** The audio track a page asks to hear: the first unless it names one. */
export const trackOf = (track: unknown): number =>
  typeof track === 'number' && Number.isInteger(track) && track >= 0
    ? track
    : 0;

/**
 * An editor's file, as its page names it: one the person gave it, by its
 * token, or an earlier output, by its job and place among its files. Only
 * those go on, for the core to check. The file a run was made from is
 * played only from a transcript's card, by a channel of its own.
 */
export function editorFile(ref: unknown): Record<string, unknown> {
  if (typeof ref !== 'object' || ref === null) {
    throw new Error('Invalid request');
  }
  const { source, token, jobId, index } = ref as Record<string, unknown>;
  if (source === 'file') return { source, token };
  if (source === 'tool' || source === 'download') {
    return { source, jobId, index };
  }
  throw new Error('Invalid request');
}

/** A download's file, by its job: a download has the one. */
const download = (id: unknown) => ({
  source: 'download',
  jobId: assertId(id),
  index: 0,
});

/** A tool's output, the first of its files, by its job. */
const toolOutput = (id: unknown) => ({
  source: 'tool',
  jobId: assertId(id),
  index: 0,
});

/** The file a run was made from, by the run. */
const original = (id: unknown) => ({ source: 'original', jobId: assertId(id) });

/** The largest picture handed to a page: far more than any screen or
 *  camera makes, and little enough to hold. */
const MOST_PICTURE_BYTES = 256 * 1024 * 1024;

const PICTURE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/**
 * The bytes of the picture the core answered `media.picture` with, for the
 * page that asked; its path stays here. Opened once, so what is checked is
 * what is read. Throws a sentence the page can show.
 */
export async function pictureBytes(
  answer: unknown,
): Promise<{ bytes: Uint8Array; type: string }> {
  const { path: file, type } = (answer ?? {}) as Record<string, unknown>;
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    typeof type !== 'string' ||
    !PICTURE_TYPES.has(type)
  ) {
    throw new Error('This picture couldn’t be opened.');
  }
  const handle = await open(file, 'r').catch(() => {
    throw new Error('That file is no longer available.');
  });
  try {
    const { size } = await handle.stat();
    if (size > MOST_PICTURE_BYTES) {
      throw new Error('This picture is too large to show here.');
    }
    return { bytes: new Uint8Array(await handle.readFile()), type };
  } finally {
    await handle.close();
  }
}

export function registerPlaying(deps: PlayingDeps): void {
  const { handleFrom, registry } = deps;

  /** Makes `media` playable for `page`, and gives what it plays it from. */
  const play = async (
    page: Page,
    media: unknown,
    track = 0,
    alone = false,
  ): Promise<PlaybackSource> =>
    deps.played(
      page,
      await callForPage(registry, page, 'media.prepare', {
        media,
        track,
        alone,
      }),
    );
  /** Stops `page` waiting for `media`: its player closed first. */
  const stop = async (page: Page, media: unknown): Promise<void> => {
    await callForPage(registry, page, 'media.cancel', { media });
  };

  // A finished download, as it saved it. The core names its audio tracks
  // as the download did: the chosen language first, then the original.
  handleFrom(IPC.preparePlayback, async (page, id: unknown, track: unknown) => {
    const file = await callForPage<DownloadFile | null>(
      registry,
      page,
      'dl.outputPath',
      { id },
    );
    if (!file?.completed) {
      throw new Error('This download has not finished.');
    }
    if (!existsSync(file.path)) {
      throw new Error('The file is no longer where it was saved.');
    }
    return play(page, download(id), trackOf(track));
  });
  handleFrom(IPC.cancelPlayback, (page, id: unknown) =>
    stop(page, download(id)),
  );

  // An editor's file, and one of its audio tracks heard alone, which the
  // core keeps under an id of its own per track, so it never replaces the
  // file's video, or another track, in another player. Stopping the file
  // stops each of its tracks too.
  handleFrom(IPC.mediaPlay, (page, ref: unknown) =>
    play(page, editorFile(ref)),
  );
  // A picture whole, for an editor that draws on it: its bytes, as the page
  // is given no path, and made upright first when the page can't draw it.
  handleFrom(IPC.mediaPicture, async (page, ref: unknown) =>
    pictureBytes(
      await callForPage(registry, page, 'media.picture', {
        media: editorFile(ref),
      }),
    ),
  );
  handleFrom(IPC.mediaCancelPlay, (page, ref: unknown) =>
    stop(page, editorFile(ref)),
  );
  handleFrom(IPC.mediaPlayTrack, (page, ref: unknown, track: unknown) => {
    const media = editorFile(ref);
    if (!Number.isInteger(track) || (track as number) < 0) {
      throw new Error('Invalid request');
    }
    return play(page, media, track as number, true);
  });

  // The file a transcript was made from, played from its times on the
  // transcript's card: only for the main window's page, and only for a run
  // whose words it may read, which the core checks again.
  handleFrom(IPC.toolsPlaySource, (page, id: unknown) => {
    if (deps.mainPage() !== page.id) throw new Error('Forbidden');
    return play(page, original(id));
  });
  handleFrom(IPC.toolsCancelSource, (page, id: unknown) =>
    stop(page, original(id)),
  );

  // A tool's output plays in the same player as a download, by the job's
  // id (both are random UUIDs, so they never clash).
  handleFrom(
    IPC.toolsPreparePlayback,
    async (page, id: unknown, track: unknown) => {
      const output = await callForPage<string | null>(
        registry,
        page,
        'jobs.outputPath',
        { id: assertId(id), index: 0 },
      );
      if (!output) throw new Error('This file is not ready yet.');
      if (!existsSync(output)) {
        throw new Error('The file is no longer where it was saved.');
      }
      return play(page, toolOutput(id), trackOf(track));
    },
  );
  handleFrom(IPC.toolsCancelPlayback, (page, id: unknown) =>
    stop(page, toolOutput(id)),
  );
}
