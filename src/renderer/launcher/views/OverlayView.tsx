import { useEffect, useRef, useState } from 'react';

import type {
  OverlayContent,
  OverlayView as Overlay,
} from '../../../shared/launcher/overlay';
import { Check, CircleAlert } from '../../components/icons';

type Hud = Extract<OverlayContent, { kind: 'hud' }>;
type List = Extract<OverlayContent, { kind: 'list' }>;

/** A note: what happened, with how far along it is under it. Said once,
 *  as it shows, for VoiceOver. */
function HudContent({ title, detail, tone, progress }: Hud) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full items-center motion-safe:animate-fade-in"
    >
      <div className="relative w-full overflow-hidden px-3 py-2">
        <div className="flex items-center gap-3">
          {tone === 'done' ? (
            <Check size={18} className="shrink-0 text-launcher-done" />
          ) : tone === 'warning' ? (
            <CircleAlert size={18} className="shrink-0 text-launcher-error" />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-launcher-body font-medium text-launcher-ink">
              {title}
            </p>
            {detail !== undefined && (
              <p className="truncate text-launcher-small text-launcher-soft">
                {detail}
              </p>
            )}
          </div>
        </div>
        {progress !== undefined && (
          <div
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="mt-1.5 h-1 overflow-hidden rounded-launcher-pill-css squircle bg-launcher-line"
          >
            <svg
              aria-hidden
              viewBox="0 0 100 1"
              preserveAspectRatio="none"
              className="h-full w-full text-launcher-ink"
            >
              <rect width={progress} height="1" fill="currentColor" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}

/** Rows to pick from, the selected one kept in sight. Where it takes
 *  clicks, one on a row says which. */
function ListContent({
  content: { items, selectedId },
  press,
}: {
  content: List;
  press: ((itemId: string) => void) | null;
}) {
  const selected = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);
  return (
    <div
      role="listbox"
      aria-activedescendant={
        selectedId === undefined ? undefined : `overlay-${selectedId}`
      }
      className="h-full overflow-y-auto p-2 motion-safe:animate-fade-in"
    >
      {items.map(({ id, title, detail }) => (
        <div
          key={id}
          id={`overlay-${id}`}
          ref={id === selectedId ? selected : undefined}
          role="option"
          aria-selected={id === selectedId}
          onClick={
            press
              ? (event) => {
                  event.stopPropagation();
                  press(id);
                }
              : undefined
          }
          className={`flex h-launcher-row items-center gap-3 rounded-launcher-row-css squircle px-3 ${id === selectedId ? 'bg-launcher-active' : ''}`}
        >
          <p className="min-w-0 flex-1 truncate text-launcher-body text-launcher-ink">
            {title}
          </p>
          {detail !== undefined && (
            <p className="shrink-0 truncate text-launcher-small text-launcher-soft">
              {detail}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * An overlay, in a window of its own away from the panel: a note, the
 * outline of its frame, or a short list. It never has the keys; where it
 * takes clicks, a press is told to main, which decides what it means.
 */
export function OverlayView() {
  const [view, setView] = useState<Overlay | null>(null);
  useEffect(() => window.launcher.onOverlay(setView), []);
  if (!view) return null;
  const { content, clickThrough } = view;
  const press = clickThrough ? null : window.launcher.overlayPress;
  return (
    <div className="h-full" onClick={press ? () => press(null) : undefined}>
      {content.kind === 'hud' ? (
        <HudContent {...content} />
      ) : content.kind === 'list' ? (
        <ListContent content={content} press={press} />
      ) : (
        // Only an outline, of what is under it: nothing to read.
        <div
          aria-hidden
          className="h-full rounded-launcher-row-css squircle border-2 border-launcher-focus bg-launcher-active"
        />
      )}
    </div>
  );
}
