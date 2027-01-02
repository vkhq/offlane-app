import type { BrowserWindow } from 'electron';

import type { QuitEvent } from '../../quitting';

/** What window_appearance.node exports (see native_modules beside this). */
export interface WindowAppearance {
  /** Takes a window's native handle; whether it was made dark. */
  setDark(handle: Buffer): boolean;
  /** Takes a window's native handle and its look, or `system` to follow
   *  the app's again; whether the window took it. A build from before this
   *  was added doesn't have it. */
  setAppearance?(handle: Buffer, look: WindowLook): boolean;
  /** Takes a window's native handle and a radius in points; whether its
   *  material was clipped to a continuous corner of that radius. A build
   *  from before this was added doesn't have it. */
  setCorner?(handle: Buffer, radius: number): boolean;
  /** Takes a panel's native handle; whether a click on it now leaves the
   *  app in front where it is. A build from before this was added doesn't
   *  have it. */
  keepInactive?(handle: Buffer): boolean;
  /** Takes the GUID a menu bar item was made with and the name VoiceOver
   *  is to read for it; whether the item was found and named. A build from
   *  before this was added doesn't have it. */
  labelStatusItem?(guid: string, label: string): boolean;
  /** The quit macOS is handing the app right now, and who sent it; null
   *  when there is none. A build from before this was added doesn't have
   *  it. */
  quitEvent?(): QuitEvent | null;
}

/** A window's own appearance: light, dark, or the app's (`system`). */
export type WindowLook = 'light' | 'dark' | 'system';

let loaded: WindowAppearance | null | undefined;

/** The native part, loaded once; null where it doesn't load. */
function windowAppearance(): WindowAppearance | null {
  if (process.platform !== 'darwin') return null;
  if (loaded === undefined) {
    try {
      // Required here, not imported, so it loads only on macOS.
      loaded =
        require('../native_modules/window_appearance.node') as WindowAppearance;
    } catch (error) {
      console.warn('[launcher] The panel’s native look didn’t load:', error);
      loaded = null;
    }
  }
  return loaded;
}

/**
 * Whether each window can be given an appearance of its own, light as well
 * as dark. Only then can the app's own appearance follow macOS: a launcher
 * window drawn in a light colour scheme is kept light by it. A build of the
 * native part from before this was added can only make a window dark, so
 * the app then stays light, as it was.
 */
export function canSetAppearance(
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  return typeof native?.setAppearance === 'function';
}

/**
 * Gives one window an appearance of its own, so its material, edge and
 * shadow are light or dark whatever macOS's is: the launcher's windows
 * follow the launcher's Appearance choice, not macOS. Where the native part
 * can only make a window dark, a light window is left to the app, which
 * then stays light (see canSetAppearance). Should the native part not load,
 * the window stays as the app is, still readable under the page's tint.
 */
export function setWindowAppearance(
  window: Pick<BrowserWindow, 'getNativeWindowHandle'>,
  look: Exclude<WindowLook, 'system'>,
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  if (!native) return false;
  try {
    if (canSetAppearance(native)) {
      if (native.setAppearance!(window.getNativeWindowHandle(), look)) {
        return true;
      }
    } else if (look === 'light') {
      return false;
    } else if (native.setDark(window.getNativeWindowHandle())) {
      return true;
    }
    console.warn(`[launcher] A window could not be made ${look}.`);
  } catch (error) {
    console.warn(`[launcher] A window could not be made ${look}:`, error);
  }
  return false;
}

/**
 * Whether a window's corners can be made continuous (see setCorner). A
 * window that will have them is made without the system's rounded corners;
 * one that can't keeps those, rather than having square ones.
 */
export function canRoundCorners(
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  return typeof native?.setCorner === 'function';
}

/**
 * Clips a window's material and content to a continuous corner of `radius`
 * points, and its shadow to match. Does nothing where the native part, or
 * this part of it, isn't there.
 */
export function setContinuousCorners(
  window: Pick<BrowserWindow, 'getNativeWindowHandle'>,
  radius: number,
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  if (!native || !canRoundCorners(native)) return false;
  try {
    if (native.setCorner?.(window.getNativeWindowHandle(), radius)) return true;
    console.warn('[launcher] The panel’s corners could not be rounded.');
  } catch (error) {
    console.warn('[launcher] The panel’s corners could not be rounded:', error);
  }
  return false;
}

/**
 * Lets a panel be clicked without bringing Offlane forward. A window of
 * the type `panel` should be, but Electron says so only after making the
 * window, which macOS doesn't act on: each click then made Offlane the app
 * in front, and its main window came over the person's own as the panel
 * went. The panel still takes the keys. Does nothing where the native
 * part, or this part of it, isn't there.
 */
export function keepInactive(
  window: Pick<BrowserWindow, 'getNativeWindowHandle'>,
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  if (typeof native?.keepInactive !== 'function') return false;
  try {
    if (native.keepInactive(window.getNativeWindowHandle())) return true;
    console.warn('[launcher] A click on a panel may bring Offlane forward.');
  } catch (error) {
    console.warn('[launcher] A panel couldn’t be kept inactive:', error);
  }
  return false;
}

/** The menu bar items the native part couldn't find, each told of once. */
const unlabelled = new Set<string>();

/** The most bytes of UTF-8 the native part takes for a name: it refuses a
 *  longer one, as if the item weren't there. */
const LABEL_MAX_BYTES = 1023;

/** `label`, cut at a whole character so it fits what the native part
 *  takes: a note beside the icon can be a long error. */
function fitLabel(label: string): string {
  if (Buffer.byteLength(label) <= LABEL_MAX_BYTES) return label;
  let fitted = '';
  let bytes = 0;
  for (const character of label) {
    bytes += Buffer.byteLength(character);
    if (bytes > LABEL_MAX_BYTES) break;
    fitted += character;
  }
  return fitted;
}

/**
 * Gives the menu bar item made with `guid` a name VoiceOver reads, as
 * Electron's Tray can't: it reads the tooltip as help only. Does nothing
 * where the native part, or this part of it, isn't there. An item the
 * native part couldn't find is told of once, by its GUID: its name may
 * hold what the person is doing, and a gauge's is given again each time it
 * changes.
 */
export function labelMenuBarItem(
  guid: string,
  label: string,
  native: WindowAppearance | null = windowAppearance(),
): boolean {
  if (typeof native?.labelStatusItem !== 'function') return false;
  if (guid === '' || label === '') return false;
  try {
    if (native.labelStatusItem(guid, fitLabel(label))) return true;
    if (!unlabelled.has(guid)) {
      unlabelled.add(guid);
      console.warn(
        `[launcher] The menu bar item ${guid} couldn’t be found to be named.`,
      );
    }
  } catch (error) {
    console.warn('[launcher] A menu bar item couldn’t be named:', error);
  }
  return false;
}

/**
 * The quit macOS is handing the app right now, for telling Quit in the
 * Dock's menu from other quits. Asked during Electron's `before-quit`, which
 * comes while the event is being handled; after it there is nothing to read.
 * Null where it can't be told: no such event, or the native part, or this
 * part of it, isn't there.
 */
export function quitEvent(
  native: WindowAppearance | null = windowAppearance(),
): QuitEvent | null {
  if (typeof native?.quitEvent !== 'function') return null;
  try {
    return native.quitEvent();
  } catch (error) {
    console.warn('[quit] Who asked the app to quit couldn’t be read:', error);
    return null;
  }
}
