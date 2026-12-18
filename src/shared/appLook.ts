// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's colours follow macOS's appearance, light or dark, as
// they change. Main reads it and tells the page, as the page can't always
// learn it from the browser (the app's native look stays light where the
// launcher's windows can't be given a look of their own). The page asks
// for the look as it loads, so its first frame is already right, even after
// a reload, and is told each change after that.
//
// No Electron, Node or React here: both sides load it.

/** The look the main window is drawn in. */
export type AppLook = 'light' | 'dark';

export const APP_LOOK_IPC = {
  /** main → page: the look the page is to be drawn in now. */
  changed: 'app-look',
  /** page → main, answered at once: the look now, asked as the page loads. */
  now: 'app-look-now',
} as const;

/** The argument a new main window is made with, naming its first look. */
const LOOK_ARG = '--offlane-look=';

/** The look as main sent it: one of the two names, exactly; else null. */
export function appLookOf(raw: unknown): AppLook | null {
  return raw === 'light' || raw === 'dark' ? raw : null;
}

/** The argument that gives a new window its first look. */
export function appLookArg(look: AppLook): string {
  return `${LOOK_ARG}${look}`;
}

/** The look a window was made with, from its arguments; null if none. */
export function appLookFromArgs(args: readonly string[]): AppLook | null {
  const given = args.findLast((arg) => arg.startsWith(LOOK_ARG));
  return given === undefined ? null : appLookOf(given.slice(LOOK_ARG.length));
}

/** The argument naming whether the window's own material, behind the
 *  sidebar, follows macOS too: it does once the app's native look follows
 *  macOS, and stays light where it can't. */
const MATERIAL_ARG = '--offlane-material=';

/** The argument that says whether a window's material follows macOS. */
export function materialArg(follows: boolean): string {
  return `${MATERIAL_ARG}${follows ? 'follows' : 'light'}`;
}

/** Whether a window was made with a material that follows macOS. */
export function materialFollowsFromArgs(args: readonly string[]): boolean {
  return args.includes(materialArg(true));
}

/** The look a page loads in: what main answers when asked, as it is now,
 *  else what its window was made with (main gone quiet, say), else light. */
export function lookAtLoad(
  askNow: () => unknown,
  args: readonly string[],
): AppLook {
  let answered: unknown = null;
  try {
    answered = askNow();
  } catch {
    // Main didn't answer: the window's own arguments say what they can.
  }
  return appLookOf(answered) ?? appLookFromArgs(args) ?? 'light';
}

/** The look as the preload keeps it: the page's listeners are told it when
 *  they listen and on each change. One that throws is reported, and every
 *  other is still told. */
export function lookRelay(first: AppLook, report: (error: unknown) => void) {
  let look = first;
  const listeners = new Set<(look: AppLook) => void>();
  const tell = (cb: (look: AppLook) => void) => {
    try {
      cb(look);
    } catch (error) {
      report(error);
    }
  };
  return {
    /** Main said the look is now `raw`: anything but a look is ignored. */
    set(raw: unknown): void {
      const next = appLookOf(raw);
      if (next === null || next === look) return;
      look = next;
      for (const listener of Array.from(listeners)) tell(listener);
    },
    /** Tells `cb` the look now and on every change; returns a way to stop. */
    subscribe(cb: (look: AppLook) => void): () => void {
      listeners.add(cb);
      tell(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

/** The main window's way to its look, as its preload offers it. */
export interface AppLookApi {
  /** Calls `cb` with the look now, and again on each change. Returns an
   *  unsubscribe. */
  onLook(cb: (look: AppLook) => void): () => void;
}
