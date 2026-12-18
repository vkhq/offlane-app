import type { ReactNode } from 'react';

import {
  QUICKLINK_ICONS,
  type QuicklinkIcon,
} from 'offlane-core/shared/launcher/quicklinkIcons';
import {
  type AppIcon,
  ArrowDownToLine,
  Calendar,
  Camera,
  Clock,
  File,
  Film,
  Folder,
  Gauge,
  Globe,
  Hash,
  House,
  Image,
  Languages,
  LayoutGrid,
  Link2,
  Lock,
  MapPin,
  MessageSquareText,
  Mic,
  Music,
  Play,
  Search,
  Sparkles,
  Tag,
} from '../../../components/icons';

/** A field's box; its border is red with something wrong. It has the focus
 *  ring either way, so the field with the keys can always be seen. A box
 *  with buttons inside it (`ownField`) shows the ring only while its own
 *  text area has the focus: a button in it shows a ring of its own, and two
 *  at once would not say which has the keys. */
export const boxClass = (invalid: boolean, ownField = false) => {
  if (ownField) {
    return `rounded-launcher-field-css squircle border bg-launcher-field ${
      invalid
        ? 'border-launcher-error has-[textarea:focus]:ring-1 has-[textarea:focus]:ring-launcher-focus'
        : 'border-launcher-line has-[textarea:focus]:border-launcher-focus-edge has-[textarea:focus]:ring-1 has-[textarea:focus]:ring-launcher-focus'
    }`;
  }
  return `rounded-launcher-field-css squircle border bg-launcher-field ${
    invalid
      ? 'border-launcher-error focus-within:ring-1 focus-within:ring-launcher-focus'
      : 'border-launcher-line focus-within:border-launcher-focus-edge focus-within:ring-1 focus-within:ring-launcher-focus'
  }`;
};

export const inputClass =
  'bg-transparent text-launcher-body text-launcher-ink caret-launcher-ink outline-none placeholder:text-launcher-faint';

/** How each icon a quicklink can have is drawn. */
export const quicklinkIcons: Record<QuicklinkIcon, AppIcon> = {
  link: Link2,
  globe: Globe,
  folder: Folder,
  file: File,
  search: Search,
  house: House,
  play: Play,
  film: Film,
  music: Music,
  image: Image,
  camera: Camera,
  mic: Mic,
  message: MessageSquareText,
  languages: Languages,
  'map-pin': MapPin,
  calendar: Calendar,
  clock: Clock,
  tag: Tag,
  hash: Hash,
  lock: Lock,
  download: ArrowDownToLine,
  gauge: Gauge,
  grid: LayoutGrid,
  sparkles: Sparkles,
};

/** One of them on its tile, as in a row. */
export function IconTile({ icon }: { icon: string }) {
  const known = QUICKLINK_ICONS.find(({ id }) => id === icon)?.id ?? 'link';
  const Icon = quicklinkIcons[known];
  return (
    <span className="flex size-launcher-icon-tile shrink-0 items-center justify-center rounded-launcher-icon-tile-css squircle bg-launcher-icon-tile">
      <Icon size={12} className="text-launcher-ink" />
    </span>
  );
}

/** An app's icon, or the space for one until it comes. */
export function AppPicture({ url, plain }: { url?: string; plain?: boolean }) {
  return (
    <span className="flex size-4.5 shrink-0 items-center justify-center">
      {url ? (
        <img src={url} alt="" draggable={false} className="size-full" />
      ) : (
        plain && <LayoutGrid size={14} className="text-launcher-soft" />
      )}
    </span>
  );
}

/** A small button inside a field's box. Its label is its name for
 *  VoiceOver and its tooltip, as it shows only an icon. Tab passes it by
 *  unless it is `tabbable`: one that has no key of its own, and that the
 *  form's words send the person to, is a stop of its own after the field. */
export function BoxButton({
  label,
  choosesFor,
  tabbable = false,
  onClick,
  children,
}: {
  label: string;
  /** The field it chooses a file for, so the form can find it. */
  choosesFor?: string;
  tabbable?: boolean;
  onClick: (button: HTMLButtonElement) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      tabIndex={tabbable ? undefined : -1}
      aria-label={label}
      title={label}
      data-chooses-for={choosesFor}
      // The field keeps its place for what is put in.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => onClick(event.currentTarget)}
      // Given the focus back once the panel it opened closes with nothing
      // chosen, it shows the ring the fields show.
      className="flex size-launcher-field-button items-center justify-center rounded-launcher-button-css squircle text-launcher-soft outline-none hover:bg-launcher-active hover:text-launcher-ink focus-visible:ring-1 focus-visible:ring-launcher-focus"
    >
      {children}
    </button>
  );
}
