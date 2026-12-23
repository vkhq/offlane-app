import { Fragment, useId } from 'react';

import { secondaryOf } from 'offlane-core/shared/launcher/commands';
import { holdsFile } from '../../shared/launcher/escape';
import { savesLinePlace } from '../../shared/launcher/heldSavesTo';
import {
  ADD_FILE,
  chosenCount,
  footerSaysChosen,
} from '../../shared/launcher/returnOnFile';
import { rowActionTitle } from '../../shared/launcher/rowAction';
import { isUndoneRow } from '../../shared/launcher/undoneRun';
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
  /** Which saying of the note it is (FooterNote.count): a new count draws
   *  it afresh, so VoiceOver reads it again in the same words. */
  toastCount?: number;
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
  /** Add Files is open: ↵ adds the file, or the files chosen, as ⇥ does,
   *  so ⇥ is not offered beside it under another name. */
  adding?: boolean;
  /** The terminal command the selected row stands for: shown at the left
   *  when there is nothing else to say there. */
  command?: string;
  /** Where the selected row's run will save its results (a held row's, or
   *  a tool picked first's for a file listed under it), as the core
   *  answered ("Saves to: Download Folder"); none while it isn't known, or
   *  for a row that saves nothing. The row itself shows it: here it is what
   *  the action of ↵ is described by, and drawn only with the ⌘K panel
   *  open. */
  savesTo?: string | null;
  /** What ↵ does with the run card's button that has the keys, if one
   *  has them: said in place of the selected row's actions. */
  card?: string;
  /** The ⌘K panel is open, over the rows: where the run will save is then
   *  said here, in the place of the hint for ⌘R. */
  panel?: boolean;
};

/** The short pulse of a note said afresh, only where motion is wanted. */
export const NOTE_PULSE = 'motion-safe:animate-launcher-note-pulse';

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
  count,
  whole = false,
  command,
  savesTo,
  savesToId,
  onRow = false,
}: {
  text: string | undefined;
  /** Which saying of the note it is: each count is a node of its own in
   *  the status region, so a note said again is announced again, and is
   *  seen to be, by a short pulse. */
  count?: number;
  whole?: boolean;
  command?: string;
  savesTo?: string | null;
  savesToId?: string;
  /** Whether the selected row says where its run will save, as it does
   *  but while the ⌘K panel lies over it. The line is then not drawn here,
   *  so it is never said in two places: ↵'s action is still read with it. */
  onRow?: boolean;
}) {
  const pill = savesTo && !onRow;
  // A counted note is an answer said afresh, as every answer to ⌘Z is: it
  // is a new node each time, so the pulse plays each time, though the words
  // are the same. Never with Reduce Motion.
  const pulse = count === undefined ? '' : NOTE_PULSE;
  return (
    <span className="flex min-w-0 items-end text-launcher-small text-launcher-soft">
      {/* The note gives way first: where a run will save keeps its whole
          width, and is cut only when the bar's left part can't hold it.
          Then the note has no room at all, and what is left of its pill is
          hidden, not drawn under the line's. */}
      <span role="status" className="flex min-w-0 overflow-hidden">
        {text &&
          (whole ? (
            // Why something can't be done: its end matters as much as its
            // start, so it wraps onto more lines in a small card rather
            // than being cut with "…".
            <span
              key={count}
              className={`flex min-h-launcher-bar min-w-0 items-center rounded-launcher-card-css squircle border border-launcher-line bg-launcher-menu px-3.5 py-2 ${pulse}`}
            >
              <span className="break-words whitespace-normal">{text}</span>
            </span>
          ) : (
            <span
              key={count}
              className={`flex h-launcher-bar min-w-0 items-center rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu px-3.5 ${pulse}`}
            >
              <span className="truncate">{text}</span>
            </span>
          ))}
      </span>
      {pill && (
        <span
          className={`flex h-launcher-bar max-w-full shrink-0 items-center rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu px-3.5 ${text ? 'ml-1.5' : ''}`}
        >
          <span
            id={savesToId}
            title={savesTo}
            className="truncate launcher-saves-to"
          >
            {savesTo}
          </span>
        </span>
      )}
      {savesTo && !pill && (
        // Not drawn here, where the row says it: it is only the words ↵'s
        // action is described by.
        <span id={savesToId} hidden>
          {savesTo}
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
  toastCount,
  whole = false,
  frontApp,
  ticked = 0,
  details,
  forTool,
  repeat,
  enterTitle,
  adding = false,
  command,
  savesTo,
  card,
  panel = false,
}: FooterProps) {
  const savesToId = useId();
  const enterId = useId();
  const enterKeyId = useId();
  const action = item?.actions[0];
  // What ⌘↵ does, when the row has it.
  const second = item ? secondaryOf(item) : null;
  // A dial's row: ← and → move it.
  const dial = (item?.dial?.stops.length ?? 0) > 0;
  // A note drawn whole: it must never be cut, so nothing shares its side.
  const wholeNote = whole && toast !== null;
  // Only with the action it describes.
  const line = item && action ? savesTo : null;
  // Where the line is said (see savesLinePlace): on the selected row, so it
  // is left out here, but for the words that describe what ↵ does. Only
  // while the ⌘K panel lies over the rows is it drawn here.
  const place = savesLinePlace({ line, whole: wholeNote, panel });
  const onRow = place === 'row';
  // While the ⌘K panel lies over the rows the line is drawn here, and
  // takes the place of the hint for ⌘R, which has no room beside it.
  const hint = repeat && !(panel && place === 'footer') && `⌘R ${repeat}`;
  // Said at the left, after what is known of what is held.
  const said =
    toast ?? ([details, hint].filter(Boolean).join(' · ') || undefined);
  if (card) {
    // The keys are on a card's button: ↵ presses it, not the row's action.
    return (
      <div className={barPlace(wholeNote)}>
        <Said text={said} count={toastCount} whole={wholeNote} />
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          <span className="mr-1 max-w-60 truncate">{card}</span>
          <Kbd>↵</Kbd>
        </div>
      </div>
    );
  }
  if (!action && !said) return null;
  if (footerSaysChosen(ticked, adding)) {
    // Several chosen: ↵ and ⌘K are for one, so only ⇥ is offered. In Add
    // Files ↵ adds the files chosen, one too, whichever row is selected.
    return (
      <div className={barPlace(wholeNote)}>
        <Said text={said} count={toastCount} whole={wholeNote} />
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          <span className="mr-1">{chosenCount(ticked)}</span>
          {forTool || adding ? (
            <>
              <span className="mr-1 text-launcher-soft">
                · {forTool || ADD_FILE}
              </span>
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
        count={toastCount}
        whole={wholeNote}
        command={command}
        savesTo={line}
        savesToId={savesToId}
        onRow={onRow}
      />
      {item && action && forTool && holdsFile(item) ? (
        // A file for a tool picked first: ↵ does the tool, ⌘↵ adjusts.
        <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
          {/* Named and described as ↵ is for any other row (see below), so
              that where the tool's run will save is read with it. */}
          <span
            role="group"
            aria-labelledby={`${enterId} ${enterKeyId}`}
            aria-describedby={line ? savesToId : undefined}
            className="flex items-center gap-1"
          >
            <span id={enterId} className="mr-1 max-w-60 truncate">
              {forTool}
            </span>
            <Kbd id={enterKeyId}>↵</Kbd>
          </span>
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
          <div className="flex h-launcher-bar shrink-0 items-center gap-1 rounded-launcher-pill-css squircle border border-launcher-line bg-launcher-menu pr-2.5 pl-3.5 text-launcher-small font-medium text-launcher-ink">
            {/* What ↵ does is an element of its own, named by its words, so
                that where ↵'s run will save is read with it: a description
                on an element with no role is never exposed, and VoiceOver
                would not hear it, above all when the line isn't drawn. */}
            <span
              role="group"
              aria-labelledby={`${enterId} ${enterKeyId}`}
              aria-describedby={line ? savesToId : undefined}
              className="flex items-center gap-1"
            >
              <span id={enterId} className="mr-1 max-w-60 truncate">
                {action === 'paste-clip' && frontApp
                  ? `Paste into ${frontApp}`
                  : (enterTitle ?? footerTitle(action, item))}
              </span>
              <Kbd id={enterKeyId}>↵</Kbd>
            </span>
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
            {holdsFile(item) && !item.folder && !adding && (
              <>
                <span className="mr-1 ml-3 text-launcher-soft">Hold</span>
                <Kbd>⇥</Kbd>
              </>
            )}
            {/* A run's row undone has no ⌘K menu: only what ↵ does. */}
            {!isUndoneRow(item) && (
              <>
                <span className="mr-1 ml-3 text-launcher-soft">Actions</span>
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
              </>
            )}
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
export function Kbd({ children, id }: { children: string; id?: string }) {
  return (
    <kbd
      id={id}
      className="flex size-launcher-keycap items-center justify-center rounded-launcher-keycap-css squircle border border-launcher-line font-sans text-launcher-caption text-launcher-soft"
    >
      {children}
    </kbd>
  );
}
