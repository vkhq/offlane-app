// Settings over a page: the page is told when the person comes back from it,
// and Settings opened for one section tells that section once.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { FOLDER_SETTINGS_PAGE } from 'offlane-core/shared/folder/launcherCommands';

import { FOLDER_GROUP } from '../../renderer/settings/folder/group';
import {
  closeSettings,
  groupToShow,
  onBack,
  openSettings,
  openSettingsPath,
  setSettingsGroup,
  settingsGroup,
  settingsSection,
} from '../../renderer/settingsModal';

const held = Object.getOwnPropertyDescriptor(globalThis, 'window');
const page = new EventTarget();
before(() => {
  Object.defineProperty(globalThis, 'window', {
    value: page,
    configurable: true,
  });
});
after(() => {
  if (held) Object.defineProperty(globalThis, 'window', held);
  else Reflect.deleteProperty(globalThis, 'window');
});

test('a page is told as Settings closes and as the window comes forward', () => {
  let told = 0;
  const stop = onBack(() => (told += 1));
  openSettings('engines');
  setSettingsGroup('launcher');
  assert.equal(told, 0);
  closeSettings();
  assert.equal(told, 1);
  closeSettings();
  assert.equal(told, 1);
  page.dispatchEvent(new Event('focus'));
  assert.equal(told, 2);
  stop();
  openSettings();
  closeSettings();
  page.dispatchEvent(new Event('focus'));
  assert.equal(told, 2);
});

test('the section Settings was opened for is told once', () => {
  openSettings('engines', 'make-notes');
  assert.equal(settingsSection('other'), false);
  assert.equal(settingsSection('make-notes'), true);
  assert.equal(settingsSection('make-notes'), false);
  closeSettings();
  openSettings('engines');
  assert.equal(settingsSection('make-notes'), false);
  closeSettings();
});

test('the launcher’s Offlane Folder Settings opens the folder’s group', () => {
  assert.equal(openSettingsPath(FOLDER_SETTINGS_PAGE), true);
  assert.equal(settingsGroup(), FOLDER_GROUP);
  closeSettings();
});

test('the folder’s group, until Settings has it, shows Preferences', () => {
  const listed = ['account', 'preferences', 'toolkits'];
  assert.equal(groupToShow(FOLDER_GROUP, listed), 'preferences');
  // Not the group shown before, nor the first listed.
  setSettingsGroup('toolkits');
  openSettingsPath(FOLDER_SETTINGS_PAGE);
  assert.equal(groupToShow(settingsGroup(), listed), 'preferences');
  closeSettings();
  // Once Settings has it, it is shown.
  assert.equal(
    groupToShow(FOLDER_GROUP, [...listed, FOLDER_GROUP]),
    FOLDER_GROUP,
  );
  // A search that leaves out Preferences shows the first that matches.
  assert.equal(groupToShow(FOLDER_GROUP, ['toolkits']), 'toolkits');
});

test('any other group shows itself, or else the first listed', () => {
  assert.equal(
    groupToShow('toolkits', ['preferences', 'toolkits']),
    'toolkits',
  );
  assert.equal(groupToShow('gone', ['account', 'preferences']), 'account');
  assert.equal(groupToShow(null, ['account', 'preferences']), 'account');
  assert.equal(groupToShow('preferences', []), null);
});
