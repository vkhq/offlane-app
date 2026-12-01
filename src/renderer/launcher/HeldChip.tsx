import { type HeldState, shortLabel } from '../../shared/launcher/held';
import { X } from '../components/icons';
import { fileIcons } from './ResultList';

type HeldChipProps = {
  held: HeldState;
  /** Quick Look on the first file, or closes it. */
  onPreview: () => void;
  /** Lets go of everything held. */
  onRelease: () => void;
};

/**
 * What is held, in the search field before the cursor: an image as itself,
 * anything else by its kind's icon, its name or how many, and ✕. Clicking
 * it previews it. Neither button takes the keys from the search field, where
 * ⌘Y previews and ⌫ and Esc let go.
 */
export function HeldChip({ held, onPreview, onRelease }: HeldChipProps) {
  const Icon = fileIcons[held.kind];
  return (
    <span className="flex h-6.5 shrink-0 items-center rounded-md border border-launcher-line bg-launcher-bar text-[12px] font-medium text-white">
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Preview ${held.label}`}
        aria-keyshortcuts="Meta+Y"
        title={held.label}
        // The cursor stays in the search field.
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          onPreview();
        }}
        className="flex h-full items-center gap-1.5 rounded-l-md pr-1.5 pl-1 hover:bg-launcher-line"
      >
        {held.thumbnail ? (
          <img
            src={held.thumbnail}
            alt=""
            draggable={false}
            className="size-4.5 shrink-0 rounded-sm object-cover"
          />
        ) : (
          <Icon size={14} className="ml-0.5 shrink-0 text-launcher-soft" />
        )}
        {shortLabel(held.label)}
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Let Go of ${held.label}`}
        aria-keyshortcuts="Escape"
        title="Let Go"
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          onRelease();
        }}
        className="flex h-full items-center rounded-r-md px-1 text-launcher-soft hover:bg-launcher-line hover:text-white"
      >
        <X size={12} />
      </button>
    </span>
  );
}
