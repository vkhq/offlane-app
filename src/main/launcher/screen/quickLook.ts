/** What quick_look.node exports (see native_modules beside this). */
interface QuickLook {
  /** 0: no preview on screen. 1: one is. 2: and it has the keyboard. */
  state(): number;
}

let native: QuickLook | null | undefined;

/**
 * Whether this app's Quick Look preview is on screen and has the keyboard,
 * which Electron doesn't tell; null if the native part doesn't load.
 */
export function quickLookState(): { open: boolean; keyboard: boolean } | null {
  if (process.platform !== 'darwin') return null;
  if (native === undefined) {
    try {
      // Required here, not imported, so it loads only on macOS.
      native = require('../native_modules/quick_look.node') as QuickLook;
    } catch (error) {
      console.warn('[launcher] Quick Look cannot be watched:', error);
      native = null;
    }
  }
  if (!native) return null;
  const state = native.state();
  return { open: state > 0, keyboard: state === 2 };
}
