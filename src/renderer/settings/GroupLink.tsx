import type { AppIcon } from '../components/icons';

// A group in Settings' list, as a search shows it: its own module, so the
// line naming the section a search found can be checked without drawing
// the whole of Settings.

/**
 * A group's row in Settings' list. Found by one of its sections, the row
 * names that section under the group's name, such as "Speak to Type" under
 * "Launcher", and is read out as both, "Launcher › Speak to Type", so a
 * person can tell which part of the group matched. The line under it
 * doesn't repeat the group's name, so in the narrow list the section's
 * own name isn't cut off.
 */
export function GroupLink({
  name,
  icon: Icon,
  label,
  heading,
  active,
  onChoose,
}: {
  name: string;
  icon: AppIcon;
  /** The group and the section a search found it by, read out and shown
   *  as the tooltip, if any. */
  label: string | null;
  /** That section's name alone, drawn under the group's. */
  heading: string | null;
  active: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      // Read as the group, then the section, as the two lines show them.
      aria-label={label ?? undefined}
      title={label ?? undefined}
      onClick={onChoose}
      className={`flex min-h-8 w-full items-center gap-3.5 rounded-lg px-2.5 text-left text-[14.5px] text-ink ${
        heading ? 'py-1.5' : ''
      } ${active ? 'bg-ink/8' : 'hover:bg-ink/4'}`}
    >
      <Icon size={17} className="shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{name}</span>
        {heading && (
          <span className="truncate text-[12px] leading-4 text-ink-soft">
            {heading}
          </span>
        )}
      </span>
    </button>
  );
}
