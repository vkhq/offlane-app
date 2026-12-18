// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Script Commands: where Choose… opens the scripts
// folder's dialog, and the folder its row says Offlane suggests.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  SCRIPTS_IN_FOLDER,
  scriptsChooserStart,
  scriptsInFolder,
  scriptsSuggestedWords,
} from '../../../shared/launcher/scriptsFolder';

const FOLDER = '/Users/someone/Offlane';
const CHOSEN = '/Users/someone/bin/launcher';

describe('where Choose… opens', () => {
  test('at the Offlane folder’s own scripts folder, where one is in use', () => {
    assert.equal(SCRIPTS_IN_FOLDER, 'support/scripts');
    assert.equal(
      scriptsChooserStart(FOLDER, CHOSEN),
      `${FOLDER}/support/scripts`,
    );
    assert.equal(
      scriptsChooserStart(`${FOLDER}/`, null),
      `${FOLDER}/support/scripts`,
    );
  });

  test('else at the scripts folder in use', () => {
    assert.equal(scriptsChooserStart(null, CHOSEN), CHOSEN);
  });

  test('else where macOS chooses, and never at anything but a whole path', () => {
    assert.equal(scriptsChooserStart(null, null), undefined);
    for (const odd of [
      'Offlane',
      '~/Offlane',
      '',
      7,
      { path: FOLDER },
      `${FOLDER}\n`,
      `/${'a'.repeat(5000)}`,
    ]) {
      assert.equal(scriptsChooserStart(odd, odd), undefined, String(odd));
    }
  });
});

describe('the folder the row says Offlane suggests', () => {
  test('is the Offlane folder’s own scripts folder, by its words', () => {
    assert.equal(
      scriptsSuggestedWords('~/Offlane'),
      'Offlane suggests ~/Offlane/support/scripts, in your Offlane folder, so your scripts come along when you copy it.',
    );
    assert.match(
      scriptsSuggestedWords('/Volumes/Work/Offlane', false),
      /suggests \/Volumes\/Work\/Offlane\/support\/scripts/,
    );
  });

  test('is not said with no Offlane folder, or where it is the one in use', () => {
    assert.equal(scriptsSuggestedWords(null), '');
    assert.equal(scriptsSuggestedWords(''), '');
    assert.equal(scriptsSuggestedWords('~/Offlane', true), '');
  });
});

describe('whether the scripts folder in use is the Offlane folder’s own', () => {
  test('is so only where the two paths are the same, whole', () => {
    assert.equal(scriptsInFolder(FOLDER, `${FOLDER}/support/scripts`), true);
    assert.equal(
      scriptsInFolder(`${FOLDER}/`, `${FOLDER}/support/scripts/`),
      true,
    );
  });

  test('a folder of the same names on another disk is not it', () => {
    // The folder in use is at home; the scripts are in an old copy of it
    // on another disk, whose path ends the same way.
    assert.equal(
      scriptsInFolder(
        FOLDER,
        '/Volumes/Work/Users/someone/Offlane/support/scripts',
      ),
      false,
    );
    assert.equal(
      scriptsInFolder(FOLDER, '/Volumes/Work/Offlane/support/scripts'),
      false,
    );
    assert.equal(
      scriptsInFolder('/Volumes/Work/Offlane', `${FOLDER}/support/scripts`),
      false,
    );
    // Nor anything inside it, or a folder whose name only starts the same.
    assert.equal(
      scriptsInFolder(FOLDER, `${FOLDER}/support/scripts/old`),
      false,
    );
    assert.equal(scriptsInFolder(FOLDER, `${FOLDER}/support/scripts2`), false);
  });

  test('is not, where either isn’t known as a whole path', () => {
    for (const [folder, scripts] of [
      [null, `${FOLDER}/support/scripts`],
      [FOLDER, null],
      [FOLDER, '~/Offlane/support/scripts'],
      ['~/Offlane', '~/Offlane/support/scripts'],
      [FOLDER, 7],
    ] as [unknown, unknown][]) {
      assert.equal(scriptsInFolder(folder, scripts), false, String(scripts));
    }
  });
});
