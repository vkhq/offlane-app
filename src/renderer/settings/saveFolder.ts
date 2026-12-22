// SPDX-License-Identifier: GPL-3.0-or-later
// Preferences' Download Folder line, kept at the save folder in use. Main
// tells the folder as words, when its dialog answers and whenever the
// folder is changed, from here or from the Offlane Folder pane, and the
// line is set from those words there and then: asking for the settings
// again once the dialog had answered left the old folder showing if that
// answer was late or lost. Pure, so the tests load it.

/** Settings that say where results are saved, as words. */
type WithSaveFolder = { downloadDir: string };

/**
 * `settings` with the save folder told as `words`. Settings not yet loaded
 * stay so: they come with the folder in them. The same settings are handed
 * back where the folder is the one shown, so nothing is drawn again.
 */
export function withSaveFolder<T extends WithSaveFolder>(
  settings: T | null,
  words: string,
): T | null {
  if (settings === null || settings.downloadDir === words) return settings;
  return { ...settings, downloadDir: words };
}

/**
 * Asks for another save folder in macOS's dialog, and hands `show` the one
 * chosen, as words, as soon as the dialog answers. Nothing is shown when
 * the dialog was closed. Fails as the dialog's call failed.
 */
export async function chooseSaveFolder(
  choose: () => Promise<string | null>,
  show: (words: string) => void,
): Promise<void> {
  const words = await choose();
  if (words) show(words);
}
