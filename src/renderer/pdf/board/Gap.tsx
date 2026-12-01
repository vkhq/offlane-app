// The spaces between pages on the Board. Each is a target of its own for
// the pointer: hovering one shows a + that offers to put a blank page or
// pages from a file there, or, where the tool splits, scissors that start
// a new part there. The line a drag or a drop from the Finder would land
// at is drawn here too.
//
// The targets are for the pointer only. What they do can also be done from
// the page's menu and the panel, which the keys reach.

import type { DropGap, GapTarget } from '../../../shared/pdf/drag';
import { GAP_WIDTH } from '../../../shared/pdf/drag';
import { Plus, Scissors } from '../../components/icons';

/** The line where carried pages or dropped files would go. */
export function InsertLine({ gap }: { gap: DropGap }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 w-0.5 -translate-x-1/2 rounded-full bg-brand"
      // Where the line goes is only known from the pointer.
      style={{ left: gap.x, top: gap.y - 4, height: gap.h + 8 }}
    />
  );
}

/** What a gap's target does: offers to insert, or adds and removes cuts. */
export type GapMode = 'insert' | 'cut';

export function Gaps({
  targets,
  mode,
  cuts,
  onInsert,
  onCut,
}: {
  targets: readonly GapTarget[];
  mode: GapMode;
  /** The pages a part starts at, for scissors to show where they are. */
  cuts: ReadonlySet<string>;
  onInsert: (before: string | null) => void;
  onCut: (before: string, on: boolean) => void;
}) {
  return (
    <>
      {targets.map((target) => {
        const { before } = target;
        const cut = before !== null && cuts.has(before);
        if (mode === 'cut' && before === null) return null;
        const title =
          mode === 'insert' ? 'Insert Pages' : cut ? 'Remove Cut' : 'Cut Here';
        return (
          <button
            key={target.id}
            type="button"
            tabIndex={-1}
            aria-hidden
            title={title}
            // The marquee starts from a press on the background; a press
            // here is the gap's own.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              // The keys stay with the list.
              event.preventDefault();
              event.currentTarget
                .closest<HTMLElement>('[role=listbox]')
                ?.focus({ preventScroll: true });
            }}
            onClick={(event) => {
              event.stopPropagation();
              if (mode === 'insert') onInsert(before);
              else if (before !== null) onCut(before, !cut);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            className="group/gap absolute flex -translate-x-1/2 cursor-pointer justify-center"
            // Where gaps go is measured from the pages' shapes.
            style={{
              left: target.x,
              top: target.y,
              width: GAP_WIDTH,
              height: target.h,
            }}
          >
            <span
              className={`h-full w-0.5 rounded-full ${
                cut
                  ? 'bg-brand'
                  : 'bg-ink-faint/60 opacity-0 group-hover/gap:opacity-100'
              }`}
            />
            <span
              className={`absolute top-1/2 grid size-4.5 -translate-y-1/2 place-items-center rounded-full text-white shadow-float ${
                cut
                  ? 'bg-brand'
                  : 'bg-ink-soft opacity-0 group-hover/gap:bg-brand group-hover/gap:opacity-100'
              }`}
            >
              {mode === 'insert' ? (
                <Plus size={11} strokeWidth={3} />
              ) : (
                <Scissors size={10} strokeWidth={2.5} />
              )}
            </span>
          </button>
        );
      })}
    </>
  );
}
