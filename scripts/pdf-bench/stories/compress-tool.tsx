// A tool's own Desk page as the app shows it, with window.tools and
// History's store stood in for: the queue answers a run a moment after it
// starts, as main would tell the page. The compress-* and pdf-to-images-*
// stories show their tool's page through `ToolStory`.

import { type ComponentType, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { seedTab } from '../../../src/renderer/tabState';
import type { Tool } from '../../../src/renderer/toolkit/types';
import type { ToolJob } from '../../../src/shared/tools';
import CompressPdf from '../../../src/tools/pdf/compress-pdf/page';

/** The bench's samples by token, with the names it gives them. */
const names: Record<string, string> = {
  'text-12': 'Lease.pdf',
  'scan-3': 'Scan.pdf',
  pictures: 'Pictures.pdf',
  locked: 'Locked.pdf',
  'mixed-sizes': 'Mixed Sizes.pdf',
};

/** window.tools and window.sessions as the bench has them. */
function install(toolId: string) {
  const listeners = new Set<(job: ToolJob) => void>();
  let next = 0;
  Object.assign(window, {
    tools: {
      connected: () => Promise.resolve([toolId]),
      list: () => Promise.resolve([]),
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onJobRemoved: () => () => {},
      run: (id: string, request: { files: { name: string }[] }) => {
        const jobs: ToolJob[] = request.files.map((file) => ({
          id: `bench-job-${++next}`,
          toolId: id,
          input: file.name,
          status: 'running',
          progress: 0,
          outputs: [],
          createdAt: Date.now(),
        }));
        setTimeout(() => {
          for (const job of jobs) {
            for (const listener of listeners)
              listener({
                ...job,
                status: 'done',
                progress: 100,
                outputs: [job.input.replace(/\.pdf$/, '-compressed.pdf')],
              });
          }
        }, 50);
        return Promise.resolve(jobs);
      },
      cancel: () => Promise.resolve(),
      reveal: () => Promise.resolve(),
      open: () => Promise.resolve(),
    },
    sessions: {
      save: (session: { id: string }) => Promise.resolve(session),
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      preview: () => Promise.resolve({ thumbnail: null, duration: null }),
      onChanged: () => () => {},
    },
  });
}

export function ToolStory({
  tool,
  Page,
  tokens,
  state = {},
}: {
  tool: Pick<Tool, 'id' | 'name' | 'description'>;
  Page: ComponentType<{ tool: Tool }>;
  tokens: string[];
  /** More of the tab's state to start with. */
  state?: Record<string, unknown>;
}) {
  useState(() => {
    install(tool.id);
    seedTab('', `/${tool.id}`, {
      items: tokens.map((token) => ({
        kind: 'saved-file',
        token,
        name: names[token] ?? `${token}.pdf`,
        size: 0,
        type: 'application/pdf',
      })),
      // A story's own, files that aren't PDFs among them, last.
      ...state,
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <div className="flex h-full">
        <Page tool={tool as Tool} />
      </div>
    </MemoryRouter>
  );
}

export const compressTool = {
  id: 'compress-pdf',
  name: 'Compress PDF',
  description: 'Make a PDF smaller for email and uploads.',
};

export default function CompressOne() {
  return (
    <ToolStory tool={compressTool} Page={CompressPdf} tokens={['scan-3']} />
  );
}
