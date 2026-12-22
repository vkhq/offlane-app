// SPDX-License-Identifier: GPL-3.0-or-later
// A folder refused for Download Folder is said under that row. The core
// refuses one that isn't the person's own ("Choose a folder of your own.");
// the dialog closed, the row kept the old folder, and why was said only at
// the foot of the Network section, far below the button pressed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { chooseSaveFolder } from '../../renderer/settings/saveFolder';
import { SaveFolderNote } from '../../renderer/settings/SaveFolderNote';

const REFUSED = 'Choose a folder of your own.';

describe('the Download Folder row’s note', () => {
  const note = (refused: string) =>
    renderToStaticMarkup(
      createElement(SaveFolderNote, { words: '~/Downloads', refused }),
    );

  test('is the folder in use, and nothing more while none was refused', () => {
    assert.equal(note(''), '<span class="block">~/Downloads</span>');
  });

  test('says why a folder wasn’t taken, under the folder it kept, as an alert', () => {
    const markup = note(REFUSED);
    assert.match(
      markup,
      /^<span class="block">~\/Downloads<\/span><span role="alert" class="[^"]*">Choose a folder of your own\.<\/span>$/,
    );
    // Drawn as what went wrong is elsewhere in Settings.
    assert.match(markup, /role="alert" class="block text-brand-text"/);
  });
});

describe('Preferences’ Change…', () => {
  const modal = readFileSync(
    path.join(
      import.meta.dirname,
      '../../renderer/components/SettingsModal.tsx',
    ),
    'utf8',
  );
  const preferences = modal.slice(
    modal.indexOf('function Preferences()'),
    modal.indexOf('<Section\n        title={NETWORK.name}'),
  );
  const choose = preferences.slice(
    preferences.indexOf('const chooseFolder = async () => {'),
    preferences.indexOf('return ('),
  );

  test('the dialog’s call fails as the core refused the folder', async () => {
    const shown: string[] = [];
    await assert.rejects(
      chooseSaveFolder(
        async () => {
          throw new Error(REFUSED);
        },
        (words) => void shown.push(words),
      ),
      { message: REFUSED },
    );
    // The row keeps the folder it showed.
    assert.deepEqual(shown, []);
  });

  test('keeps a refusal for the row, not for the section far below', () => {
    assert.ok(choose.length > 0, 'chooseFolder is there');
    assert.match(
      choose,
      /\} catch \(failure\) \{\s+setFolderRefused\(errorText\(failure\)\);\s+\}/,
    );
    assert.doesNotMatch(choose, /setError\(errorText/);
  });

  test('lets go of it at the next choice, before the dialog opens', () => {
    assert.match(
      choose,
      /setFolderRefused\(''\);\s+try \{\s+await chooseSaveFolder\(/,
    );
  });

  test('lets go of it as a folder that was taken is told, from any pane', () => {
    assert.match(
      preferences,
      /const showSaveFolder = \(words: string\) => \{\s+setFolderRefused\(''\);\s+setSettings\(\(now\) => withSaveFolder\(now, words\)\);\s+\};/,
    );
  });

  test('the row is given it, under the folder’s words', () => {
    assert.match(
      preferences,
      /<Row\s+label="Download Folder"\s+note=\{\s+<SaveFolderNote\s+words=\{settings\.downloadDir\}\s+refused=\{folderRefused\}\s+\/>\s+\}\s+>/,
    );
  });
});
