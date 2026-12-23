// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray's page: the files it holds, one row each, with the
// picture of their kind and their names (never where they are), and a foot
// that says how many, or for a moment what was just added, and clears it
// once clicked twice.
// Files let go of on it are handed to main by the preload; a row drags out
// as its file, opens on a double click, and has its menu on a right click. A
// drag that carries no files closes it.
import { type DragEvent, useEffect, useRef, useState } from 'react';

import {
  addedRow,
  type EdgeTrayAct,
  type EdgeTrayRow,
  type EdgeTrayView as Tray,
  nameParts,
} from '../../../shared/launcher/edgeTray';
import { X } from '../../components/icons';
import { fileArt, otherArt } from '../rowArt';
import { RowIcon } from '../RowIcon';

/** Whether a drag over the tray carries files. */
const hasFiles = (event: DragEvent) =>
  event.dataTransfer.types.includes('Files');

/** How many files, in words. */
const countOf = (count: number) => `${count} ${count === 1 ? 'File' : 'Files'}`;

/** A row's element, by its file's id. */
const rowId = (id: string) => `tray-${id}`;

function Row({
  row,
  selected,
  onSelect,
}: {
  row: EdgeTrayRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const act = (value: EdgeTrayAct) => window.launcher.edgeTrayAct(value);
  const [start, end] = nameParts(row.name);
  return (
    <div
      id={rowId(row.id)}
      // An item of a list, not a choice in a listbox: the tray never has the
      // keys, and VoiceOver reads a choice with a button in it as text.
      role="listitem"
      aria-label={row.name}
      draggable
      onDragStart={(event) => {
        // A drag of the file itself, which main begins.
        event.preventDefault();
        act({ do: 'dragOut', ids: [row.id] });
      }}
      onMouseDown={onSelect}
      onDoubleClick={() => act({ do: 'open', id: row.id })}
      onContextMenu={(event) => {
        event.preventDefault();
        onSelect();
        act({ do: 'menu', id: row.id });
      }}
      className={`group flex h-launcher-row items-center gap-3 rounded-launcher-row-css squircle px-3 ${
        selected ? 'bg-launcher-active' : ''
      }`}
    >
      <RowIcon art={row.folder ? otherArt.folder : fileArt[row.kind]} />
      {/* Hidden from VoiceOver, which has the whole name from the row. */}
      <p
        aria-hidden
        className="flex min-w-0 flex-1 text-launcher-body text-launcher-ink"
      >
        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-pre">
          {start}
        </span>
        {end && <span className="shrink-0 whitespace-pre">{end}</span>}
      </p>
      <button
        type="button"
        aria-label={`Remove ${row.name}`}
        title="Remove from Tray"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => act({ do: 'remove', ids: [row.id] })}
        className="flex size-launcher-icon-tile shrink-0 items-center justify-center rounded-launcher-button-css squircle text-launcher-soft opacity-0 group-hover:opacity-100 hover:bg-launcher-press focus-visible:opacity-100"
      >
        <X size={12} />
      </button>
    </div>
  );
}

/** The tray's rows, in a list that scrolls. */
export function TrayRows({
  rows,
  selectedId,
  onSelect,
}: {
  rows: EdgeTrayRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      role="list"
      aria-label="Tray"
      // As its window is given the keys, the page's first part that takes
      // them is focused: this list, and never the first row's Remove. Tab
      // goes on from it to the buttons.
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto outline-none"
    >
      {rows.map((row) => (
        <Row
          key={row.id}
          row={row}
          selected={row.id === selectedId}
          onSelect={() => onSelect(row.id)}
        />
      ))}
    </div>
  );
}

/**
 * Marks that files held over the tray can be let go of there: an edge, not a
 * fill, as a fill under every row would take from what each row's text is
 * read on. It is drawn a little inside the window's edge, so the window's
 * corner can't cut it, and in the space around the rows. It lies over the
 * tray, so nothing moves as it comes and goes, and the drag passes through.
 */
export const DropFrame = () => (
  <div
    aria-hidden
    className="pointer-events-none absolute inset-1 rounded-launcher-tray-drop-css squircle ring-2 ring-launcher-focus-strong ring-inset"
  />
);

export function EdgeTrayView() {
  const [tray, setTray] = useState<Tray | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** A drag carrying files is over it. */
  const [dropping, setDropping] = useState(false);

  useEffect(
    () =>
      window.launcher.onEdgeTray((view) => {
        setTray(view);
        if (!view) {
          setSelectedId(null);
          setDropping(false);
        }
      }),
    [],
  );

  /** The rows as last drawn; null while it is closed. */
  const drawn = useRef<EdgeTrayRow[] | null>(null);
  useEffect(() => {
    const added = tray && addedRow(drawn.current, tray.rows);
    drawn.current = tray?.rows ?? null;
    if (added) {
      document
        .getElementById(rowId(added))
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [tray]);

  const rows = tray?.rows ?? [];
  // The row selected, or else the first, as long as there is one.
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0] ?? null;

  if (!tray) return null;
  return (
    <div
      onDragEnter={(event) => {
        if (!hasFiles(event)) window.launcher.edgeTrayAct({ do: 'notFiles' });
      }}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(event) => {
        // Only on leaving the tray, not on going from one row to another.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDropping(false);
        }
      }}
      onDrop={(event) => {
        setDropping(false);
        if (!hasFiles(event)) return;
        event.preventDefault();
        window.launcher.edgeTrayDrop([...event.dataTransfer.files]);
      }}
      className="relative flex h-full flex-col p-2 motion-safe:animate-fade-in"
    >
      {rows.length === 0 ? (
        <p
          role="status"
          className="flex h-launcher-row items-center justify-center text-launcher-body text-launcher-soft"
        >
          Drop Files Here
        </p>
      ) : (
        <>
          <TrayRows
            rows={rows}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
          <div className="flex h-launcher-bar shrink-0 items-center justify-between px-3">
            <p role="status" className="text-launcher-small text-launcher-soft">
              {tray.note ?? countOf(rows.length)}
            </p>
            <button
              type="button"
              onClick={() => window.launcher.edgeTrayAct({ do: 'clear' })}
              className="h-launcher-tag rounded-launcher-button-css squircle px-2 text-launcher-small text-launcher-soft hover:bg-launcher-active hover:text-launcher-ink"
            >
              Clear Tray
            </button>
          </div>
        </>
      )}
      {dropping && <DropFrame />}
    </div>
  );
}
