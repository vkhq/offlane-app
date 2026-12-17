import type { Tool } from '../tools';
import { type MenuRow, runnable } from './nextRuns';

/** What a row of a What's Next? list is called: a choice's line by its
 *  run's title ("Convert to MP3"), any other by its tool's name. */
export const rowTitle = ({ tool, run }: MenuRow<Tool>) =>
  run?.choice !== undefined ? run.title : tool.name;

/**
 * What a screen reader hears of a row after its title. A tool's own row
 * says what the tool does, its one-line description as the tool list shows
 * it, and that it opens in a new tab. A choice's row, one of several under
 * its tool, doesn't say the description again: it is the same for each, and
 * heard once on the tool's row is enough. Each says why its run is refused,
 * and that ⌘↵ runs it now, where it can be run. Undefined when there is
 * nothing.
 */
export function rowLine(line: MenuRow<Tool>, inTab: boolean) {
  const { tool, run } = line;
  const choice = run?.choice !== undefined;
  const rest = [
    run?.blocked ?? null,
    !choice && inTab ? 'New Tab' : null,
    runnable(line) ? 'Run Now: ⌘↵' : null,
  ].filter((part) => part !== null);
  if (choice) return rest.length > 0 ? rest.join(', ') : undefined;
  // A description ends with a full stop, left off when more of the line
  // follows so the line doesn't read "files., Run Now".
  const own =
    tool.description && rest.length > 0
      ? tool.description.replace(/\.$/, '')
      : tool.description;
  const said = own ? [own, ...rest] : rest;
  return said.length > 0 ? said.join(', ') : undefined;
}

/**
 * A line of a What's Next? list: a tool, by its icon and name, or one of
 * its choices under it; why its run is refused, or that it opens in a new
 * tab; and Run, where it can be run at once. To a screen reader it is an
 * option of the list the search field controls, named by its title alone,
 * the rest of its line its description (see rowLine); its Run button, also
 * ⌘↵ from the field, is the pointer's and is left out of it. Lit under the
 * pointer, or by the arrow keys, which move it from the search field above
 * (`id` is how that field names it).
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
      role="option"
      aria-selected={lit}
      aria-label={rowTitle(line)}
      // What else the row shows, heard after its title.
      aria-description={rowLine(line, inTab)}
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
          // The pointer's: from the keys, ⌘↵ in the search field does the
          // same, as the row's description says. Hidden from a screen
          // reader, so it isn't heard in the row's name, and kept out of
          // Tab's way.
          tabIndex={-1}
          aria-hidden
          title="Run Now"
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
