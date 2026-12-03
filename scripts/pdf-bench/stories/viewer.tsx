// The Viewer in the Desk, as a tool will use it: Lease.pdf's twelve pages
// fitted to the width, the column of thumbnails at the left, and the page
// field and zoom in the bar. The other viewer-* stories show it with other
// files and zooms, through `ViewerStory`.

import { useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import { Viewer } from '../../../src/renderer/pdf/viewer/Viewer';
import { ViewerBar } from '../../../src/renderer/pdf/viewer/Zoom';
import { usePages } from '../../../src/renderer/pdf/viewer/usePages';
import { seedTab } from '../../../src/renderer/tabState';
import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../src/shared/pdf/grid';
import type { ViewerView } from 'offlane-core/shared/pdf/view';

/** The bench's samples by token, with the names it gives them. */
const names: Record<string, string> = {
  'text-3': 'Three Pages.pdf',
  'text-12': 'Lease.pdf',
  'mixed-sizes': 'Mixed Sizes.pdf',
  turned: 'Turned.pdf',
  labelled: 'Labelled.pdf',
  'huge-500': 'Huge.pdf',
  'with-outline': 'Bookmarks.pdf',
  'with-links': 'Links.pdf',
};

const sample = (token: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name: names[token] ?? `${token}.pdf`,
  size: 0,
  type: 'application/pdf',
});

const tool = {
  id: 'view-pdf',
  name: 'View PDF',
  description: 'Read a PDF’s pages.',
};

export function ViewerStory({
  tokens,
  saved,
}: {
  tokens: readonly string[];
  /** How the view was left, as a tab keeps it. */
  saved?: ViewerView;
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, { items: tokens.map(sample) });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host several={tokens.length > 1} saved={saved} />
    </MemoryRouter>
  );
}

function Host({ several, saved }: { several: boolean; saved?: ViewerView }) {
  const documents = useDocuments({ single: !several });
  const ready = readyDocs(documents.docs);
  const ids = ready.map((doc) => `${doc.info.id}@${doc.info.version}`).join();
  const pages = useMemo<BoardPage[]>(
    () =>
      ready.flatMap((doc) =>
        doc.info.pages.map((page, i) => ({
          key: `${doc.key}-${i}`,
          doc: doc.info.id,
          page: i,
          turn: 0 as const,
          size: [page.width, page.height] as [number, number],
        })),
      ),
    // Made again only when the files open or open again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids],
  );
  const labels = useMemo(
    () =>
      pages.map((page, place) =>
        numberUnder(
          documents.infos.get(page.doc!)?.pages[page.page]?.label,
          page.page,
          place,
        ),
      ),
    [pages, documents.infos],
  );
  const first = ready[0]?.name ?? 'PDF';
  // Made before the Viewer is drawn, as a tool makes it, so the bar and
  // the work share it.
  const viewer = usePages({ pages, saved });

  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several={several}
        zoom={<ViewerBar viewer={viewer} labels={labels} />}
        work={
          <Viewer
            viewer={viewer}
            pages={pages}
            docs={documents.infos}
            label={`Pages of ${first}`}
          />
        }
      />
    </div>
  );
}

export default function ViewerTwelve() {
  return <ViewerStory tokens={['text-12']} />;
}
