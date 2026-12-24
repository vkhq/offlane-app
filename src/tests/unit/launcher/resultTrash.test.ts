// SPDX-License-Identifier: GPL-3.0-or-later
// What the launcher does once a file under Recent Outputs was asked to go to
// the Trash: it lists the results again, so one that went leaves the list,
// and says whole why one was left, or that it was gone already.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import type { RunResult } from 'offlane-core/shared/launcher/types';
import { leftNote, RESULT_GONE } from 'offlane-core/shared/results';
import {
  noteOf,
  noteTime,
  SLOW_NOTE_MS,
} from '../../../shared/launcher/footerNote';
import {
  listsResultsAgain,
  trashesResult,
  trashRefused,
} from '../../../shared/launcher/resultTrash';

const output = { source: 'output' } as const;
const done = { kind: 'done', hide: false } as const;

describe('a result asked to go to the Trash from the launcher', () => {
  test('is listed again once the move was tried, whatever came of it', () => {
    const left = leftNote({ moved: 0, changed: 1, unknown: 0 });
    assert.ok(left);
    const results: RunResult[] = [
      { ...done, toast: 'Moved to Trash' },
      { ...done, toast: left, slow: true, whole: true },
    ];
    for (const result of results) {
      assert.equal(listsResultsAgain(output, 'trash', result), true);
    }
  });

  test('is not while it is only asked about', () => {
    assert.equal(
      listsResultsAgain(output, 'trash', { ...done, confirm: true }),
      false,
    );
  });

  test('nothing else a row does lists them again', () => {
    assert.equal(listsResultsAgain(output, 'copy-file', done), false);
    assert.equal(listsResultsAgain({ source: 'app' }, 'open', done), false);
    assert.equal(trashesResult(output, 'open'), false);
    assert.equal(trashesResult({ source: 'file' }, 'trash'), false);
  });

  test('why it was left, or that it is gone, is a note drawn whole', () => {
    const left = leftNote({ moved: 0, changed: 0, unknown: 1 });
    assert.ok(left);
    // Left: the core answers, and asks for it to be drawn whole.
    const said = noteOf({ ...done, toast: left, slow: true, whole: true });
    assert.deepEqual(said, { text: left, slow: true, whole: true });
    // Gone: the core's answer is an error, whose sentence is as whole.
    const gone = trashRefused(RESULT_GONE);
    assert.deepEqual(gone, { text: RESULT_GONE, slow: true, whole: true });
    assert.equal(noteTime(gone), SLOW_NOTE_MS);
  });

  test('is how the launcher’s run goes on, answered or refused', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const run = app.slice(
      app.indexOf('const run = ('),
      app.indexOf('const jobAction = ('),
    );
    const [answered, refused] = run.split('.catch((error) =>');
    assert.match(
      answered,
      /if \(listsResultsAgain\(item, chosen, result\)\) listAgain\(\);/,
    );
    assert.match(
      refused,
      /if \(trashesResult\(item, chosen\)\) \{\s*setNote\(trashRefused\(reason\)\);[^}]*listAgain\(\);/,
    );
    // Not for a panel that hid while the file went: main has forgotten its
    // rows, and it searches afresh as it shows.
    assert.match(
      app,
      /const listAgain = \(\) => \{\s*if \(panelShown\.current\) setSearchAgain\(/,
    );
    assert.doesNotMatch(run, /setSearchAgain\(/);
  });
});
