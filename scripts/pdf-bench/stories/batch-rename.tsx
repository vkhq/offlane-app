// Batch Rename's list with a dozen files: Replace Text turning IMG_ into
// Holiday, with a name already in the folder, two rows wanting the same
// name, one left as it is and a folder.
// window.tools answers as main would for a made-up folder.
// batch-rename-long shows a thousand files.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import type { RenameInfo } from 'offlane-core/shared/rename/info';
import type { ToolJob } from 'offlane-core/shared/tools';
import BatchRename from '../../../src/tools/files/batch-rename/page';

export const batchRename = {
  id: 'batch-rename',
  name: 'Batch Rename',
  description: 'Rename many files at once with a pattern.',
};

/** A file as the page holds one saved with a session. */
const saved = (name: string) => ({
  kind: 'saved-file',
  token: `bench-${name}`,
  name,
  size: 1024,
  type: '',
});

/** The page for `names`, with `values` chosen, in a folder that also holds
 *  `others`. Names ending in "/" are folders. With `job`, it has been run,
 *  and that is how the run stands. */
export function RenameStory({
  names,
  others = [],
  values,
  job,
}: {
  names: string[];
  others?: string[];
  values: Record<string, unknown>;
  job?: ToolJob;
}) {
  useState(() => {
    const listed = ((globalThis as { benchTools?: unknown[] }).benchTools ??=
      []);
    listed.push(batchRename);
    const day = Date.UTC(2026, 6, 14, 9, 30);
    Object.assign(window, {
      app: { setCanvasShown: () => {} },
      tools: {
        connected: () => Promise.resolve([batchRename.id]),
        list: () => Promise.resolve(job ? [job] : []),
        preview: () => Promise.resolve({ thumbnail: null, duration: null }),
        undo: () => Promise.resolve('Renamed back 11 files.'),
        reveal: () => Promise.resolve(),
        onJob: () => () => {},
        onJobRemoved: () => () => {},
        renameInfo: (files: { name: string }[]): Promise<RenameInfo> =>
          Promise.resolve({
            files: files.map((file, index) => ({
              name: file.name,
              folder: 'bench-folder',
              isFolder: names.includes(`${file.name}/`),
              created: day + index * 60_000,
              modified: day + index * 60_000,
              stamp: `stamp-${index}`,
            })),
            folders: {
              'bench-folder': [
                ...names.map((name) => name.replace(/\/$/, '')),
                ...others,
              ],
            },
          }),
      },
      sessions: {
        save: (session: unknown) => Promise.resolve(session),
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
        preview: () => Promise.resolve({ thumbnail: null, duration: null }),
        onChanged: () => () => {},
      },
    });
    seedTab('', `/${batchRename.id}`, {
      items: names.map((name) => ({
        ...saved(name),
        name: name.replace(/\/$/, ''),
      })),
      values,
      ...(job && {
        jobs: [job.id],
        rounds: [{ ids: [job.id], settings: 'Replace Text' }],
      }),
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${batchRename.id}`]}>
      <div className="flex h-full">
        <BatchRename tool={batchRename as Tool} />
      </div>
    </MemoryRouter>
  );
}

export default function Story() {
  return (
    <RenameStory
      names={[
        'IMG_0412.HEIC',
        'IMG_0413.HEIC',
        'notes.txt',
        'IMG_0414.HEIC',
        'IMG_0415 copy.HEIC',
        'IMG_0416.HEIC',
        'IMG_0417.HEIC',
        'IMG_0418.MOV',
        'IMG_0419.HEIC',
        'IMG_0420.HEIC',
        'img_0420.heic',
        'IMG_ Exports/',
      ]}
      others={['Holiday0416.HEIC']}
      values={{ mode: 'Replace Text', find: 'IMG_', replaceWith: 'Holiday' }}
    />
  );
}
