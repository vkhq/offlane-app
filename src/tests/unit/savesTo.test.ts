// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { type SaveTarget, saveTargets } from 'offlane-core/shared/saveTargets';
import { SAVE_FOLDER_NAME } from 'offlane-core/shared/saveFolder';
import { savesToLine } from '../../shared/savesTo';

/** The line for inputs going where `places` say, summed up as the core
 *  sums them up. */
const lineFor = (...places: Omit<SaveTarget<string>, 'input'>[]) =>
  savesToLine(
    saveTargets(places.map((place, at) => ({ input: `in${at}`, ...place }))),
  );

describe('where results will be saved, said before the run', () => {
  test('the Download Folder, by its own name, whatever the reason', () => {
    assert.equal(SAVE_FOLDER_NAME, 'Download Folder');
    assert.equal(
      lineFor({ to: 'download-folder', why: 'setting' }),
      'Saves to: Download Folder',
    );
    assert.equal(
      lineFor(
        { to: 'download-folder', why: 'setting' },
        { to: 'download-folder', why: 'setting' },
      ),
      'Saves to: Download Folder',
    );
    // Saved beside by the setting, but each always goes to the folder.
    for (const why of [
      'link',
      'download',
      'pasted',
      'capture',
      'recording',
      'unwritable',
    ] as const) {
      assert.equal(
        lineFor({ to: 'download-folder', why }),
        'Saves to: Download Folder',
      );
    }
  });

  test('beside the original, or the originals', () => {
    assert.equal(lineFor({ to: 'beside' }), 'Saves beside the original');
    assert.equal(
      lineFor({ to: 'beside' }, { to: 'beside' }),
      'Saves beside the originals',
    );
  });

  test('mixed: beside first, then which go to the Download Folder', () => {
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'beside' },
        { to: 'download-folder', why: 'capture' },
      ),
      'Beside the originals; the capture to the Download Folder',
    );
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'download-folder', why: 'capture' },
        { to: 'download-folder', why: 'capture' },
      ),
      'Beside the original; captures to the Download Folder',
    );
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'download-folder', why: 'link' },
        { to: 'download-folder', why: 'recording' },
        { to: 'download-folder', why: 'recording' },
      ),
      'Beside the original; the link and recordings to the Download Folder',
    );
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'download-folder', why: 'pasted' },
        { to: 'download-folder', why: 'pasted' },
      ),
      'Beside the original; pasted files to the Download Folder',
    );
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'download-folder', why: 'unwritable' },
        { to: 'download-folder', why: 'unwritable' },
      ),
      'Beside the original; files in read-only folders to the Download Folder',
    );
  });

  test('mixed with more kinds than the line can name: "the rest"', () => {
    assert.equal(
      lineFor(
        { to: 'beside' },
        { to: 'download-folder', why: 'link' },
        { to: 'download-folder', why: 'capture' },
        { to: 'download-folder', why: 'pasted' },
      ),
      'Beside the original; the rest to the Download Folder',
    );
    // A reason that says nothing of what the input is.
    assert.equal(
      lineFor({ to: 'beside' }, { to: 'download-folder', why: 'split' }),
      'Beside the original; the rest to the Download Folder',
    );
    assert.equal(
      lineFor({ to: 'beside' }, { to: 'download-folder' }),
      'Beside the original; the rest to the Download Folder',
    );
  });

  test('a recipe’s own folder', () => {
    assert.equal(
      lineFor({ to: 'recipe-folder' }),
      'Saves to the recipe’s folder',
    );
    assert.equal(
      lineFor(
        { to: 'recipe-folder' },
        { to: 'download-folder', why: 'capture' },
      ),
      'To the recipe’s folder; the capture to the Download Folder',
    );
  });

  test('nothing to say: no inputs, or files changed where they are', () => {
    assert.equal(savesToLine({ items: [], summary: 'mixed' }), null);
    assert.equal(lineFor({ to: 'beside', why: 'in-place' }), null);
    assert.equal(
      lineFor(
        { to: 'beside', why: 'in-place' },
        { to: 'beside', why: 'in-place' },
      ),
      null,
    );
  });
});
