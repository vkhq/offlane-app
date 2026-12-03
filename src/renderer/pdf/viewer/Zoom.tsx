// What the Viewer puts in the Desk's bar: the switch for the column of
// thumbnails, the page field ("3 / 12"), and the zoom: smaller, a menu of
// fits and sizes that shows the size now, and larger.

import { useState } from 'react';

import { ZOOM_MIN, pageFromField, percent } from 'offlane-core/shared/pdf/view';
import { Minus, PanelLeft, Plus } from '../../components/icons';
import { SelectMenu } from '../../toolkit/SelectMenu';
import type { Viewer } from './usePages';

/** Everything the Viewer has in the bar, in its order. `labels` are the
 *  numbers under the pages, which the page field also takes. */
export function ViewerBar({
  viewer,
  labels,
}: {
  viewer: Viewer;
  labels: readonly string[];
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <StripSwitch viewer={viewer} />
      <PageField viewer={viewer} labels={labels} />
      <Zoom viewer={viewer} />
    </div>
  );
}

const barButton =
  'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:text-ink-faint/60 disabled:hover:bg-transparent';

/** Shows or hides the column of thumbnails. */
export function StripSwitch({ viewer }: { viewer: Viewer }) {
  const title = viewer.strip ? 'Hide Thumbnails' : 'Show Thumbnails';
  return (
    <button
      type="button"
      title={title}
      aria-label="Thumbnails"
      aria-pressed={viewer.strip}
      onClick={() => viewer.setStrip(!viewer.strip)}
      className={`${barButton} ${viewer.strip ? 'bg-ink/5 text-ink' : ''}`}
    >
      <PanelLeft size={15} />
    </button>
  );
}

/** The page the view is on, which can be typed over to go to another:
 *  its number, or the PDF's own label for it. */
export function PageField({
  viewer,
  labels,
}: {
  viewer: Viewer;
  labels: readonly string[];
}) {
  const { page, count } = viewer;
  // What is being typed; null while the field shows the page.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = labels[page] ?? String(page + 1);

  const go = () => {
    if (typed === null) return;
    const to = pageFromField(typed, labels);
    setTyped(null);
    if (to !== null) viewer.go(to);
  };

  return (
    <label className="flex shrink-0 items-center gap-1 text-[12px] text-ink-soft tabular-nums">
      <input
        type="text"
        inputMode="numeric"
        aria-label={`Page, of ${count}`}
        value={typed ?? shown}
        maxLength={32}
        size={Math.max(2, Math.min(6, (typed ?? shown).length))}
        disabled={count === 0}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => setTyped(null)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            go();
            event.currentTarget.select();
          } else if (event.key === 'Escape' && typed !== null) {
            event.preventDefault();
            event.stopPropagation();
            setTyped(null);
          }
        }}
        className="h-6 rounded-md bg-field px-1.5 text-center text-[12px] text-ink outline-none focus:ring-2 focus:ring-accent"
      />
      <span aria-hidden>/ {count}</span>
    </label>
  );
}

/** The choices in the zoom's menu. */
const choices: [string, string][] = [
  ['width', 'Fit Width'],
  ['page', 'Fit Page'],
  ['0.5', '50%'],
  ['0.75', '75%'],
  ['1', 'Actual Size'],
  ['1.25', '125%'],
  ['1.5', '150%'],
  ['2', '200%'],
  ['3', '300%'],
  ['4', '400%'],
];

/** Smaller, the size now (a menu of fits and sizes), and larger. */
export function Zoom({ viewer }: { viewer: Viewer }) {
  const { zoom, scale, most } = viewer;
  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        title="Zoom Out (−)"
        aria-label="Zoom Out"
        disabled={scale <= ZOOM_MIN}
        onClick={() => viewer.zoomBy(-1)}
        className={barButton}
      >
        <Minus size={14} />
      </button>
      <SelectMenu
        label="Zoom"
        hint={`Zoom: ${percent(scale)}`}
        value={typeof zoom === 'number' ? String(zoom) : zoom}
        choices={choices}
        align="end"
        onChange={(chosen) =>
          viewer.zoomTo(
            chosen === 'width' || chosen === 'page' ? chosen : Number(chosen),
          )
        }
        className="h-6.5 w-13 shrink-0 cursor-pointer rounded-md text-center text-[12px] font-medium text-ink tabular-nums hover:bg-ink/5"
      >
        {percent(scale)}
      </SelectMenu>
      <button
        type="button"
        title="Zoom In (+)"
        aria-label="Zoom In"
        disabled={scale >= most}
        onClick={() => viewer.zoomBy(1)}
        className={barButton}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
