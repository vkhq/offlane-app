import { useEffect, useRef, useState } from 'react';

import { normalize } from '../../shared/launcher/normalize';
import type { ActionDescriptor, ActionId } from '../../shared/launcher/types';

type ActionPanelProps = {
  /** The selected item's name, as the panel's heading. */
  title: string;
  actions: ActionDescriptor[];
  /** The destructive action awaiting its second ↵. */
  confirming: ActionId | null;
  onRun: (action: ActionDescriptor) => void;
  /** Esc: closes this panel only; the launcher stays open. */
  onClose: () => void;
};

/**
 * The ⌘K panel: every action for the selected item, in a menu anchored over
 * the bottom right of the launcher, with its own filter. ↑/↓ choose, ↵
 * runs, Esc closes it and goes back to the list.
 */
export function ActionPanel({
  title,
  actions,
  confirming,
  onRun,
  onClose,
}: ActionPanelProps) {
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);
  // A file has an action for each tool that takes it: more than fit. The
  // result isn't returned: it is a promise, which React would take for the
  // effect's cleanup.
  useEffect(() => {
    document
      .getElementById(`launcher-action-${selected}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selected, filter]);

  const needle = normalize(filter);
  const shown = needle
    ? actions.filter((action) => normalize(action.title).includes(needle))
    : actions;

  return (
    <div
      role="dialog"
      aria-label={`Actions for ${title}`}
      className="absolute right-2 bottom-12 z-10 w-80 overflow-hidden rounded-xl border border-launcher-line bg-launcher-menu shadow-popup"
    >
      <p className="truncate px-3.5 pt-2.5 pb-1 text-[11px] font-medium text-launcher-soft">
        {title}
      </p>
      <div
        role="listbox"
        aria-label="Actions"
        className="max-h-60 overflow-y-auto overscroll-none px-1.5 pb-1.5"
      >
        {shown.map((action, index) => (
          <div
            key={`${action.id}:${action.toolId ?? ''}`}
            id={`launcher-action-${index}`}
            role="option"
            aria-selected={index === selected}
            // Only a pointer that really moves: not a list scrolled under it.
            onMouseMove={(event) => {
              if (event.movementX || event.movementY) setSelected(index);
            }}
            onClick={(event) => {
              // Nor is a double click a second, deliberate one.
              if (!(action.destructive && event.detail > 1)) onRun(action);
            }}
            className={`flex h-8.5 items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium ${
              action.destructive ? 'text-red-400' : 'text-white'
            } ${index === selected ? 'bg-launcher-active' : ''}`}
          >
            <span className="flex-1 truncate">
              {confirming === action.id
                ? `Press ↵ Again to ${action.title}`
                : action.title}
            </span>
            {action.shortcut && (
              <kbd className="font-sans text-[12px] text-launcher-soft">
                {action.shortcut}
              </kbd>
            )}
          </div>
        ))}
        {shown.length === 0 && (
          <p className="px-2.5 py-2 text-[12px] text-launcher-soft">
            No actions
          </p>
        )}
      </div>
      <input
        ref={inputRef}
        aria-label="Search actions"
        role="combobox"
        aria-expanded
        aria-activedescendant={
          shown.length > 0 ? `launcher-action-${selected}` : undefined
        }
        placeholder="Search for actions…"
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
          setSelected(0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const count = shown.length;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (count === 0) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setSelected((current) => (current + step + count) % count);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const action = shown[selected];
            // Held down, ↵ repeats: not a second press.
            if (action && !(action.destructive && event.repeat)) onRun(action);
          } else if (event.key === 'y' && event.metaKey) {
            event.preventDefault();
            const action = actions.find(({ id }) => id === 'quick-look');
            if (action) onRun(action);
          } else if (
            event.key === 'Escape' ||
            (event.key === 'k' && event.metaKey)
          ) {
            // Esc closes only this panel; ⌘K toggles it off, as it opened.
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        className="h-10 w-full border-t border-launcher-line bg-transparent px-3.5 text-[13px] text-white caret-white outline-none select-text placeholder:text-launcher-faint"
      />
    </div>
  );
}
