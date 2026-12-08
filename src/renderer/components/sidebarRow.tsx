// SPDX-License-Identifier: GPL-3.0-or-later
import type { AppIcon } from './icons';

/**
 * A sidebar row's band, with no shading: a row that only shows something and
 * can't be pressed looks like the others but doesn't answer the pointer.
 */
export const plainRow =
  'app-no-drag flex h-8.5 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

/**
 * A sidebar row's look: a rounded band inset from the sidebar's edges. The
 * selected one, or the group whose panel is open, is shaded grey; others shade
 * lighter on hover. Shared by the rows in the sidebar's list and its foot, so
 * the two always look the same.
 */
export const navRow = (selected: boolean) =>
  `${plainRow} ${selected ? 'bg-ink/10' : 'hover:bg-ink/5'}`;

/** A sidebar row: its icon, then its name. */
export function NavItem({
  icon: Icon,
  label,
}: {
  icon: AppIcon;
  label: string;
}) {
  return (
    <>
      <Icon size={19} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">{label}</span>
    </>
  );
}
