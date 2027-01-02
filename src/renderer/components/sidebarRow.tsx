// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react';
import type { AppIcon } from './icons';

/** A sidebar row's band, before any shading. */
const plainRow =
  'app-no-drag flex h-8.5 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] text-ink';

/**
 * A sidebar row's look: a rounded band inset from the sidebar's edges. The
 * selected one, or the group whose panel is open, is shaded grey; others shade
 * lighter on hover. Shared by the rows in the sidebar's list and its foot, so
 * the two always look the same.
 */
export const navRow = (selected: boolean) =>
  `${plainRow} ${selected ? 'bg-ink/10' : 'hover:bg-ink/5'}`;

/**
 * The sidebar's scrolling list. It never moves its scroll by itself:
 * Chromium keeps a row in place as rows above it change, so a run moving
 * its tool to the top of Recents slid the list by a row under the person.
 * Rows that change stay where they are drawn instead. A row Tab scrolls to
 * keeps room for its focus ring from the edge.
 */
export const sidebarList =
  'no-scrollbar flex min-h-0 flex-1 scroll-py-1 flex-col overflow-y-auto px-2.5 pt-3 pb-4 [overflow-anchor:none]';

/** How far round the busy ring's arc reaches, as a share of the circle:
 *  the same as the tab bar's ring for work of unknown length. */
const BUSY_ARC = 0.27;
/** The busy ring's radius on the icons' 24-unit grid, inside their line. */
const BUSY_RADIUS = 9;
const busyRing = 2 * Math.PI * BUSY_RADIUS;

/**
 * A row's icon while it waits on something: a faint ring with a short arc
 * running round it, drawn like the tab bar's ring for work of unknown length
 * but at a row icon's size and weight, in the row's own text colour. It
 * holds still for those who ask for less motion. `size` is in points, for a
 * place whose text is smaller than a sidebar row's; it is a row icon's size
 * when not given.
 */
export function BusyRing({ size = 19 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      data-busy=""
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={1.75}
      className="shrink-0 -rotate-90 animate-spin [animation-duration:1.1s] motion-reduce:animate-none"
    >
      <circle cx="12" cy="12" r={BUSY_RADIUS} className="stroke-current/20" />
      <circle
        cx="12"
        cy="12"
        r={BUSY_RADIUS}
        strokeLinecap="round"
        strokeDasharray={`${BUSY_ARC * busyRing} ${busyRing}`}
        className="stroke-current"
      />
    </svg>
  );
}

/** A sidebar row: its icon, then its name. `lead` takes the icon's place,
 *  for a row that shows something else there for a while. */
export function NavItem({
  icon: Icon,
  label,
  lead,
}: {
  icon: AppIcon;
  label: string;
  lead?: ReactNode;
}) {
  return (
    <>
      {lead ?? <Icon size={19} strokeWidth={1.75} className="shrink-0" />}
      <span className="truncate">{label}</span>
    </>
  );
}
