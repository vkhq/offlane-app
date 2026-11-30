import { useRef } from 'react';

import type { CommandId } from '../../shared/launcher/commands';
import type { LauncherItem } from '../../shared/launcher/types';
import type { AppIcon } from '../components/icons';
import { commandIcons } from './providers/commands';
import { toolEntries } from './providers/tools';
import { useIcons } from './useIcons';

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

/** A row's icon and the colour of the tile behind it: a tool's group
 *  colour, or grey for Offlane's own commands. */
function lookOf(item: LauncherItem): { Icon?: AppIcon; tile: string } {
  if (item.source === 'command') {
    return {
      Icon: commandIcons[item.id as CommandId],
      tile: 'bg-neutral-500',
    };
  }
  const entry = toolEntries.get(item.id);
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
};

type ResultListProps = {
  /** The heading over the rows: "Suggestions", "Tools"… */
  heading: string;
  items: LauncherItem[];
  selected: number;
  onSelect: (index: number) => void;
  /** Runs a row's item: clicking it, as ↵ does. */
  onRun: (item: LauncherItem) => void;
};

/**
 * The rows under the search field, under a heading: 38px rows with the
 * tool's icon on its group's coloured tile, its name and group, and what
 * kind of item it is at the right.
 */
export function ResultList({
  heading,
  items,
  selected,
  onSelect,
  onRun,
}: ResultListProps) {
  // Where the pointer last was. A row moving under a still pointer (as the
  // list changes while typing) must not take the selection: only a pointer
  // that really moves does.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const icons = useIcons(items);

  if (items.length === 0) return null;
  return (
    <div className="px-2 pb-1">
      <p
        id={`${RESULTS_ID}-heading`}
        className="flex h-8 items-end px-2 pb-1.5 text-[11px] font-medium text-launcher-soft"
      >
        {heading}
      </p>
      <div
        id={RESULTS_ID}
        role="listbox"
        aria-labelledby={`${RESULTS_ID}-heading`}
      >
        {items.map((item, index) => {
          const active = index === selected;
          const { Icon, tile } = lookOf(item);
          const image = item.icon && icons.get(item.icon.key);
          return (
            <div
              key={item.id}
              id={resultId(index)}
              role="option"
              aria-selected={active}
              // Keeps the arrow-key selection on screen.
              ref={
                active
                  ? (row) => row?.scrollIntoView({ block: 'nearest' })
                  : undefined
              }
              onMouseMove={(event) => {
                const { clientX: x, clientY: y } = event;
                const last = pointer.current;
                pointer.current = { x, y };
                if (last && last.x === x && last.y === y) return;
                if (!active) onSelect(index);
              }}
              onClick={() => onRun(item)}
              className={`flex h-9.5 items-center gap-3 rounded-[10px] px-2 text-[13px] font-medium ${
                active ? 'bg-launcher-active' : ''
              }`}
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
              ) : (
                <span
                  className={`flex size-5.5 shrink-0 items-center justify-center rounded-md ${tile}`}
                >
                  {Icon && <Icon size={14} className="text-white" />}
                </span>
              )}
              <span className="truncate text-white">{item.title}</span>
              {item.subtitle && (
                <span className="shrink-0 text-launcher-soft">
                  {item.subtitle}
                </span>
              )}
              <span className="ml-auto shrink-0 pl-3 text-launcher-soft">
                {kindLabel[item.source]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
