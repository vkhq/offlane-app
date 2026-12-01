import { useMemo, useRef } from 'react';

import type { FileKind } from '../../shared/fileKinds';
import { CALC_ANSWER_ID } from '../../shared/launcher/calc/types';
import { CLIP_LABELS, type ClipKind } from '../../shared/launcher/clipboard';
import { rowShortcut } from '../../shared/launcher/commandHold';
import type { CommandId } from '../../shared/launcher/commands';
import { SEARCH_FILES_ID } from '../../shared/launcher/fallbacks';
import { dragsOut } from '../../shared/launcher/escape';
import { FINDER_REFUSED_ID } from '../../shared/launcher/finder';
import {
  type HeldFileAction,
  heldAgainOf,
  heldFileOf,
  heldInsideOf,
  heldToolOf,
} from '../../shared/launcher/held';
import { PASTE_COPIED_ID } from '../../shared/launcher/pasteRow';
import { AUTOMATION_REFUSED_ID } from '../../shared/launcher/systemCommands';
import { isQuicklinkIcon } from '../../shared/launcher/quicklinkIcons';
import {
  ariaSelected,
  tickable,
  type Ticks,
} from '../../shared/launcher/multiSelect';
import type { LauncherItem } from '../../shared/launcher/types';
import { COPIED_LINK_ID } from '../../shared/launcher/urls';
import {
  type AppIcon,
  Calculator,
  Check,
  CircleAlert,
  CircleArrowDown,
  Clock,
  File,
  FileImage,
  FilePdf,
  Files,
  Film,
  Folder,
  FolderOpen,
  Globe,
  Image,
  Info,
  Link2,
  Maximize2,
  Music,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquareTerminal,
  TextQuote,
  Type,
} from '../components/icons';
import { commandIcons } from './providers/commands';
import { toolEntries } from './providers/tools';
import { useIcons } from './useIcons';
import { quicklinkIcons } from './views/form/parts';

/** The id of a result's row, for the input's aria-activedescendant. */
export const resultId = (index: number) => `launcher-result-${index}`;

export const RESULTS_ID = 'launcher-results';

/**
 * Each group's tile colour behind its tools' icons, so tools read as apps
 * do in a launcher, and a group is known at a glance. Whole class names, so
 * Tailwind finds them.
 */
const tileColor: Record<string, string> = {
  video: 'bg-rose-500',
  audio: 'bg-amber-500',
  images: 'bg-emerald-500',
  pdf: 'bg-red-600',
  text: 'bg-sky-500',
  files: 'bg-violet-500',
};

/** A file's icon, by its kind. */
export const fileIcons: Record<FileKind, AppIcon> = {
  video: Film,
  audio: Music,
  image: FileImage,
  pdf: FilePdf,
  file: File,
};

/** A file's row, or an output's: its name counts more than its folder,
 *  which gives way to it. */
const isFile = (item: LauncherItem) =>
  item.source === 'file' || item.source === 'output';

/** A row's icon and the colour of the tile behind it: a tool's group
 *  colour, or grey for Offlane's own commands and for files. */
function lookOf(item: LauncherItem): { Icon?: AppIcon; tile: string } {
  if (item.source === 'command') {
    return {
      Icon: commandIcons[item.id as CommandId],
      tile: 'bg-neutral-500',
    };
  }
  if (item.source === 'quicklink' || item.source === 'library') {
    const Icon = isQuicklinkIcon(item.symbol)
      ? quicklinkIcons[item.symbol]
      : Link2;
    return { Icon, tile: 'bg-indigo-500' };
  }
  if (item.source === 'timer' || item.source === 'new-timer') {
    return { Icon: Clock, tile: 'bg-orange-500' };
  }
  if (item.source === 'calc') {
    return { Icon: Calculator, tile: 'bg-orange-500' };
  }
  if (item.source === 'clip') {
    return { Icon: clipIcons[item.clip ?? 'text'], tile: 'bg-teal-500' };
  }
  if (item.source === 'snippet') {
    return { Icon: TextQuote, tile: 'bg-violet-500' };
  }
  if (item.source === 'script') {
    const Icon = isQuicklinkIcon(item.symbol)
      ? quicklinkIcons[item.symbol]
      : SquareTerminal;
    return { Icon, tile: 'bg-emerald-600' };
  }
  if (item.id === COPIED_LINK_ID) {
    return { Icon: CircleArrowDown, tile: tileColor.video };
  }
  if (item.id === PASTE_COPIED_ID) {
    return { Icon: Files, tile: 'bg-teal-500' };
  }
  if (item.id === AUTOMATION_REFUSED_ID) {
    return { Icon: SlidersHorizontal, tile: 'bg-neutral-500' };
  }
  if (item.id === FINDER_REFUSED_ID) {
    return { Icon: Folder, tile: 'bg-neutral-500' };
  }
  if (item.source === 'setting') {
    return { Icon: SlidersHorizontal, tile: 'bg-neutral-500' };
  }
  if (item.id === SEARCH_FILES_ID) {
    return { Icon: FolderOpen, tile: 'bg-sky-500' };
  }
  if (item.source === 'fallback') {
    return {
      Icon: item.id === 'fallback:define' ? Search : Globe,
      tile: 'bg-neutral-500',
    };
  }
  // A first-run hint: quiet.
  if (item.source === 'hint') return { Icon: Info, tile: 'bg-white/15' };
  // A run that ended lately: how it ended.
  if (item.source === 'run') {
    return {
      Icon:
        item.actions.includes('change-settings') &&
        !item.actions.includes('reveal')
          ? CircleAlert
          : Check,
      tile: 'bg-white/15',
    };
  }
  if (isFile(item)) {
    return {
      Icon: item.folder ? Folder : fileIcons[item.kind ?? 'file'],
      tile: 'bg-white/15',
    };
  }
  const file = item.source === 'held' ? heldFileOf(item.id) : null;
  if (file) return { Icon: heldFileIcons[file], tile: 'bg-neutral-500' };
  // Two runs done again, one after the other.
  if (item.source === 'held' && heldAgainOf(item.id)) {
    return { Icon: RefreshCw, tile: 'bg-neutral-500' };
  }
  // What is inside a folder held: as a file of that kind, or a folder.
  const inside = item.source === 'held' ? heldInsideOf(item.id) : null;
  if (inside) {
    return {
      Icon: inside === 'all' ? FolderOpen : fileIcons[inside],
      tile: 'bg-white/15',
    };
  }
  // A tool, or one offered for what is held.
  const toolId = item.source === 'held' ? heldToolOf(item.id) : null;
  return toolLook(toolId ?? item.id.replace(/^tool:/, ''));
}

/** The icons of the rows that do something to held files. */
const heldFileIcons: Record<HeldFileAction, AppIcon> = {
  open: File,
  reveal: FolderOpen,
  'quick-look': Maximize2,
  'copy-file': Files,
  'copy-path': Link2,
  privacy: SlidersHorizontal,
  'open-link': Globe,
  'copy-link': Link2,
};

/** A tool's icon and its group's tile colour, by its id: as its row has
 *  them, and the ⌘K panel's actions that open it. */
export function toolLook(toolId: string): { Icon?: AppIcon; tile: string } {
  const entry = toolEntries.get(`tool:${toolId}`);
  return {
    Icon: entry?.manifest.icon,
    tile: (entry && tileColor[entry.group]) ?? 'bg-white/20',
  };
}

/** What a row's item is, shown at its right edge. */
const kindLabel: Record<LauncherItem['source'], string> = {
  tool: 'Tool',
  command: 'Command',
  app: 'Application',
  file: 'File',
  output: 'Output',
  setting: 'System Setting',
  fallback: 'Quicklink',
  context: '',
  calc: 'Calculation',
  quicklink: 'Quicklink',
  library: 'Quicklink',
  timer: 'Timer',
  'new-timer': 'Timer',
  clip: 'Text',
  snippet: 'Snippet',
  script: 'Script',
  held: 'Tool',
  run: 'Result',
  hint: 'Tip',
};

/** A copy's icon, by its kind; a picture and a colour show themselves. */
const clipIcons: Record<ClipKind, AppIcon> = {
  text: Type,
  link: Link2,
  colour: Type,
  image: Image,
};

/** A copied picture's thumbnail, or a colour's swatch, in a row's tile. */
export function ClipSample({
  item,
  className,
}: {
  item: LauncherItem;
  className: string;
}) {
  const { image, colour } = item.detail ?? {};
  if (image) {
    return (
      <img
        src={image}
        alt=""
        draggable={false}
        className={`${className} object-cover`}
      />
    );
  }
  if (!colour) return null;
  // As SVG's fill: the colour is the copy's own, checked in main.
  return (
    <svg viewBox="0 0 1 1" aria-hidden className={className}>
      <rect width="1" height="1" fill={colour} />
    </svg>
  );
}

/** The alias a row goes by: one the person gave it, or its own (a
 *  snippet's keyword). */
const aliasOf = (
  item: LauncherItem,
  aliases: Readonly<Record<string, string>> | undefined,
) => aliases?.[item.id] ?? item.alias;

function labelOf(item: LauncherItem): string {
  if (item.source === 'clip') return CLIP_LABELS[item.clip ?? 'text'];
  if (item.folder) return 'Folder';
  if (item.id === COPIED_LINK_ID) return 'Copied Link';
  if (item.id === SEARCH_FILES_ID) return 'Command';
  if (item.source === 'held') {
    const file = heldFileOf(item.id);
    if (file) return file.endsWith('-link') ? 'Link' : 'File';
    if (heldInsideOf(item.id)) return 'Folder';
    if (heldAgainOf(item.id)) return 'Run';
    // In words, not colour alone: what ↵ does with it.
    if (item.does) return item.does === 'run' ? 'Run' : 'Opens';
  }
  if (item.id === PASTE_COPIED_ID) return 'Clipboard';
  // In words, not colour alone: whether it worked.
  if (item.source === 'run') {
    return item.actions.includes('reveal') ? 'Result' : 'Failed';
  }
  return kindLabel[item.source];
}

/** A group of rows under a heading; one with no rows isn't shown. */
export interface ResultSection {
  heading: string;
  items: LauncherItem[];
}

type ResultListProps = {
  sections: ResultSection[];
  /** Which row, counted across all sections. */
  selected: number;
  onSelect: (index: number) => void;
  /** The short names the person gave items, by id. */
  aliases?: Readonly<Record<string, string>>;
  /** Runs a row's item: clicking it, as ↵ does. */
  onRun: (item: LauncherItem) => void;
  /** ⌘1…⌘9 run the first nine rows here. */
  numbered?: boolean;
  /** They show those keys, in place of what kind each row is (⌘ held). */
  numbers?: boolean;
  /** File rows chosen together, each shown with a tick. */
  ticks?: Ticks;
  /** ⌘-click on a row: chooses it, or no longer. */
  onToggle?: (item: LauncherItem) => void;
};

/**
 * The rows under the search field, in sections under headings: 38px rows with the
 * tool's icon on its group's coloured tile, its name and group, and what
 * kind of item it is at the right.
 */
export function ResultList({
  sections,
  selected,
  aliases,
  onSelect,
  onRun,
  numbered = false,
  numbers = false,
  ticks,
  onToggle,
}: ResultListProps) {
  // Where the pointer last was. A row moving under a still pointer (as the
  // list changes while typing) must not take the selection: only a pointer
  // that really moves does.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const all = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  );
  const icons = useIcons(all);

  if (all.length === 0) return null;
  let first = 0;
  return (
    <div
      id={RESULTS_ID}
      role="listbox"
      aria-label="Results"
      aria-multiselectable={(ticks?.ids.length ?? 0) > 0 || undefined}
      className="px-2 pb-1"
    >
      {sections.map(({ heading, items }, place) => {
        if (items.length === 0) return null;
        const start = first;
        first += items.length;
        const headingId = `${RESULTS_ID}-heading-${place}`;
        return (
          <div key={heading} role="group" aria-labelledby={headingId}>
            <p
              id={headingId}
              className="flex h-8 items-end px-2 pb-1.5 text-[11px] font-medium text-launcher-soft"
            >
              {heading}
            </p>
            {items.map((item, offset) => {
              const index = start + offset;
              const active = index === selected;
              const { Icon, tile } = lookOf(item);
              const image = item.icon && icons.get(item.icon.key);
              // The answer to what is typed: large, what it answers small.
              const answer = item.id === CALC_ANSWER_ID;
              const shortcut = numbered ? rowShortcut(index) : null;
              const ticked = ticks?.ids.includes(item.id) ?? false;
              return (
                <div
                  key={item.id}
                  id={resultId(index)}
                  data-item={item.id}
                  role="option"
                  aria-selected={
                    ticks ? ariaSelected(item, active, ticks) : active
                  }
                  aria-keyshortcuts={
                    shortcut ? `Meta+${shortcut.slice(1)}` : undefined
                  }
                  // Keeps the arrow-key selection on screen.
                  ref={
                    active
                      ? (row) => row?.scrollIntoView({ block: 'nearest' })
                      : undefined
                  }
                  draggable={dragsOut(item) || undefined}
                  onDragStart={(event) => {
                    if (!dragsOut(item)) return;
                    // A drag of the files themselves, which main begins.
                    event.preventDefault();
                    window.launcher.dragOut(item.id);
                  }}
                  onMouseMove={(event) => {
                    const { clientX: x, clientY: y } = event;
                    const last = pointer.current;
                    pointer.current = { x, y };
                    if (last && last.x === x && last.y === y) return;
                    if (!active) onSelect(index);
                  }}
                  onClick={(event) => {
                    // ⌘-click chooses a file, to hold several together.
                    if (event.metaKey && onToggle && tickable(item)) {
                      return onToggle(item);
                    }
                    // A double click isn't a second, deliberate one: not
                    // for what asks twice, nor a second run.
                    const once = item.confirm || item.does === 'run';
                    if (!(once && event.detail > 1)) onRun(item);
                  }}
                  aria-disabled={item.dimmed ? true : undefined}
                  aria-description={item.dimmed}
                  className={`flex ${answer ? 'h-14' : 'h-9.5'} items-center gap-3 rounded-[10px] px-2 text-[13px] font-medium ${
                    active ? 'bg-launcher-active' : ''
                  } ${item.dimmed ? 'opacity-40' : ''}`}
                >
                  {item.icon ? (
                    // An app's own icon, drawn as it is (it has its own shape);
                    // an empty square of the same size until it comes. Bigger
                    // than a tile, as app icons have a clear margin all round.
                    <span className="-m-0.5 size-6.5 shrink-0">
                      {image && (
                        <img
                          src={image}
                          alt=""
                          draggable={false}
                          className="size-full"
                        />
                      )}
                    </span>
                  ) : item.detail?.image || item.detail?.colour ? (
                    <ClipSample
                      item={item}
                      className="size-5.5 shrink-0 overflow-hidden rounded-md border border-launcher-line"
                    />
                  ) : (
                    // A file chosen with others shows a tick in its tile.
                    <span
                      className={`flex size-5.5 shrink-0 items-center justify-center rounded-md ${ticked ? 'bg-brand' : tile}`}
                    >
                      {ticked ? (
                        <Check size={14} className="text-white" />
                      ) : (
                        Icon && <Icon size={14} className="text-white" />
                      )}
                    </span>
                  )}
                  <span
                    className={`truncate text-white ${answer ? 'text-[22px]' : ''} ${isFile(item) || item.source === 'calc' ? 'max-w-[70%] shrink-0' : ''}`}
                  >
                    {item.title}
                  </span>
                  {item.subtitle && (
                    <span
                      className={`text-launcher-soft ${isFile(item) || item.source === 'calc' ? 'min-w-0 truncate' : 'shrink-0'}`}
                    >
                      {item.subtitle}
                    </span>
                  )}
                  {aliasOf(item, aliases) &&
                    aliasOf(item, aliases) !== item.title && (
                      <span className="shrink-0 rounded-[5px] border border-launcher-line px-1.5 text-[11px] text-launcher-soft">
                        {aliasOf(item, aliases)}
                      </span>
                    )}
                  {/* The kind, or with ⌘ held its key, in one cell, as wide as
                      the wider, so the row never moves. */}
                  <span className="ml-auto grid shrink-0 pl-3 text-launcher-soft">
                    <span
                      className={`col-start-1 row-start-1 ${numbers && shortcut ? 'invisible' : ''}`}
                    >
                      {labelOf(item)}
                    </span>
                    {numbers && shortcut && (
                      <kbd
                        aria-hidden
                        className="col-start-1 row-start-1 text-right font-sans"
                      >
                        {shortcut}
                      </kbd>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
