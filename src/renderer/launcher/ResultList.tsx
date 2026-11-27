import { useRef } from 'react';

import type { LauncherItem } from '../../shared/launcher/types';
import { toolManifests } from './providers/tools';

/** The id of a result's row, for the input's aria-activedescendant. */
export const resultId = (index: number) => `launcher-result-${index}`;

export const RESULTS_ID = 'launcher-results';

type ResultListProps = {
  items: LauncherItem[];
  selected: number;
  onSelect: (index: number) => void;
  /** Runs a row's item: clicking it, as ↵ does. */
  onRun: (item: LauncherItem) => void;
};

/**
 * The results under the search row: 44px rows with the tool's icon, its
 * name and its group, styled as Quick Search's rows in the main window.
 */
export function ResultList({
  items,
  selected,
  onSelect,
  onRun,
}: ResultListProps) {
  // Where the pointer last was. A row moving under a still pointer (as the
  // list changes while typing) must not take the selection: only a pointer
  // that really moves does.
  const pointer = useRef<{ x: number; y: number } | null>(null);

  if (items.length === 0) return null;
  return (
    <div
      id={RESULTS_ID}
      role="listbox"
      aria-label="Results"
      className="border-t border-ink/10 px-2 py-1.5"
    >
      {items.map((item, index) => {
        const active = index === selected;
        const Icon = toolManifests.get(item.id)?.icon;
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
            className={`flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] ${
              active ? 'bg-ink/8' : ''
            }`}
          >
            {Icon && <Icon size={19} className="shrink-0 text-ink-soft" />}
            <span className="truncate">{item.title}</span>
            {item.subtitle && (
              <span className="shrink-0 text-[13px] text-ink-soft">
                {item.subtitle}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
