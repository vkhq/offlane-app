// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import {
  type SaveTarget,
  type SaveWhy,
  saveTargets,
} from 'offlane-core/shared/saveTargets';
import { SAVE_FOLDER_NAME } from 'offlane-core/shared/saveFolder';
import {
  savedLine,
  savedLines,
  noteWithoutFolder,
  savesToLine,
  saysWhere,
} from '../../shared/savesTo';

const require = createRequire(import.meta.url);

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

describe('why a finished result was saved away from its original', () => {
  test('each reason names the Download Folder and why', () => {
    const lines: Partial<Record<SaveWhy, string>> = {
      link: 'Saved in your Download Folder: a link has no folder.',
      download: 'Saved in your Download Folder: the download is there.',
      pasted:
        'Saved in your Download Folder: the original is in a temporary folder.',
      capture:
        'Saved in your Download Folder: Offlane deletes captures later, with what is beside them.',
      recording:
        'Saved in your Download Folder: Offlane keeps the recording only a while.',
      unwritable:
        'Saved in your Download Folder: Offlane can’t save in that folder.',
      split:
        'Saved in your Download Folder: the files are in different folders.',
    };
    for (const [why, line] of Object.entries(lines) as [SaveWhy, string][]) {
      assert.equal(
        savedLine({ savedTo: 'download-folder', savedWhy: why }),
        line,
        why,
      );
    }
  });

  test('every reason the core can give is worded or left out on purpose', () => {
    // A reason the core adds later fails here until it is worded, or said
    // to need no line.
    const said: SaveWhy[] = [
      'link',
      'download',
      'pasted',
      'capture',
      'recording',
      'unwritable',
      'split',
    ];
    const unsaid: SaveWhy[] = ['setting', 'in-place'];
    const schema = JSON.parse(
      readFileSync(
        require.resolve('offlane-core/dist/core-api.schema.json'),
        'utf8',
      ),
    ) as {
      $defs: { SavedPlace: { properties: { savedWhy: { enum: string[] } } } };
    };
    assert.deepEqual(
      [...schema.$defs.SavedPlace.properties.savedWhy.enum].sort(),
      [...said, ...unsaid].sort(),
    );
    for (const why of said) {
      assert.notEqual(
        savedLine({ savedTo: 'download-folder', savedWhy: why }),
        null,
        why,
      );
    }
  });

  test('nothing when Save Results chose the Download Folder', () => {
    assert.equal(
      savedLine({ savedTo: 'download-folder', savedWhy: 'setting' }),
      null,
    );
  });

  test('nothing when the result is beside its original', () => {
    assert.equal(savedLine({ savedTo: 'beside' }), null);
    assert.equal(savedLine({ savedTo: 'beside', savedWhy: 'in-place' }), null);
  });

  test('nothing in a recipe’s own folder, or where the core didn’t say', () => {
    assert.equal(savedLine({ savedTo: 'recipe-folder' }), null);
    assert.equal(savedLine({}), null);
    assert.equal(savedLine({ savedWhy: 'pasted' }), null);
  });

  test('a recipe run says a line shared by all its results once', () => {
    const pasted = {
      savedTo: 'download-folder',
      savedWhy: 'pasted',
    } as const;
    const line =
      'Saved in your Download Folder: the original is in a temporary folder.';
    assert.deepEqual(savedLines([pasted, pasted], 2), {
      each: [null, null],
      all: line,
    });
    assert.deepEqual(savedLines([pasted], 1), { each: [line], all: null });
    assert.deepEqual(savedLines([pasted, { savedTo: 'beside' }], 2), {
      each: [line, null],
      all: null,
    });
    assert.deepEqual(
      savedLines(
        [
          { savedTo: 'download-folder', savedWhy: 'setting' },
          { savedTo: 'download-folder', savedWhy: 'setting' },
        ],
        2,
      ),
      { each: [null, null], all: null },
    );
    // Not told yet, or told for fewer than it saved: nothing for those.
    assert.deepEqual(savedLines(undefined, 2), {
      each: [null, null],
      all: null,
    });
    assert.deepEqual(savedLines([pasted], 2), {
      each: [line, null],
      all: null,
    });
  });
});

describe('a run’s note that already says where its result went', () => {
  // The core's own notes, as the pinned core declares them: its list isn't
  // shared, so a note it adds or rewords fails here rather than being said
  // twice on a card.
  const declared = readFileSync(
    require.resolve('offlane-core/dist/types/src/tools/outputFolder.d.ts'),
    'utf8',
  );
  const notes: string[] = [...declared.matchAll(/_NOTE = "([^"]*)"/g)].map(
    ([, note]) => JSON.parse(`"${note}"`),
  );
  test('every one of the core’s folder notes is known, and taken out', () => {
    assert.equal(notes.length, 3);
    for (const note of notes) {
      assert.equal(saysWhere(note), true, note);
      // Alone, nothing is left of it; with more, the rest stays, whole.
      assert.equal(noteWithoutFolder(note), undefined, note);
      assert.equal(
        noteWithoutFolder(`${note} Some fonts were swapped.`),
        'Some fonts were swapped.',
        note,
      );
    }
  });

  test('taken out of a run that made nothing too', () => {
    // A PDF already as small as it gets: nothing went to the folder, so
    // saying it did would be untrue.
    for (const note of notes) {
      assert.equal(
        noteWithoutFolder(`${note} Already as small as it gets.`),
        'Already as small as it gets.',
        note,
      );
    }
  });

  test('other notes, or none, are left as they are', () => {
    assert.equal(saysWhere(undefined), false);
    assert.equal(saysWhere(''), false);
    assert.equal(saysWhere('Already as small as it gets.'), false);
    assert.equal(
      noteWithoutFolder('Already as small as it gets.'),
      'Already as small as it gets.',
    );
    assert.equal(noteWithoutFolder(undefined), undefined);
    assert.equal(noteWithoutFolder(''), '');
  });
});
