// Things placed on pages in the Viewer: a signature on a line, initials,
// a date as text, a tick, a cross and a box on Lease.pdf, with the
// signature chosen so its frame and grips show. The panel picks things up
// to place, as Sign will; Place on Page puts what is carried in the middle
// of the page in view. `?chosen=none` shows them with nothing chosen.
// viewer-things-mixed shows them on pages of other sizes and turns.

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { Desk } from '../../../src/renderer/pdf/desk/Desk';
import { PanelSection } from '../../../src/renderer/pdf/desk/Panel';
import {
  type DeskItem,
  useDocuments,
} from '../../../src/renderer/pdf/desk/useDocuments';
import {
  type Placing,
  Things,
  usePlacing,
} from '../../../src/renderer/pdf/viewer/Things';
import { Viewer } from '../../../src/renderer/pdf/viewer/Viewer';
import { ViewerBar } from '../../../src/renderer/pdf/viewer/Zoom';
import { usePages } from '../../../src/renderer/pdf/viewer/usePages';
import { smallButton } from '../../../src/renderer/toolkit/styles';
import { seedTab } from '../../../src/renderer/tabState';
import type { BoardPage } from 'offlane-core/shared/pdf/board';
import { readyDocs } from 'offlane-core/shared/pdf/desk';
import { numberUnder } from '../../../src/shared/pdf/grid';
import type { Carried, Thing } from 'offlane-core/shared/pdf/place';
import type { SnapTarget } from 'offlane-core/shared/pdf/snap';
import type { ViewerView } from 'offlane-core/shared/pdf/view';

/** A made-up signature: a few loops of ink, drawn here. */
const scribble = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">' +
    '<path d="M10 70 C40 10 60 10 50 60 S80 90 100 50 S130 20 140 60 ' +
    'S170 80 190 40 S230 30 240 60 S270 70 290 30" fill="none" ' +
    'stroke="#1d2a6b" stroke-width="5" stroke-linecap="round"/></svg>',
)}`;
const initials = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">' +
    '<path d="M10 60 L30 15 L45 60 M20 42 L40 42 M60 60 C60 20 95 15 ' +
    '90 35 C85 50 65 45 70 40 C95 40 110 55 90 65 C80 70 65 65 60 60" ' +
    'fill="none" stroke="#1d2a6b" stroke-width="5" stroke-linecap="round"/></svg>',
)}`;

export const pictures: ReadonlyMap<string, string> = new Map([
  ['signature', scribble],
  ['initials', initials],
]);

/** What the panel can pick up, as Sign's panel will offer. */
export const kinds: { label: string; carried: Carried }[] = [
  {
    label: 'Signature',
    carried: {
      kind: 'picture',
      picture: 'signature',
      name: 'Signature',
      width: 150,
      height: 50,
    },
  },
  {
    label: 'Initials',
    carried: {
      kind: 'picture',
      picture: 'initials',
      name: 'Initials',
      width: 48,
      height: 32,
    },
  },
  {
    label: 'Text',
    carried: {
      kind: 'text',
      text: '1 December 2026',
      size: 12,
      width: 108,
      height: 15,
    },
  },
  { label: 'Tick', carried: { kind: 'tick', width: 14, height: 14 } },
  { label: 'Cross', carried: { kind: 'cross', width: 14, height: 14 } },
  { label: 'Box', carried: { kind: 'box', width: 120, height: 40 } },
];

/** A line to sign on, and a field, on the first page of each. */
const targetsOn = (page: number): readonly SnapTarget[] =>
  page === 0
    ? [
        { kind: 'line', box: [72, 700, 220, 1], name: 'Sign here' },
        { kind: 'field', box: [340, 660, 180, 44], name: 'Date' },
      ]
    : [];

const lease: Thing[] = [
  {
    id: 't1',
    kind: 'picture',
    picture: 'signature',
    name: 'Signature',
    page: 0,
    box: [76, 650, 150, 50],
  },
  {
    id: 't2',
    kind: 'text',
    text: '1 December 2026',
    size: 12,
    page: 0,
    box: [344, 674, 108, 15],
  },
  {
    id: 't3',
    kind: 'picture',
    picture: 'initials',
    name: 'Initials',
    page: 0,
    box: [500, 780, 48, 32],
  },
  { id: 't4', kind: 'tick', page: 0, box: [72, 120, 14, 14] },
  { id: 't5', kind: 'cross', page: 0, box: [72, 150, 14, 14] },
  { id: 't6', kind: 'box', page: 0, box: [300, 200, 200, 60] },
];

const names: Record<string, string> = {
  'text-12': 'Lease.pdf',
  'mixed-sizes': 'Mixed Sizes.pdf',
  turned: 'Turned.pdf',
};

const sample = (token: string): DeskItem => ({
  kind: 'saved-file',
  token,
  name: names[token] ?? `${token}.pdf`,
  size: 0,
  type: 'application/pdf',
});

const tool = {
  id: 'sign-pdf',
  name: 'Sign PDF',
  description: 'Put a signature on a PDF.',
};

export function ThingsStory({
  tokens,
  things,
  saved,
  chosen,
  then,
}: {
  tokens: readonly string[];
  things: readonly Thing[];
  saved?: ViewerView;
  chosen?: string;
  /** Done once the pages have come, as a person might. */
  then?: (placing: Placing) => void;
}) {
  useState(() => {
    seedTab('', `/${tool.id}`, { items: tokens.map(sample) });
    return null;
  });
  return (
    <MemoryRouter initialEntries={[`/${tool.id}`]}>
      <Host
        several={tokens.length > 1}
        saved={saved}
        things={things}
        chosen={chosen}
        then={then}
      />
    </MemoryRouter>
  );
}

function Host({
  several,
  saved,
  things,
  chosen,
  then,
}: {
  several: boolean;
  saved?: ViewerView;
  things: readonly Thing[];
  chosen?: string;
  then?: (placing: Placing) => void;
}) {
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
  const viewer = usePages({ pages, saved });
  const placing = usePlacing({ pages, saved: things });

  // Once the things are read in: what the story does next, and the one
  // chosen.
  const done = useRef(false);
  useEffect(() => {
    if (done.current || placing.things.length === 0) return;
    done.current = true;
    then?.(placing);
    if (chosen) placing.select(chosen);
  });

  const first = ready[0]?.name ?? 'PDF';
  return (
    <div className="flex h-full">
      <Desk
        tool={tool}
        documents={documents}
        several={several}
        zoom={<ViewerBar viewer={viewer} labels={labels} />}
        history={{
          undo: placing.history.past.length > 0 ? placing.undoTitle : null,
          redo: placing.history.future.length > 0 ? placing.redoTitle : null,
          onUndo: placing.undo,
          onRedo: placing.redo,
        }}
        panel={<Panel placing={placing} page={viewer.page} />}
        work={
          <Viewer
            viewer={viewer}
            pages={pages}
            docs={documents.infos}
            label={`Pages of ${first}`}
            layer={
              <Things
                viewer={viewer}
                placing={placing}
                pages={pages}
                docs={documents.infos}
                targets={targetsOn}
                pictures={pictures}
              />
            }
          />
        }
      />
    </div>
  );
}

function Panel({ placing, page }: { placing: Placing; page: number }) {
  const carrying = placing.carrying;
  return (
    <PanelSection title="Place">
      <div className="grid grid-cols-2 gap-1.5">
        {kinds.map(({ label, carried }) => (
          <Pick
            key={label}
            on={carrying === carried}
            onClick={() => placing.carry(carrying === carried ? null : carried)}
          >
            {label}
          </Pick>
        ))}
      </div>
      <button
        type="button"
        disabled={!carrying}
        onClick={() => placing.placeOnPage(page)}
        className={`${smallButton} disabled:opacity-50`}
      >
        Place on Page
      </button>
      <p className="text-[12px] text-ink-soft">
        {carrying
          ? 'Click where it goes. Esc puts it down.'
          : `${placing.things.length} placed`}
      </p>
    </PanelSection>
  );
}

function Pick({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`${smallButton} justify-center ${on ? 'ring-2 ring-brand' : ''}`}
    >
      {children}
    </button>
  );
}

const query = new URLSearchParams(location.search);

export default function ViewerThings() {
  return (
    <ThingsStory
      tokens={['text-12']}
      things={lease}
      saved={{ zoom: 'page', place: { page: 0, y: -1, x: 0.5 }, strip: true }}
      chosen={query.get('chosen') === 'none' ? undefined : 't1'}
    />
  );
}
