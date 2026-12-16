// Settings search: Speak to Type is found by its own words and by the words
// people use for talking instead of typing, and choosing what was found
// opens Settings › Launcher at Speak to Type.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  LAUNCHER_GROUP,
  LAUNCHER_KEYWORDS,
  SPEAK_TO_TYPE_SEARCH,
  SPEAK_TO_TYPE_SECTION,
} from '../../renderer/settings/launcher/group';
import { searchGroup } from '../../renderer/settings/search';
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
      { found: true, section: SPEAK_TO_TYPE_SECTION },
      word,
    );
  }
});

test('the launcher’s own words still open it at its top', () => {
  for (const word of ['hotkey', 'Launcher', 'clipboard history', '']) {
    assert.deepEqual(
      searchGroup(launcher, word),
      { found: true, section: null },
      word,
    );
  }
  assert.deepEqual(searchGroup(launcher, 'nothing like this'), {
    found: false,
    section: null,
  });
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
