import { globalShortcut } from 'electron';

// The launcher's system-wide hotkey. Which ones are allowed, and how they
// are shown, is in offlane-core/shared/launcher/hotkey.ts.

/**
 * Registers a system-wide hotkey. `ok` is false when it couldn't be had:
 * another app holds it, or macOS refuses it. Electron fails silently there,
 * so the result must be checked. (Another copy of Offlane holding it isn't
 * caught: macOS gives it to whichever registered first, and says ok to
 * both.)
 */
export function registerHotkey(
  accelerator: string,
  onPress: () => void,
): { ok: boolean } {
  try {
    return { ok: globalShortcut.register(accelerator, onPress) };
  } catch (error) {
    // An accelerator Electron can't parse throws rather than returning false.
    console.error(`[launcher] hotkey ${accelerator} is not valid:`, error);
    return { ok: false };
  }
}

/** Lets go of one hotkey (a changed or turned-off launcher's). */
export function unregisterHotkey(accelerator: string): void {
  try {
    globalShortcut.unregister(accelerator);
  } catch {
    // Never held, or not one Electron understands: nothing to let go of.
  }
}

/** Lets go of every hotkey the app holds, so other apps can have them. */
export function unregisterHotkeys(): void {
  globalShortcut.unregisterAll();
}

/** Stops every hotkey of the app firing (while a new one is recorded),
 *  or starts them again. */
export function setHotkeysSuspended(suspended: boolean): void {
  globalShortcut.setSuspended(suspended);
}
