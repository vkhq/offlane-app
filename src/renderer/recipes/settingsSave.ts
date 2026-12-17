// Where Settings › Launcher › Save Results puts every tool's results, as
// the Recipes page follows it to name a recipe's "where Settings says".
// The page may be drawn before main can answer for the launcher's
// settings (main starts the launcher after the window), and the setting
// may change while the page is open: so it is asked for again each time
// the core says the launcher's settings changed, and each time the person
// comes back to the page, and only the answer to the latest asking counts.
//
// No React here: the page passes in its ways to the settings, so tests
// drive this with fakes.

/** Where Settings saves results; null while that isn't known. */
export type SettingsSave = 'folder' | 'beside' | null;

export interface SettingsSaveSources {
  /** The launcher's settings; absent where there is no launcher. */
  get?: () => Promise<{ saveResults?: unknown }>;
  /** Told when the core says the launcher's settings changed. */
  onChanged?: (listener: () => void) => () => void;
  /** Told when the person comes back to the page, from Settings or from
   *  another window or app. */
  onBack: (listener: () => void) => () => void;
}

/** The setting as an answer gave it; null for anything else. */
export function settingsSaveOf(state: unknown): SettingsSave {
  const save =
    typeof state === 'object' && state !== null
      ? (state as { saveResults?: unknown }).saveResults
      : null;
  return save === 'folder' || save === 'beside' ? save : null;
}

/**
 * Follows where Settings saves results, telling `told` each answer: at
 * once, then whenever it may have changed. Where it can't be asked, it is
 * not known (null), and the page says only that Settings decides. Answers
 * what stops it; nothing is told after.
 */
export function followSettingsSave(
  sources: SettingsSaveSources,
  told: (save: SettingsSave) => void,
): () => void {
  let stopped = false;
  let asking = 0;
  const ask = () => {
    const { get } = sources;
    if (!get) {
      told(null);
      return;
    }
    asking += 1;
    const mine = asking;
    // An answer to an earlier asking that comes late says nothing.
    const tell = (save: SettingsSave) => {
      if (!stopped && mine === asking) told(save);
    };
    get().then(
      (state) => tell(settingsSaveOf(state)),
      () => tell(null),
    );
  };
  const stopChanged = sources.onChanged?.(ask);
  const stopBack = sources.onBack(ask);
  ask();
  return () => {
    stopped = true;
    stopChanged?.();
    stopBack();
  };
}
