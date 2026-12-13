// Settings over a page: the page is told when the person comes back from it,
// and Settings opened for one section tells that section once.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import {
  closeSettings,
  onBack,
  openSettings,
  setSettingsGroup,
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
