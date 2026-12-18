import { Fragment, useId } from 'react';

import { secondaryOf } from 'offlane-core/shared/launcher/commands';
import { holdsFile } from '../../shared/launcher/escape';
import { rowActionTitle } from '../../shared/launcher/rowAction';
import { savesToShort } from '../../shared/savesTo';
import { heldToolOf } from 'offlane-core/shared/launcher/held';
import type {
  ActionId,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';
import type { GridKey } from 'offlane-core/shared/launcher/views';
import { toolLaunches } from './providers/tools';

/** What an action is called in the footer: a held row that runs says its
 *  tool's word ("Compress ↵  Adjust ⌘↵"), one that opens says so. A row's
 *  button, which accessibility presses, says its first action the same
 *  way. */
export function footerTitle(action: ActionId, item: LauncherItem): string {
  if (item.source === 'held' && action === 'do' && item.does === 'run') {
    return toolLaunches.get(heldToolOf(item.id) ?? '')?.action ?? 'Run';
  }
  return rowActionTitle(action, item);
}

type FooterProps = {
  /** The selected row's item, if any. */
  item: LauncherItem | undefined;
  /** A note of what an action did. */
  toast: string | null;
  /** The note is why something can't be done, whole: it wraps in a small
   *  card, taller than the bar, and is never cut short. */
  whole?: boolean;
  /** The app it was opened over: what is pasted goes there. */
  frontApp?: string | null;
  /** How many file rows are chosen together, to hold with ⇥. */
  ticked?: number;
  /** What is known of what is held: "1:42 · 248 MB", said when there is
   *  no note to say. */
  details?: string;
  /** For a tool picked first: what ↵ does with a file ("Compress"). */
  forTool?: string;
  /** What ⌘R does with what is held: "Repeat: Compress Video". */
  repeat?: string;
  /** What ↵ does instead of the row's first action (Settings ›
   *  Launcher's Return on a File). */
  enterTitle?: string;
  /** The terminal command the selected row stands for: shown at the left
   *  when there is nothing else to say there. */
  command?: string;
  /** Where the selected held row's run will save its results, as the core
   *  answered ("Saves to: Download Folder"); none while it isn't known, or
   *  for a row that saves nothing. */
  savesTo?: string | null;
  /** What ↵ does with the run card's button that has the keys, if one
   *  has them: said in place of the selected row's actions. */
  card?: string;
};

/** What is said at the left, over the list's end: on the bar's own ground,
 *  so the rows under it don't show through. With nothing to say, the
 *  terminal command the row stands for, as plain text that is never run;
 *  it is no news, so it isn't announced as the notes are. Where a held
 *  row's run will save is said beside the note, not announced either: it
 *  is read with ↵'s action, which names it in its description. A note
 *  drawn whole grows upwards from the bar's line, over the list's end, so
 *  what is beside it keeps to that line. */
function Said({
  text,
  whole = false,
  command,
  savesTo,
  savesToShown = savesTo,
  savesToId,
  noteFirst = false,
}: {
  text: string | undefined;
  whole?: boolean;
  command?: string;
  savesTo?: string | null;
  /** Where a run will save, as the bar shows it: shorter than `savesTo`
   *  where the note comes first, which is read whole all the same. */
  savesToShown?: string | null;
  savesToId?: string;
  /** Whether the note keeps its width before where a run will save, as
   *  for ⌘R's hint, whose tool must be read to know what repeats. */
  noteFirst?: boolean;
}) {
  const shortened =
    savesTo && savesToShown && savesToShown !== savesTo ? savesToShown : null;
  return (
    <span className="flex min-w-0 items-end text-launcher-small text-launcher-soft">
      {/* The note gives way first: where a run will save keeps its whole
          width, and is cut only when the bar's left part can't hold it.
          Then the note has no room at all, and what is left of its pill is
          hidden, not drawn under the line's. Where the note comes first,
          it is the other way about. */}
      <span
        role="status"
        className={`flex min-w-0 overflow-hidden ${noteFirst ? 'max-w-full shrink-0' : ''}`}
      >
        {text &&
          (whole ? (
            // Why something can't be done: its end matters as much as its
            // start, so it wraps onto more lines in a small card rather
            // than being cut with "…".
            <span className="flex min-h-launcher-bar min-w-0 items-center rounded-launcher-card-css squircle border border-launcher-line bg-launcher-menu px-3.5 py-2">
              <span className="break-words whitespace-normal">{text}</span>
            </span>
          ) : (
            <span className="flex h-launcher-bar min-w-0 items-center rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu px-3.5">
              <span className="truncate">{text}</span>
            </span>
          ))}
      </span>
      {savesTo && (
        <span
          className={`flex h-launcher-bar items-center rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu px-3.5 ${noteFirst ? 'min-w-0 overflow-hidden' : 'max-w-full shrink-0'} ${text ? 'ml-1.5' : ''}`}
        >
          {shortened ? (
            // Shown by its place alone, and read whole with ↵'s action.
            <>
              <span id={savesToId} className="sr-only">
                {savesTo}
              </span>
              <span
                aria-hidden="true"
                title={savesTo}
                className="truncate launcher-saves-to"
              >
                {shortened}
              </span>
            </>
          ) : (
            <span
              id={savesToId}
              title={savesTo}
              className="truncate launcher-saves-to"
            >
              {savesTo}
            </span>
          )}
        </span>
      )}
      {!text && !savesTo && command && (
        <span
          title={command}
          className="flex h-launcher-bar items-center rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu px-3.5"
        >
          <span className="sr-only">Terminal command: </span>
          <code className="truncate font-mono text-launcher-ink">
            {command}
          </code>
        </span>
      )}
    </span>
  );
}

/**
 * Where the bar is drawn: over the list's end, which keeps clear the bar's
 * own height. A note drawn whole is taller than that, and would cover the
 * list's last rows: the bar then takes its place in the panel's column, as
 * far up over the list's end as before, so the list ends that much higher
 * and its selected row is placed above the card.
 */
export const barPlace = (whole: boolean): string =>
  `${whole ? 'relative -mt-launcher-footer shrink-0' : 'absolute inset-x-0 bottom-0'} flex items-end justify-between gap-3 px-2 pb-2`;

/** The bar over the end of a list: a note of what an action did, at the
 *  left; what ↵ and ⌘↵ do with the selected item, and the ⌘K panel, at the
 *  right. */
export function Footer({
  item,
  toast,
  whole = false,
  frontApp,
  ticked = 0,
  details,
  forTool,
  repeat,
  enterTitle,
  command,
  savesTo,
  card,
}: FooterProps) {
  const savesToId = useId();
  // Said at the left, after what is known of what is held.
  const said =
    toast ??
    ([details, repeat && `⌘R ${repeat}`].filter(Boolean).join(' · ') ||
      undefined);
  const action = item?.actions[0];
  // What ⌘↵ does, when the row has it.
  const second = item ? secondaryOf(item) : null;
  // A dial's row: ← and → move it.
  const dial = (item?.dial?.stops.length ?? 0) > 0;
  // A note drawn whole: it must never be cut, so nothing shares its side.
  const wholeNote = whole && toast !== null;
  // Only with the action it describes, and while no note is drawn whole:
  // the line keeps its width, and would leave the note none.
  const line = item && action && !wholeNote ? savesTo : null;
  // ⌘R's hint names the tool that repeats: it keeps its width, and where a
  // run will save gives way, said by its place alone.
  const repeatFirst = toast === null && !!repeat && !!line;
  if (card) {
    // The keys are on a card's button: ↵ presses it, not the row's action.
    return (
      <div className={barPlace(wholeNote)}>
        <Said text={said} whole={wholeNote} />
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          <span className="mr-1 max-w-60 truncate">{card}</span>
          <Kbd>↵</Kbd>
        </div>
      </div>
    );
  }
  if (!action && !said) return null;
  if (ticked > 1) {
    // Several chosen: ↵ and ⌘K are for one, so only ⇥ is offered.
    return (
      <div className={barPlace(wholeNote)}>
        <Said text={said} whole={wholeNote} />
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          <span className="mr-1">{ticked} files</span>
          {forTool ? (
            <>
              <span className="mr-1 text-launcher-soft">· {forTool}</span>
              <Kbd>↵</Kbd>
            </>
          ) : (
            <>
              <span className="mr-1 text-launcher-soft">· Hold</span>
              <Kbd>⇥</Kbd>
            </>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className={barPlace(wholeNote)}>
      <Said
        text={said}
        whole={wholeNote}
        command={command}
        savesTo={line}
        savesToShown={line && repeatFirst ? savesToShort(line) : line}
        savesToId={savesToId}
        noteFirst={repeatFirst}
      />
      {item && action && forTool && holdsFile(item) ? (
        // A file for a tool picked first: ↵ does the tool, ⌘↵ adjusts.
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          <span className="mr-1 max-w-60 truncate">{forTool}</span>
          <Kbd>↵</Kbd>
          <span className="mr-1 ml-3 text-launcher-soft">Adjust</span>
          <Kbd>⌘</Kbd>
          <Kbd>↵</Kbd>
          <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </div>
      ) : (
        item &&
        action && (
          <div
            // Where ↵'s run will save is read with what ↵ does.
            aria-describedby={line ? savesToId : undefined}
            className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink"
          >
            <span className="mr-1 max-w-60 truncate">
              {action === 'paste-clip' && frontApp
                ? `Paste into ${frontApp}`
                : (enterTitle ?? footerTitle(action, item))}
            </span>
            <Kbd>↵</Kbd>
            {second && (
              <>
                <span className="mr-1 ml-3 max-w-44 truncate text-launcher-soft">
                  {footerTitle(second, item)}
                </span>
                <Kbd>⌘</Kbd>
                <Kbd>↵</Kbd>
              </>
            )}
            {dial && (
              <>
                <span className="mr-1 ml-3 text-launcher-soft">Adjust</span>
                <Kbd>←</Kbd>
                <Kbd>→</Kbd>
              </>
            )}
            {holdsFile(item) && !item.folder && (
              <>
                <span className="mr-1 ml-3 text-launcher-soft">Hold</span>
                <Kbd>⇥</Kbd>
              </>
            )}
            <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </div>
        )
      )}
    </div>
  );
}

/**
 * The bar under a grid: a note of what an action did, or else the terminal
 * command the selected cell stands for, or its name, at the left; what the
 * cell's keys do to it, in the order they are given, and the ⌘K panel, at
 * the right.
 */
export function GridFooter({
  cell,
  keys,
  toast,
  command,
}: {
  /** The selected cell's name, if a cell is selected. */
  cell: string | undefined;
  keys: readonly GridKey[];
  toast: string | null;
  /** The terminal command the selected cell stands for: said in place of
   *  its name. */
  command?: string;
}) {
  const said = toast ?? (command ? undefined : cell);
  if (!said && !cell) return null;
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-2 pb-2">
      <Said text={said} command={command} />
      {cell && (
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          {keys.map(({ keys: symbols, label }, at) => (
            <Fragment key={symbols.join('')}>
              <span
                className={`mr-1 max-w-44 truncate ${at > 0 ? 'ml-3 text-launcher-soft' : ''}`}
              >
                {label}
              </span>
              {symbols.map((symbol) => (
                <Kbd key={symbol}>{symbol}</Kbd>
              ))}
            </Fragment>
          ))}
          <span
            className={`mr-1 text-launcher-soft ${keys.length > 0 ? 'ml-3' : ''}`}
          >
            Actions
          </span>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </div>
      )}
    </div>
  );
}

/** A key, as the footer shows it. */
export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="flex size-launcher-keycap items-center justify-center rounded-launcher-keycap-css squircle border border-launcher-line font-sans text-launcher-caption text-launcher-soft">
      {children}
    </kbd>
  );
}
