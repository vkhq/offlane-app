import type { Tool } from '../tools';
import { type MenuRow, runnable } from './nextRuns';

/** What a row of a What's Next? list is called: a choice's line by its
 *  run's title ("Convert to MP3"), any other by its tool's name. */
export const rowTitle = ({ tool, run }: MenuRow<Tool>) =>
  run?.choice !== undefined ? run.title : tool.name;

/**
 * A line of a What's Next? list: a tool, by its icon and name, or one of
 * its choices under it; why its run is refused, or that it opens in a new
 * tab; and Run, where it can be run at once. A screen reader hears the row
 * by its title alone and its Run button as "Run Now", not the two run
 * together. Lit under the pointer, or by the arrow keys, which move it from
 * the search field above (`id` is how that field names it).
 */
export function NextRow({
  id,
  line,
  lit,
  inTab,
  onLight,
  onPick,
}: {
  id: string;
  line: MenuRow<Tool>;
  lit: boolean;
  /** It opens in a new tab rather than as a step. */
  inTab: boolean;
  onLight: () => void;
  /** Adds the tool's step; `now` starts it too. */
  onPick: (now: boolean) => void;
}) {
  const { tool, run } = line;
  const Icon = tool.icon;
  // A choice's line, under its tool's.
  const choice = run?.choice !== undefined;
  return (
    <div
      id={id}
      role="menuitem"
      tabIndex={-1}
      aria-label={rowTitle(line)}
      // What else the row shows, heard after its title.
      aria-description={
        run?.blocked ?? (!choice && inTab ? 'New Tab' : undefined)
      }
      data-lit={lit}
      aria-keyshortcuts={runnable(line) ? 'Meta+Enter' : undefined}
      onPointerMove={onLight}
      onClick={() => onPick(false)}
      className={`flex h-10 w-full cursor-default items-center gap-3 rounded-[12px] px-3 text-left text-[14px] ${
        lit ? 'bg-white/10' : ''
      } ${choice ? 'pl-10' : ''}`}
    >
      {!choice && <Icon size={16} className="shrink-0 text-white/85" />}
      <span className="min-w-0 flex-1 truncate">{rowTitle(line)}</span>
      {run?.blocked && (
        <span className="shrink-0 text-[12px] text-white/60">
          {run.blocked}
        </span>
      )}
      {!choice && inTab && (
        <span className="shrink-0 text-[12px] text-white/60">New Tab</span>
      )}
      {runnable(line) && (
        <button
          type="button"
          // Reached by ⌘↵ from the search field, so Tab doesn't stop on
          // every row's.
          tabIndex={-1}
          aria-label="Run Now"
          onClick={(event) => {
            event.stopPropagation();
            // A double click starts it once.
            if (event.detail <= 1) onPick(true);
          }}
          className="h-6 shrink-0 rounded-full px-2.5 text-[12px] font-medium text-white/70 ring-1 ring-white/15 ring-inset"
        >
          Run
        </button>
      )}
    </div>
  );
}
