// Add Page Numbers as the app shows it, with the bench's Desk: Lease.pdf,
// numbered "Page 1 of 11" at the bottom right with its cover left out, the
// numbers drawn over the pages where they will be written.

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import type { DeskItem } from '../../../src/renderer/pdf/desk/useDocuments';
import { seedTab } from '../../../src/renderer/tabState';
import { FIRST_NUMBERS } from 'offlane-core/shared/pdf/stamp';
import type { ToolJob } from 'offlane-core/shared/tools';
import { AddPageNumbers } from '../../../src/tools/pdf/add-page-numbers/Screen';

const tool = {
  id: 'add-page-numbers',
  name: 'Add Page Numbers',
  description: 'Number the pages of a PDF, where you choose on them.',
};

/** window.tools and History's store, as other stories have them. */
export function installTools(id: string, thumbnail: string | null = null) {
  const listeners = new Set<(job: ToolJob) => void>();
  Object.assign(window, {
    tools: {
      connected: () => Promise.resolve([id]),
      list: () => Promise.resolve([]),
      onJob: (listener: (job: ToolJob) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onJobRemoved: () => () => {},
      run: () => Promise.resolve([]),
      cancel: () => Promise.resolve(),
      reveal: () => Promise.resolve(),
      open: () => Promise.resolve(),
    },
    sessions: {
      save: (session: { id: string }) => Promise.resolve(session),
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      preview: () => Promise.resolve({ thumbnail, duration: null }),
      onChanged: () => () => {},
    },
  });
}

/** Lease.pdf as the bench makes it: twelve pages. */
export const lease: DeskItem = {
  kind: 'saved-file',
  token: 'text-12',
  name: 'Lease.pdf',
  size: 0,
  type: 'application/pdf',
};

/** The view of the first pages, whole. */
export const firstPages = {
  zoom: 'page',
  place: { page: 0, y: 0, x: 0.5 },
  strip: false,
};

export default function AddPageNumbersStory() {
  useState(() => {
    installTools(tool.id);
    seedTab('', `/${tool.id}`, {
      items: [lease],
      numbers: {
        ...FIRST_NUMBERS,
        spot: 'bottom-right',
        style: 'page-of',
        skipFirst: true,
      },
      // The foot of the second page, the first with a number.
      view: { zoom: 'width', place: { page: 1, y: 0.8, x: 0.5 }, strip: false },
    });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <AddPageNumbers tool={tool} action="Add Page Numbers" DeskView={Desk} />
    </MemoryRouter>
  );
}
