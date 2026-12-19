// SPDX-License-Identifier: GPL-3.0-or-later
// A run that ended well with a note that warns keeps its warning once its
// card goes and it is a row under Just Finished, as the card drew it: the
// warning's mark on amber, never the plain green tick.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { finishedItem } from 'offlane-core/shared/launcher/finished';
import { otherArt } from '../../../renderer/launcher/rowArt';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { runArt } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

/** A run's row, as main sends it under Just Finished. */
const row = (detail: string, state: 'done' | 'failed' = 'done') =>
  finishedItem({
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Converted note.docx',
    detail,
    state,
    made: state === 'done' ? 1 : 0,
    endedAt: 0,
    carded: false,
    seen: false,
    retry: state === 'failed',
  });

describe('a run’s row under Just Finished', () => {
  test('warns, as its card did, where its note says something was left out', () => {
    const warned = row(
      'Saved as note.pdf (2 MB). Its pictures couldn’t be brought in, so they were left out.',
    );
    assert.equal(runArt(warned), otherArt.warned);
    assert.equal(otherArt.warned.tile, 'clipboard');
  });

  test('a plain tick for a note that doesn’t warn, and red for a failure', () => {
    assert.equal(runArt(row('Saved as note.pdf (2 MB).')), otherArt.done);
    assert.equal(
      runArt(row('Saved as skipped intro.mov (4.2 MB).')),
      otherArt.done,
    );
    assert.equal(
      runArt(
        row('Some pictures were left out. It couldn’t be read.', 'failed'),
      ),
      otherArt.failed,
    );
  });

  test('the warning is drawn as the failure’s mark, on another colour', () => {
    assert.deepEqual(otherArt.warned.marks, otherArt.failed.marks);
    assert.notEqual(otherArt.warned.tile, otherArt.failed.tile);
  });
});
