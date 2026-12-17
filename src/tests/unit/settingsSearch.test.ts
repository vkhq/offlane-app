// Settings search: every group's words are given to the sections its page
// draws, so a result found by them names that section under the group, as
// "Launcher › Speak to Type", and choosing it opens the group there. Speak
// to Type is also found by the words people use for talking instead of
// typing. A group found by its own name opens at its top, named alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Search } from '../../renderer/components/icons';
import { GroupLink } from '../../renderer/settings/GroupLink';
import {
  LAUNCHER_GROUP,
  LAUNCHER_SEARCH_GROUP,
  SPEAK_TO_TYPE_SECTION,
} from '../../renderer/settings/launcher/group';
import {
  drawnSections,
  missed,
  type SearchGroup,
  searchGroup,
  sectionLabel,
} from '../../renderer/settings/search';
import {
  ALL_SEARCH_GROUPS,
  ENGINES_SEARCH,
  PREFERENCES_SEARCH,
  SUPPORT_SEARCH,
  TWEAKS_SEARCH,
} from '../../renderer/settings/searchGroups';
import {
  closeSettings,
  openSettings,
  setSettingsGroup,
  settingsGroup,
  settingsSection,
  showSettingsSection,
} from '../../renderer/settingsModal';

const launcher = LAUNCHER_SEARCH_GROUP;

/** The label a search for `query` gives `group`. */
const labelOf = (group: SearchGroup, query: string) =>
  searchGroup(group, query).label;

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
      searchGroup(launcher, word),
      {
        found: true,
        section: SPEAK_TO_TYPE_SECTION,
        label: 'Launcher › Speak to Type',
      },
      word,
    );
  }
});

test('a group found by its own name opens at its top, named alone', () => {
  for (const word of ['Launcher', 'launch', '']) {
    assert.deepEqual(
      searchGroup(launcher, word),
      { found: true, section: null, label: null },
      word,
    );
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
  assert.equal(label(ENGINES_SEARCH, 'whisper'), 'Engines › Engines');
  assert.equal(label(PREFERENCES_SEARCH, 'proxy'), 'Preferences › Network');
});

test('a button’s own words find the section that draws it', () => {
  // Support's Diagnostics section draws a Send Diagnostics button and a
  // Diagnostics File row, so either, searched for, opens there.
  for (const words of ['Send Diagnostics', 'diagnostics file']) {
    assert.equal(
      labelOf(SUPPORT_SEARCH, words),
      'Support › Diagnostics',
      words,
    );
  }
});

// Each group's words before they were given to its sections: every one
// must still find the group, now at a section, unless it is in the group's
// own name. Sound is left out of Tweaks, which draws no sound tweaks.
const formerWords: Record<string, string> = {
  Preferences:
    'downloads folder simultaneous compatible formats metadata proxy speed limit network sign in cookies browser instagram login',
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
    const headings = new Set(group.sections.map(({ name }) => name));
    for (const word of formerWords[group.name].split(' ')) {
      const { found, label } = searchGroup(group, word);
      assert.ok(found, `${group.name}: ${word}`);
      if (group.name.toLowerCase().includes(word)) {
        assert.equal(label, null, `${group.name}: ${word}`);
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
      if (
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
      // As SettingsModal does when its row is chosen.
      const found = searchGroup(group, section.words.split(' ')[0]);
      setSettingsGroup(group.name, found.section ?? undefined);
      assert.equal(settingsGroup(), group.name);
      assert.ok(found.section, `${group.name} › ${section.name}`);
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

/** A group's row in Settings' list, drawn to markup. */
const row = (name: string, label: string | null, active = false) =>
  renderToStaticMarkup(
    createElement(GroupLink, {
      name,
      icon: Search,
      label,
      active,
      onChoose: () => {},
    }),
  );

test('a group found by a section names it under the group, and is read by it', () => {
  const markup = row('Launcher', labelOf(launcher, 'microphone'), true);
  assert.match(markup, />Launcher<\/span>/);
  assert.match(markup, />Launcher › Speak to Type<\/span>/);
  // Read once, as the line says it: the group's name is in it.
  assert.match(markup, /aria-label="Launcher › Speak to Type"/);
  assert.match(markup, /aria-current="page"/);
});

test('a heading that is the group’s own name is read as the group, then it', () => {
  const label = labelOf(ENGINES_SEARCH, 'whisper');
  assert.equal(label, 'Engines › Engines');
  assert.match(row('Engines', label), /aria-label="Engines › Engines"/);
});

test('a group found by its own name shows only its name, and is read by it', () => {
  const markup = row('Launcher', labelOf(launcher, 'launcher'));
  assert.match(markup, />Launcher<\/span>/);
  assert.doesNotMatch(markup, /›/);
  assert.doesNotMatch(markup, /aria-label/);
  assert.doesNotMatch(markup, /aria-current/);
});
