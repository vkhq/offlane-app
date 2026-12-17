// Settings search: Speak to Type is found by its own words and by the words
// people use for talking instead of typing, the result names it under
// Launcher, and choosing what was found opens Settings › Launcher at Speak
// to Type.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  LAUNCHER_GROUP,
  LAUNCHER_KEYWORDS,
  SPEAK_TO_TYPE_SEARCH,
  SPEAK_TO_TYPE_SECTION,
} from '../../renderer/settings/launcher/group';
import { GroupLink } from '../../renderer/settings/GroupLink';
import { Search } from '../../renderer/components/icons';
import {
  missed,
  searchGroup,
  sectionLabel,
} from '../../renderer/settings/search';
import {
  closeSettings,
  openSettings,
  setSettingsGroup,
  settingsGroup,
  settingsSection,
  showSettingsSection,
} from '../../renderer/settingsModal';

/** Settings › Launcher as the search sees it where Speak to Type is drawn. */
const launcher = {
  name: 'Launcher',
  keywords: LAUNCHER_KEYWORDS,
  sections: [SPEAK_TO_TYPE_SEARCH],
};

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

test('the launcher’s own words still open it at its top', () => {
  for (const word of ['hotkey', 'Launcher', 'clipboard history', '']) {
    assert.deepEqual(
      searchGroup(launcher, word),
      { found: true, section: null, label: null },
      word,
    );
  }
  assert.deepEqual(searchGroup(launcher, 'nothing like this'), missed);
});

test('where Speak to Type isn’t drawn, its words find nothing', () => {
  const without = { name: 'Launcher', keywords: LAUNCHER_KEYWORDS };
  for (const word of speakWords) {
    assert.equal(searchGroup(without, word).found, false, word);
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

test('a section’s label names the group, then the section', () => {
  assert.equal(
    sectionLabel('Launcher', 'Speak to Type'),
    'Launcher › Speak to Type',
  );
  // Any group found by any of its sections names both, as it is drawn.
  const group = {
    name: 'Engines',
    keywords: 'models',
    sections: [
      { id: 'one', name: 'First Part', words: 'alpha' },
      { id: 'two', name: 'Second Part', words: 'beta' },
    ],
  };
  assert.deepEqual(searchGroup(group, 'beta'), {
    found: true,
    section: 'two',
    label: 'Engines › Second Part',
  });
  assert.equal(searchGroup(group, 'models').label, null);
});

/** A group's row in Settings' list, drawn to markup. */
const row = (label: string | null, active = false) =>
  renderToStaticMarkup(
    createElement(GroupLink, {
      name: 'Launcher',
      icon: Search,
      label,
      active,
      onChoose: () => {},
    }),
  );

test('a group found by a section names it under the group, and is read by it', () => {
  const { label } = searchGroup(launcher, 'microphone');
  const markup = row(label, true);
  assert.match(markup, />Launcher<\/span>/);
  assert.match(markup, />Launcher › Speak to Type<\/span>/);
  assert.match(markup, /aria-label="Launcher › Speak to Type"/);
  assert.match(markup, /aria-current="page"/);
});

test('a group found by its own words shows only its name', () => {
  const markup = row(searchGroup(launcher, 'hotkey').label);
  assert.match(markup, />Launcher<\/span>/);
  assert.doesNotMatch(markup, /›/);
  assert.doesNotMatch(markup, /aria-label/);
  assert.doesNotMatch(markup, /aria-current/);
});
