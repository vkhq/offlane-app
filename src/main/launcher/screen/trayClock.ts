// The words beside the menu bar icon, kept as they change. No Electron
// import but its types, so unit tests drive it with a fake icon.
import type { Tray } from 'electron';

import { brand } from 'offlane-core/shared/brand';
import { SECOND } from 'offlane-core/shared/launcher/timers';
import type { WorkSessionLine } from 'offlane-core/shared/launcher/workSessions';

import { labelMenuBarItem } from './appearance';
import {
  TRAY_GUID,
  trayLabel,
  trayText,
  trayTitle,
  trayToolTip,
} from './trayMenu';

/** What of the menu bar icon is drawn here. */
export type ClockTray = Pick<Tray, 'isDestroyed' | 'setTitle' | 'setToolTip'>;

/** How long what couldn't be notified stays beside the icon. */
const SAY_MS = 60_000;

/** The time left of the timer that ends next, and of a work session under
 *  way, and the next event, beside the menu bar icon, and the red sign
 *  while every microphone is muted. */
export class TrayClock {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private said: { text: string; until: number } | null = null;
  /** The icon last named, and what it was named, so it is named again only
   *  when that changes, or when the icon is made again. */
  private labelled: { tray: ClockTray; label: string } | null = null;

  constructor(
    private readonly tray: () => ClockTray | null,
    /** When it ends; null for none. */
    private readonly ends: () => number | null,
    /** Whether every microphone is muted. */
    private readonly micsMuted: () => boolean,
    /** The work session under way, as the core last said it; null for
     *  none. */
    private readonly session: () => WorkSessionLine | null,
    /** The next event and its countdown, where that line is on; null for
     *  none. */
    private readonly agenda: () => string | null = () => null,
    /** Gives the icon, by its GUID, the name VoiceOver reads. */
    private readonly label: (
      guid: string,
      label: string,
    ) => boolean = labelMenuBarItem,
  ) {}

  /** Says something there for a while instead. */
  say(text: string): void {
    this.said = { text, until: Date.now() + SAY_MS };
    this.update();
  }

  /** Draws it, and again as each second passes while there is a
   *  countdown. */
  update(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const tray = this.tray();
    if (!tray || tray.isDestroyed()) return;
    const now = Date.now();
    if (this.said && this.said.until <= now) this.said = null;
    const timerEnds = this.ends();
    const session = this.session();
    const text = trayText(
      {
        said: this.said?.text ?? null,
        session,
        timerEnds,
        agenda: this.agenda(),
      },
      now,
    );
    const muted = this.micsMuted();
    tray.setTitle(trayTitle(text, muted), { fontType: 'monospacedDigit' });
    tray.setToolTip(trayToolTip(brand.productName, muted, session, now));
    const label = trayLabel(brand.productName, text, muted);
    if (this.labelled?.tray !== tray || this.labelled.label !== label) {
      this.labelled = { tray, label };
      this.label(TRAY_GUID, label);
    }
    if (this.said) {
      this.timer = setTimeout(() => this.update(), this.said.until - now);
      return;
    }
    // Just after the next second of whichever countdown turns first, so
    // none is skipped.
    const waits = [timerEnds, session?.until ?? null]
      .filter((end): end is number => end !== null)
      .map((end) => {
        const left = end - now;
        return left > 0 ? left % SECOND || SECOND : SECOND;
      });
    if (waits.length > 0) {
      this.timer = setTimeout(() => this.update(), Math.min(...waits) + 5);
    }
  }
}
