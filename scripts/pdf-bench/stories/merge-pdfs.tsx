// Merge PDFs' screen as the app shows it, with the bench's Desk: three
// files, with links, bookmarks and a form, the second giving only some of
// its pages. merge-pdfs-waiting shows a locked file unlocked on its card
// and one that isn't a PDF, through `MergeStory`.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { seedTab } from '../../../src/renderer/tabState';
import type { ToolJob } from 'offlane-core/shared/tools';
import { MergePdfs } from '../../../src/tools/pdf/merge-pdfs/Screen';

const tool = {
  id: 'merge-pdfs',
  name: 'Merge PDFs',
  description: 'Join several PDFs into a single document.',
};

/** The bench's samples by token, with the names it gives them. */
const names: Record<string, string> = {
  'with-outline': 'Bookmarks.pdf',
  'with-links': 'Links.pdf',
  'with-form': 'Form.pdf',
  'text-12': 'Lease.pdf',
  locked: 'Locked.pdf',
  'not-pdf': 'Notes.pdf',
};

/** window.tools and window.sessions as the bench has them: nothing is
 *  run or kept. */
function install() {
  const tools = {
    connected: () => Promise.resolve([tool.id]),
    list: () => Promise.resolve([] as ToolJob[]),
    onJob: () => () => {},
    onJobRemoved: () => () => {},
    run: () => Promise.resolve([] as ToolJob[]),
    cancel: () => Promise.resolve(),
    reveal: () => Promise.resolve(),
    open: () => Promise.resolve(),
  };
  const sessions = {
    save: (session: { id: string }) => Promise.resolve(session),
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(null),
    preview: () => Promise.resolve({ thumbnail: null, duration: null }),
    onChanged: () => () => {},
  };
  Object.assign(window, { tools, sessions });
}

export function MergeStory({
  tokens,
  values = {},
}: {
  tokens: readonly string[];
  /** What the tab holds besides the files: ranges and the panel's
   *  choices. */
  values?: Record<string, unknown>;
}) {
  useState(() => {
    install();
    seedTab('', `/${tool.id}`, {
      items: tokens.map((token) => ({
        kind: 'saved-file',
        token,
        name: names[token] ?? `${token}.pdf`,
        size: 0,
        type: 'application/pdf',
      })),
      ...values,
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <div className="flex h-full">
        <MergePdfs tool={tool} action="Merge" DeskView={Desk} />
      </div>
    </MemoryRouter>
  );
}

export default function MergePdfsStory() {
  return (
    <MergeStory
      tokens={['with-outline', 'text-12', 'with-links', 'with-form']}
      values={{
        ranges: [{ name: 'Lease.pdf', size: 0, text: '1-3, last' }],
      }}
    />
  );
}
