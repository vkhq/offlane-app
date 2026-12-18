// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Launcher › Script Commands: where Choose… opens the scripts
// folder's dialog, and the folder its row says Offlane suggests.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  SCRIPTS_IN_FOLDER,
  scriptsChooserStart,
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
      scriptsSuggestedWords('~/Offlane', CHOSEN),
      /suggests ~\/Offlane\/support\/scripts/,
    );
  });

  test('is not said with no Offlane folder, or where it is the one in use', () => {
    assert.equal(scriptsSuggestedWords(null), '');
    assert.equal(scriptsSuggestedWords(''), '');
    assert.equal(
      scriptsSuggestedWords('~/Offlane', `${FOLDER}/support/scripts`),
      '',
    );
    assert.equal(
      scriptsSuggestedWords(
        '/Volumes/Work/Offlane',
        '/Volumes/Work/Offlane/support/scripts/',
      ),
      '',
    );
  });
});
