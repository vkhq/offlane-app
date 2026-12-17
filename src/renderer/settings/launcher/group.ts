import type { SearchSection } from '../search';

// Settings › Launcher as a search sees it: its own module, without the page,
// so what a search finds can be checked without drawing Settings.

/** The Settings group for the launcher. */
export const LAUNCHER_GROUP = 'launcher';

/** What a search finds Settings › Launcher by, at its top. */
export const LAUNCHER_KEYWORDS =
  'launcher hotkey shortcut menu bar icon open at login startup search anywhere reset learning ranking clipboard history copy paste permissions accessibility automation display excluded apps file search index full disk access folders look again delete index';

/** Names Save Results, for a link that opens Launcher there: the line by
 *  a Run button that says where its results will be saved. */
export const SAVE_RESULTS_SECTION = 'save-results';

/** Names Speak to Type's section, for a search that opens Launcher there. */
export const SPEAK_TO_TYPE_SECTION = 'speak-to-type';

/**
 * Speak to Type, found by its name, its switch, its key, microphone and
 * engine rows and the rest of its section, and by the words people use for
 * talking instead of typing.
 */
export const SPEAK_TO_TYPE_SEARCH: SearchSection = {
  id: SPEAK_TO_TYPE_SECTION,
  name: 'Speak to Type',
  words:
    'speak to type enable speak to type speech dictation dictate dictating voice type by voice talk key hold to talk microphone mic engine automatic whisper what writes the words words spoken play sounds keep history',
};
