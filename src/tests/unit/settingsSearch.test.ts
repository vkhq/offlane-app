// Settings search: every group's words are given to the sections its page
// draws, so a result found by them names that section under the group, as
// "Speak to Type" under "Launcher", read as "Launcher › Speak to Type", and
// choosing it opens the group there. Speak to Type is also found by the
// words people use for talking instead of typing. A group found by its own
// name, or at its page's first heading, opens at its top, named alone, and
// a group found by its name or a heading is listed before one found by
// other words.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Search } from '../../renderer/components/icons';
import { Section } from '../../renderer/components/settingsParts';
import { GroupLink } from '../../renderer/settings/GroupLink';
import {
  LAUNCHER_GROUP,
  LAUNCHER_SEARCH_GROUP,
  SPEAK_TO_TYPE_SECTION,
} from '../../renderer/settings/launcher/group';
import {
  byRank,
  drawnSections,
  missed,
  searchDrawn,
  type SearchGroup,
  searchGroup,
  type SearchMatch,
  sectionLabel,
} from '../../renderer/settings/search';
import {
  ABOUT_SEARCH,
  ALL_SEARCH_GROUPS,
  BACKGROUND_SEARCH,
  CONNECTED_APPS_SEARCH,
  ENGINES_SEARCH,
  FOLDER_SEARCH,
  KEYS_SEARCH,
  PREFERENCES_SEARCH,
  SHORTCUTS_SEARCH,
  STORAGE_SEARCH,
  SUPPORT_SEARCH,
  TOOLKITS_SEARCH,
  TWEAKS_SEARCH,
} from '../../renderer/settings/searchGroups';
import {
  closeSettings,
  openSettings,
  SEARCH_SCROLL_WAIT_MS,
  setSettingsGroup,
  settingsGroup,
  settingsSection,
  showSettingsSection,
  showSettingsSectionSoon,
} from '../../renderer/settingsModal';

const launcher = LAUNCHER_SEARCH_GROUP;

/** The label a search for `query` gives `group`. */
const labelOf = (group: SearchGroup, query: string) =>
  searchGroup(group, query).label;

/** Where a search opens a group and what it names, without its rank. */
const opens = (match: SearchMatch) => ({
  found: match.found,
  section: match.section,
  label: match.label,
  heading: match.heading,
});

/** A group found at its top, named alone. */
const atTop = { found: true, section: null, label: null, heading: null };

const speakWords = [
  'speak',
  'speak to type',
  'Speak to Type',
  'enable speak to type',
  'speech',
  'dictation',
  'dictate',
  'voice',
  'microphone',
  'type by voice',
  'words',
  'engine',
  '  Dictation ',
];

test('each of Speak to Type’s words finds Launcher, at Speak to Type', () => {
  for (const word of speakWords) {
    assert.deepEqual(
      opens(searchGroup(launcher, word)),
      {
        found: true,
        section: SPEAK_TO_TYPE_SECTION,
        label: 'Launcher › Speak to Type',
        heading: 'Speak to Type',
      },
      word,
    );
  }
});

test('a group found by its own name opens at its top, named alone', () => {
  for (const word of ['Launcher', 'launch', '']) {
    assert.deepEqual(opens(searchGroup(launcher, word)), atTop, word);
  }
  assert.deepEqual(searchGroup(launcher, 'nothing like this'), missed);
});

test('a heading that matches is found before words that mention it', () => {
  const label = labelOf;
  const tweaks = TWEAKS_SEARCH;
  assert.equal(label(launcher, 'clipboard'), 'Launcher › Clipboard History');
  assert.equal(label(tweaks, 'clipboard'), 'Tweaks › Clipboard');
  assert.equal(label(launcher, 'hotkey'), 'Launcher › Aliases and Hotkeys');
  assert.equal(label(launcher, 'permissions'), 'Launcher › Permissions');
  assert.equal(label(launcher, 'learning'), 'Launcher › Learning');
  assert.equal(label(launcher, 'whisper'), 'Launcher › Speak to Type');
  assert.equal(label(PREFERENCES_SEARCH, 'proxy'), 'Preferences › Network');
});

test('a page’s first heading is its top: found there, it opens at the top', () => {
  // Engines, Toolkits, Connected Apps, Background and Launcher each start
  // with a heading of their own name, and About Offlane with the product's:
  // found there, they are named alone, never as "Engines › Engines".
  const cases: [SearchGroup, string][] = [
    [ENGINES_SEARCH, 'whisper'],
    [TOOLKITS_SEARCH, 'codecs'],
    [CONNECTED_APPS_SEARCH, 'mcp'],
    [BACKGROUND_SEARCH, 'restart'],
    [launcher, 'startup'],
    [ABOUT_SEARCH, 'licence'],
    [ABOUT_SEARCH, 'website'],
    [ABOUT_SEARCH, 'Offlane'],
  ];
  for (const [group, word] of cases) {
    assert.deepEqual(
      opens(searchGroup(group, word)),
      atTop,
      `${group.name}: ${word}`,
    );
  }
  // So it is for every group: its first section is never named.
  for (const group of ALL_SEARCH_GROUPS) {
    const [first] = group.sections;
    if (!first) continue;
    const match = searchGroup(group, `${first.name} ${first.words}`);
    assert.deepEqual(opens(match), atTop, group.name);
  }
});

test('what is drawn only for some people finds its group at the top', () => {
  // Found on This Computer is drawn only once yt-dlp is found, and Keys and
  // Names draws a heading for a kind only where something of it has a
  // name, so neither is named: their words open the group at its top.
  for (const word of [
    'yt-dlp',
    'enable',
    'download video',
    'installed programs',
  ]) {
    assert.deepEqual(opens(searchGroup(TOOLKITS_SEARCH, word)), atTop, word);
  }
  for (const word of ['snippet', 'quicklink', 'alias', 'conflict']) {
    assert.deepEqual(opens(searchGroup(KEYS_SEARCH, word)), atTop, word);
  }
});

test('as Settings draws them, groups are still found by their own words', () => {
  // Settings leaves out the sections a Mac doesn't draw, but a group's own
  // words are kept: Keys and Names has no section to find it by at all.
  const drawnNowhere = () => false;
  for (const [group, word] of [
    [KEYS_SEARCH, 'snippet'],
    [KEYS_SEARCH, 'quicklink'],
    [KEYS_SEARCH, 'launcher hotkey'],
    [TOOLKITS_SEARCH, 'yt-dlp'],
    [TOOLKITS_SEARCH, 'installed programs'],
  ] as const) {
    assert.deepEqual(
      opens(searchDrawn(group, word, drawnNowhere)),
      atTop,
      `${group.name}: ${word}`,
    );
  }
  assert.notEqual(
    searchDrawn(launcher, 'dictation', drawnNowhere).section,
    SPEAK_TO_TYPE_SECTION,
  );
  assert.equal(
    searchDrawn(launcher, 'dictation', (needs) => needs === 'speakHistory')
      .label,
    'Launcher › Speak to Type',
  );
});

test('a search across a heading and its words still finds it', () => {
  assert.equal(searchGroup(launcher, 'launcher hotkey').found, true);
  assert.equal(searchGroup(KEYS_SEARCH, 'launcher hotkey').found, true);
  assert.equal(
    labelOf(launcher, 'file search index'),
    'Launcher › File Search',
  );
  assert.equal(
    labelOf(launcher, 'clipboard history copy'),
    'Launcher › Clipboard History',
  );
  assert.equal(
    labelOf(PREFERENCES_SEARCH, 'network proxy'),
    'Preferences › Network',
  );
  assert.equal(labelOf(launcher, 'reset learning'), 'Launcher › Learning');
});

test('a button’s own words find the section that draws it', () => {
  // Support's Diagnostics section draws a Send Diagnostics button and a
  // Diagnostics File row, so either, searched for, finds Support. It is
  // Support's first section, so Support opens at its top, where it is;
  // Send Feedback, below it, is named.
  for (const words of ['Send Diagnostics', 'diagnostics file']) {
    assert.deepEqual(opens(searchGroup(SUPPORT_SEARCH, words)), atTop, words);
  }
  assert.equal(
    labelOf(SUPPORT_SEARCH, 'include diagnostics'),
    'Support › Send Feedback',
  );
});

test('the folder’s actions, by their rows’ names or buttons, find the folder’s page', () => {
  // Folder Health is drawn only once a folder is chosen, so its row's name
  // and its button's, Check Folder, open the group at its top.
  for (const words of ['folder health', 'Check Folder']) {
    assert.deepEqual(opens(searchGroup(FOLDER_SEARCH, words)), atTop, words);
  }
});

test('a heading found ranks before other words, so it is listed first', () => {
  // "clipboard" finds Launcher by its Clipboard History heading and Tweaks
  // by its Clipboard heading, but Storage only by an item's name.
  const clipboard = (group: SearchGroup) => searchGroup(group, 'clipboard');
  assert.equal(clipboard(launcher).rank, 0);
  assert.equal(clipboard(TWEAKS_SEARCH).rank, 0);
  assert.equal(clipboard(STORAGE_SEARCH).rank, 1);
  assert.equal(clipboard(STORAGE_SEARCH).heading, 'App Data');
  // Settings lists Storage before Launcher and Tweaks; the closest first.
  const listed = byRank([STORAGE_SEARCH, launcher, TWEAKS_SEARCH], clipboard);
  assert.deepEqual(
    listed.map(({ name }) => name),
    ['Launcher', 'Tweaks', 'Storage'],
  );
  // The group's own name ranks first too; its other words don't.
  assert.equal(searchGroup(launcher, 'launch').rank, 0);
  assert.equal(searchGroup(KEYS_SEARCH, 'snippet').rank, 1);
  // Matches of the same rank keep the order Settings lists them in.
  const searchFor = (group: SearchGroup) => searchGroup(group, 'history');
  assert.deepEqual(
    byRank([STORAGE_SEARCH, SHORTCUTS_SEARCH], searchFor).map(
      ({ name }) => name,
    ),
    ['Storage', 'Shortcuts'],
  );
});

// Each group's words before they were given to its sections: every one
// must still find the group, at a section it draws, or at its top where the
// word is in its name or its own words, or under a heading of its own name.
// Sound is left out of Tweaks, which draws no sound tweaks.
const formerWords: Record<string, string> = {
  Preferences:
    'downloads folder simultaneous compatible formats metadata proxy speed limit network sign in cookies browser instagram login',
  'Offlane Folder':
    'offlane folder another mac copy move new mac password private locked unlock support data results save where saved check stop using show in finder privacy readable',
  Account:
    'account offlane sign in sign up sign out log in create profile name email delete manage',
  Toolkits:
    'toolkits install update remove media engine ffmpeg ffprobe codecs gpl lgpl x264 x265 pdf ocr ai found on this computer installed programs yt-dlp download video turn on enable',
  Engines:
    'engines download models macos apple intelligence whisper transcribe tesseract text recognition birefnet background mozilla translation translate qwen llama summarize languages remove update licences make notes meeting notes recordings',
  'Connected Apps':
    'connected apps ai claude mcp agent assistant access key token grant revoke permissions folders activity',
  Background:
    'background core running jobs quit stop restart memory process downloads connected apps login keeps working',
  Storage:
    'storage disk space data cache files delete clear erase reset privacy history downloads where saved size',
  Privacy:
    'privacy share anonymous usage data analytics statistics telemetry tracking events sent recent opt in out',
  Shortcuts: 'keyboard keys tabs back forward search home history sidebar',
  Launcher:
    'launcher hotkey shortcut menu bar icon open at login startup search anywhere reset learning ranking clipboard history copy paste permissions accessibility automation display excluded apps file search index full disk access folders look again delete index',
  Tweaks:
    'tweaks switches mac behaviour permissions accessibility input monitoring screen recording bluetooth camera full disk access system settings clipboard keyboard mouse windows displays finder quit scroll keys links sleep',
  'Keys and Names':
    'keys names launcher hotkey hotkeys shortcut shortcuts alias aliases short name keyword snippet quicklink conflict clash taken macos suggested remove',
  'About Offlane':
    'version website support email contact licence license gpl trademark source code',
  Support:
    'support help feedback send diagnostics logs report problem bug contact email zip',
  Updates: 'version yt-dlp ffmpeg toolkits',
  Changelog: 'release notes what’s new version',
};

test('every group’s words, searched for, name the group and a section', () => {
  assert.deepEqual(
    ALL_SEARCH_GROUPS.map(({ name }) => name),
    Object.keys(formerWords),
  );
  for (const group of ALL_SEARCH_GROUPS) {
    // The first heading is the page's top, never named.
    const headings = new Set(group.sections.slice(1).map(({ name }) => name));
    for (const word of formerWords[group.name].split(' ')) {
      const { found, section, label } = searchGroup(group, word);
      assert.ok(found, `${group.name}: ${word}`);
      if (label === null) {
        assert.equal(section, null, `${group.name}: ${word}`);
        continue;
      }
      const prefix = `${group.name} › `;
      const heading = label?.startsWith(prefix)
        ? label.slice(prefix.length)
        : null;
      assert.ok(heading !== null && headings.has(heading), `${word}: ${label}`);
    }
  }
});

test('each section is found by its own heading, and by each of its words', () => {
  for (const group of ALL_SEARCH_GROUPS) {
    const ids = group.sections.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length, `${group.name}: ids`);
    group.sections.forEach((section, index) => {
      // A heading inside the group's name, or an earlier heading, opens
      // there instead; every other heading opens at its own section.
      const earlier = group.sections
        .slice(0, index)
        .some(({ name }) =>
          name.toLowerCase().includes(section.name.toLowerCase()),
        );
      if (index === 0) {
        assert.equal(searchGroup(group, section.name).label, null);
      } else if (
        !earlier &&
        !group.name.toLowerCase().includes(section.name.toLowerCase())
      ) {
        assert.equal(
          searchGroup(group, section.name).section,
          section.id,
          section.name,
        );
      }
      for (const word of section.words.split(' ')) {
        assert.ok(searchGroup(group, word).found, `${section.name}: ${word}`);
      }
    });
  }
});

test('a section is found only where its page draws it', () => {
  const drawn = (has: readonly string[]) => ({
    name: launcher.name,
    sections: drawnSections(launcher.sections, (needs) => has.includes(needs)),
  });
  assert.ok(drawn([]).sections.length < launcher.sections.length);
  for (const word of speakWords) {
    assert.notEqual(
      searchGroup(drawn([]), word).section,
      SPEAK_TO_TYPE_SECTION,
      word,
    );
    assert.equal(
      searchGroup(drawn(['speakHistory']), word).section,
      SPEAK_TO_TYPE_SECTION,
      word,
    );
  }
  // Clipboard History is always drawn.
  assert.equal(labelOf(drawn([]), 'clipboard'), 'Launcher › Clipboard History');
});

test('a section’s label names the group, then the section', () => {
  assert.equal(
    sectionLabel('Launcher', 'Speak to Type'),
    'Launcher › Speak to Type',
  );
});

test('choosing what a search found asks for that section, for every section', () => {
  for (const group of ALL_SEARCH_GROUPS) {
    for (const section of group.sections) {
      openSettings('engines');
      // As SettingsModal does when its row is chosen. Its heading and words
      // together find this section and no other.
      const found = searchGroup(group, `${section.name} ${section.words}`);
      setSettingsGroup(group.name, found.section ?? undefined);
      assert.equal(settingsGroup(), group.name);
      if (section === group.sections[0]) {
        // The group's top: nothing to bring into view.
        assert.equal(found.section, null);
        closeSettings();
        continue;
      }
      assert.equal(
        found.section,
        section.id,
        `${group.name} › ${section.name}`,
      );
      // Only the section asked for is brought into view, and only once.
      assert.equal(settingsSection(found.section), true);
      assert.equal(settingsSection(found.section), false);
      closeSettings();
    }
  }
});

test('choosing what a search found opens Launcher at Speak to Type, once', () => {
  openSettings('engines');
  const { section } = searchGroup(launcher, 'dictation');
  setSettingsGroup(LAUNCHER_GROUP, section ?? undefined);
  assert.equal(settingsGroup(), LAUNCHER_GROUP);
  assert.equal(settingsSection('make-notes'), false);
  assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), true);
  assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), false);
  closeSettings();
});

test('a search that comes to show Launcher by Speak to Type brings it into view', () => {
  openSettings(LAUNCHER_GROUP);
  showSettingsSection(SPEAK_TO_TYPE_SECTION);
  assert.equal(settingsGroup(), LAUNCHER_GROUP);
  assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), true);
  closeSettings();
});

test('choosing a group drops a section asked for before', () => {
  openSettings(LAUNCHER_GROUP);
  showSettingsSection(SPEAK_TO_TYPE_SECTION);
  setSettingsGroup('engines');
  assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), false);
  closeSettings();
  // Closing Settings forgets a section that was never drawn.
  openSettings(LAUNCHER_GROUP, SPEAK_TO_TYPE_SECTION);
  closeSettings();
  openSettings(LAUNCHER_GROUP);
  assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), false);
  closeSettings();
});

/** The row of `group` in Settings' list, as a search for `query` draws it. */
const row = (group: SearchGroup, query: string, active = false) => {
  const { label, heading } = searchGroup(group, query);
  return renderToStaticMarkup(
    createElement(GroupLink, {
      name: group.name,
      icon: Search,
      label,
      heading,
      active,
      onChoose: () => {},
    }),
  );
};

test('a group found by a section names only the section under it', () => {
  const markup = row(launcher, 'microphone', true);
  assert.match(markup, />Launcher<\/span>/);
  // The line under the group doesn't say the group again, so the narrow
  // list has room for the section's own name.
  assert.match(markup, />Speak to Type<\/span>/);
  assert.doesNotMatch(markup, />Launcher › /);
  // Read, and shown as its tooltip, as the group, then the section.
  assert.match(markup, /aria-label="Launcher › Speak to Type"/);
  assert.match(markup, /title="Launcher › Speak to Type"/);
  assert.match(markup, /aria-current="page"/);
  assert.match(row(launcher, 'clipboard'), />Clipboard History<\/span>/);
});

test('a page’s first heading is read as the group alone', () => {
  for (const [group, query] of [
    [ENGINES_SEARCH, 'whisper'],
    [ABOUT_SEARCH, 'licence'],
  ] as const) {
    const markup = row(group, query, true);
    assert.match(markup, new RegExp(`>${group.name}</span>`));
    assert.doesNotMatch(markup, /›|™/);
    assert.doesNotMatch(markup, /aria-label|title=/);
  }
});

test('a heading brought into view keeps a little room above it', () => {
  const markup = renderToStaticMarkup(
    createElement(Section, { title: 'Network', anchor: 'n', children: 'rows' }),
  );
  assert.match(markup, /<section[^>]* class="[^"]*\bscroll-mt-\d/);
});

test('a group found by its own name shows only its name, and is read by it', () => {
  const markup = row(launcher, 'launcher');
  assert.match(markup, />Launcher<\/span>/);
  assert.doesNotMatch(markup, /›/);
  assert.doesNotMatch(markup, /aria-label/);
  assert.doesNotMatch(markup, /aria-current/);
});

test('while typing, the page moves only once the search has been still', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    openSettings(LAUNCHER_GROUP);
    const shown: string[] = [];
    // Each key cancels the wait the one before it started.
    const cancel = showSettingsSectionSoon('launcher-clipboard', () =>
      shown.push('clipboard'),
    );
    mock.timers.tick(SEARCH_SCROLL_WAIT_MS - 1);
    cancel();
    showSettingsSectionSoon(SPEAK_TO_TYPE_SECTION, () => shown.push('speak'));
    mock.timers.tick(SEARCH_SCROLL_WAIT_MS - 1);
    assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), false);
    mock.timers.tick(1);
    assert.deepEqual(shown, ['speak']);
    assert.equal(settingsSection('launcher-clipboard'), false);
    assert.equal(settingsSection(SPEAK_TO_TYPE_SECTION), true);
    assert.ok(SEARCH_SCROLL_WAIT_MS >= 250 && SEARCH_SCROLL_WAIT_MS <= 400);
    closeSettings();
  } finally {
    mock.timers.reset();
  }
});
