import { globalShortcut } from 'electron';

/**
 * The launcher's hotkey until the person picks another: ⌥Space.
 */
export const DEFAULT_HOTKEY = 'Alt+Space';

/**
 * Registers a system-wide hotkey. `ok` is false when it couldn't be had:
 * another app holds it, or macOS refuses it. Electron fails silently there,
 * so the result must be checked.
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

/** Lets go of every hotkey the app holds, so other apps can have them. */
export function unregisterHotkeys(): void {
  globalShortcut.unregisterAll();
}
