import type { AppIcon } from '../components/icons';

// A group in Settings' list, as a search shows it: its own module, so the
// line naming the section a search found can be checked without drawing
// the whole of Settings.

/**
 * A group's row in Settings' list. Found by one of its sections, the row
 * names that section under the group's name, such as "Launcher › Speak to
 * Type", and is read out by that line, so a person can tell which part of
 * the group matched.
 */
export function GroupLink({
  name,
  icon: Icon,
  label,
  active,
  onChoose,
}: {
  name: string;
  icon: AppIcon;
  /** The line naming the section a search found the group by, if any. */
  label: string | null;
  active: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      // The line already names the group, so it alone is read out.
      aria-label={label ?? undefined}
      title={label ?? undefined}
      onClick={onChoose}
      className={`flex min-h-8 w-full items-center gap-3.5 rounded-lg px-2.5 text-left text-[14.5px] text-ink ${
        label ? 'py-1.5' : ''
      } ${active ? 'bg-ink/8' : 'hover:bg-ink/4'}`}
    >
      <Icon size={17} className="shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{name}</span>
        {label && (
          <span className="truncate text-[12px] leading-4 text-ink-soft">
            {label}
          </span>
        )}
      </span>
    </button>
  );
}
