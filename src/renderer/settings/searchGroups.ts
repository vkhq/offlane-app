import type { StorageGroup } from 'offlane-core/shared/storage';
import type { TweakGroup } from 'offlane-core/shared/tweaks/types';
import { brand, officialBuild } from 'offlane-core/shared/brand';

import { changelog } from '../changelog';
import { LAUNCHER_SEARCH_GROUP } from './launcher/group';
import type { SearchGroup, SearchSection } from './search';

// Each Settings group as a search sees it, without its page: its name, and
// its words given to the sections that draw them, each named by the heading
// its page draws. The pages draw these headings from here, with their ids,
// so a section a search names is the one brought into view. Its own module
// so what a search finds can be checked without drawing Settings.

/** A section of the group `group`, drawn by the part named `needs` where it
 *  is given. */
const section = (
  group: string,
  id: string,
  name: string,
  words: string,
  needs?: keyof Window & string,
): SearchSection => ({ id: `${group}-${id}`, name, words, needs });

export const DOWNLOADS = section(
  'preferences',
  'downloads',
  'Downloads',
  'download folder simultaneous prefer compatible formats h.264 aac embed metadata title chapters use sign-ins from sign in cookies browser instagram login',
);
export const NETWORK = section(
  'preferences',
  'network',
  'Network',
  'proxy socks speed limit rate',
);
export const PREFERENCES_SEARCH: SearchGroup = {
  name: 'Preferences',
  sections: [DOWNLOADS, NETWORK],
};

export const FOLDER_PLACE = section(
  'folder',
  'folder',
  'Offlane Folder',
  'another mac copy move new mac where show in finder use this folder change',
);
export const FOLDER_SAVED = section(
  'folder',
  'saved',
  'What’s Saved',
  'readable locked private never saved clipboard history speak to type pictures copied size privacy',
);
/** The folder page's Results section, which holds where results are kept.
 *  It is drawn only once a folder is chosen, so a search finds it through
 *  the group's own words, and it is not listed among the group's sections. */
export const FOLDER_RESULTS = section(
  'folder',
  'results',
  'Results',
  'results save in keep results somewhere else',
);
export const FOLDER_SEARCH: SearchGroup = {
  name: 'Offlane Folder',
  // Password, Results and the folder's actions are drawn only once a
  // folder is chosen, so what they show finds the group at its top.
  words:
    'password unlock change password forgot password results save in offlane folder keep results somewhere else check folder health stop using old copy trash support data',
  sections: [FOLDER_PLACE, FOLDER_SAVED],
};

export const OFFLANE_ACCOUNT = section(
  'account',
  'account',
  'Offlane Account',
  'sign in sign up sign out log in create profile name email delete manage signed in',
);
export const ACCOUNT_SEARCH: SearchGroup = {
  name: 'Account',
  sections: [OFFLANE_ACCOUNT],
};

export const TOOLKITS = section(
  'toolkits',
  'toolkits',
  'Toolkits',
  'install update remove media engine ffmpeg ffprobe codecs gpl lgpl x264 x265 pdf ocr ai builds',
);
export const TOOLKITS_SEARCH: SearchGroup = {
  name: 'Toolkits',
  // Found on This Computer is drawn only once a program the person
  // installed is found, so what it shows finds Toolkits at its top.
  words:
    'found on this computer installed programs yt-dlp download video turn on enable look again choose find on its own',
  sections: [TOOLKITS],
};

export const ENGINES = section(
  'engines',
  'engines',
  'Engines',
  'download models macos apple intelligence whisper transcribe tesseract text recognition birefnet background mozilla translation translate qwen llama summarize languages remove update licences total on disk',
);
export const MAKE_NOTES = section(
  'engines',
  'make-notes',
  'Make Notes',
  'meeting notes from recordings summary decided to be done',
  'meetingNotes',
);
export const ENGINES_SEARCH: SearchGroup = {
  name: 'Engines',
  sections: [ENGINES, MAKE_NOTES],
};

export const CONNECTED_APPS = section(
  'connected-apps',
  'apps',
  'Connected Apps',
  'ai claude mcp agent assistant access key token grant revoke permissions folders',
);
export const RECENT_ACTIVITY = section(
  'connected-apps',
  'activity',
  'Recent Activity',
  'what ai apps did lately',
);
export const CONNECTED_APPS_SEARCH: SearchGroup = {
  name: 'Connected Apps',
  sections: [CONNECTED_APPS, RECENT_ACTIVITY],
};

export const BACKGROUND = section(
  'background',
  'part',
  'Background',
  'core running jobs quit stop restart memory process downloads connected apps toolkits and engines inside the app not reachable keeps working',
);
export const AT_LOGIN = section(
  'background',
  'login',
  'At Login',
  'start at login started',
);
export const BACKGROUND_SEARCH: SearchGroup = {
  name: 'Background',
  sections: [BACKGROUND, AT_LOGIN],
};

/** The id of a kind's section of Storage, as its page draws it. */
export const storageAnchor = (group: StorageGroup) =>
  `storage-${group.toLowerCase().replaceAll(' ', '-')}`;

const storageSection = (group: StorageGroup, words: string): SearchSection => ({
  id: storageAnchor(group),
  name: group,
  words,
});

export const ON_THIS_COMPUTER = section(
  'storage',
  'total',
  'On This Computer',
  'disk space data size where saved measure again',
);
export const ERASE_ALL = section(
  'storage',
  'erase',
  'Erase All App Data',
  'delete reset start afresh',
);
export const STORAGE_SEARCH: SearchGroup = {
  name: 'Storage',
  sections: [
    ON_THIS_COMPUTER,
    storageSection('Your Files', 'offlane folder saved files scripts'),
    storageSection(
      'App Data',
      'clipboard history snippets download list launcher saved signatures settings tool results toolkits unfinished downloads usage sharing privacy',
    ),
    storageSection(
      'Caches',
      'cache clear playback copies video lookups window cache window storage',
    ),
    storageSection(
      'Electron and System',
      'electron internals kept by the system other',
    ),
    ERASE_ALL,
  ],
};

export const USAGE_DATA = section(
  'privacy',
  'usage',
  'Usage Data',
  'share anonymous analytics statistics telemetry tracking opt in out',
);
export const RECENT_EVENTS = section(
  'privacy',
  'events',
  'Recent Events',
  'sent',
);
export const PRIVACY_SEARCH: SearchGroup = {
  name: 'Privacy',
  sections: [USAGE_DATA, RECENT_EVENTS],
};

/** The id of a part of Shortcuts, as its page draws it. */
export const shortcutsAnchor = (title: string) =>
  `shortcuts-${title.toLowerCase().replaceAll(' ', '-')}`;

const shortcutsSection = (title: string, words: string): SearchSection => ({
  id: shortcutsAnchor(title),
  name: title,
  words,
});

export const SHORTCUTS_SEARCH: SearchGroup = {
  name: 'Shortcuts',
  sections: [
    shortcutsSection(
      'Tabs',
      'keyboard keys new tab close tab reopen closed tab back forward',
    ),
    shortcutsSection('Go To', 'quick search home history settings'),
    shortcutsSection('Window', 'show or hide the sidebar'),
  ],
};

/** The id of a group of Tweaks, as its page draws it. */
export const tweaksAnchor = (group: TweakGroup) => `tweaks-${group}`;

const tweaksSection = (
  group: TweakGroup,
  name: string,
  words: string,
): SearchSection => ({ id: tweaksAnchor(group), name, words });

export const TWEAKS_SEARCH: SearchGroup = {
  name: 'Tweaks',
  sections: [
    // What every tweak may need is said on its row: they are found at the
    // first group, where the page starts.
    tweaksSection(
      'everyday',
      'Everyday',
      'switches mac behaviour permissions accessibility input monitoring screen recording bluetooth camera full disk access system settings asleep sleep',
    ),
    tweaksSection(
      'clipboard',
      'Clipboard',
      'tidy copied links empty the clipboard',
    ),
    tweaksSection(
      'keyboard',
      'Keyboard',
      'keys play key guard typed expansions characters by name hold to quit combo key chatter filter',
    ),
    tweaksSection(
      'mouse',
      'Mouse',
      'scroll split scroll direction scroll shaping double-click filter button mapper',
    ),
    tweaksSection(
      'windows',
      'Windows',
      'close last window quits window cycler fill screen green button dock click hides drag to the edge snap',
    ),
    tweaksSection('displays', 'Displays', 'display layout keeper'),
    tweaksSection('finder', 'Finder', 'disk image installer finder keys'),
  ],
};

export const KEYS_SEARCH: SearchGroup = {
  name: 'Keys and Names',
  // Each kind of thing given an alias or a hotkey has a heading only where
  // the person gave one such a name, so the page is found at its top.
  words:
    'launcher hotkey hotkeys shortcut shortcuts alias aliases short name keyword snippet quicklink tool action command app setting script translation window layout conflict clash taken macos suggested remove',
  sections: [],
};

/** About Offlane's heading, as its page draws it. */
export const ABOUT = section(
  'about',
  'product',
  `${brand.productName}™${officialBuild ? '' : ' (unofficial build)'}`,
  'version build website support email contact licence license gpl trademark source code',
);
export const ABOUT_SEARCH: SearchGroup = {
  name: 'About Offlane',
  sections: [ABOUT],
};

export const DIAGNOSTICS = section(
  'support',
  'diagnostics',
  'Diagnostics',
  'send diagnostics file logs zip report problem bug',
);
export const SEND_FEEDBACK = section(
  'support',
  'feedback',
  'Send Feedback',
  'help contact email include diagnostics',
);
export const FOLDER_CARD = section(
  'support',
  'folder-card',
  'Offlane Folder Card',
  'show the offlane folder card again home not now choose a folder later ask',
);
export const SUPPORT_SEARCH: SearchGroup = {
  name: 'Support',
  sections: [DIAGNOSTICS, SEND_FEEDBACK, FOLDER_CARD],
};

export const VERSIONS = section(
  'updates',
  'versions',
  'Versions',
  'app yt-dlp ffmpeg toolkits update available',
);
export const UPDATES_SEARCH: SearchGroup = {
  name: 'Updates',
  sections: [VERSIONS],
};

/** The newest release's heading, which Changelog draws first. */
export const NEWEST_RELEASE = section(
  'changelog',
  'newest',
  `Version ${changelog[0]?.version ?? ''}`,
  'release notes what’s new released',
);
export const CHANGELOG_SEARCH: SearchGroup = {
  name: 'Changelog',
  sections: [NEWEST_RELEASE],
};

/** Every group a search can find, in Settings' order, for the tests. */
export const ALL_SEARCH_GROUPS: readonly SearchGroup[] = [
  PREFERENCES_SEARCH,
  FOLDER_SEARCH,
  ACCOUNT_SEARCH,
  TOOLKITS_SEARCH,
  ENGINES_SEARCH,
  CONNECTED_APPS_SEARCH,
  BACKGROUND_SEARCH,
  STORAGE_SEARCH,
  PRIVACY_SEARCH,
  SHORTCUTS_SEARCH,
  LAUNCHER_SEARCH_GROUP,
  TWEAKS_SEARCH,
  KEYS_SEARCH,
  ABOUT_SEARCH,
  SUPPORT_SEARCH,
  UPDATES_SEARCH,
  CHANGELOG_SEARCH,
];
