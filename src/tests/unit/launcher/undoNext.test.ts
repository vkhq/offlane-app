// SPDX-License-Identifier: GPL-3.0-or-later
// What ⌘Z would undo now, as the core tells the panel: the page keeps only
// the core's answers, and nothing to undo for anything else.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { sameUndoNext, type UndoNext } from 'offlane-core/shared/launcher/undo';
import { PAGE_EVENTS } from '../../../main/ipc/pages';
import {
  NOTHING_TO_UNDO,
  UNDO_NEXT_IPC,
  undoNextOf,
} from '../../../shared/launcher/undoNext';

const UNTIL = 1_766_000_010_000;

const app = readFileSync(
  path.join(import.meta.dirname, '../../../renderer/launcher/LauncherApp.tsx'),
  'utf8',
);

describe('what ⌘Z would undo now', () => {
  test('is heard by the launcher’s page alone', () => {
    assert.equal(UNDO_NEXT_IPC.changed, 'launcher:undo-next');
    assert.equal(PAGE_EVENTS[UNDO_NEXT_IPC.changed], 'launcher');
  });

  test('each of the core’s answers is kept as it came', () => {
    const answers: UndoNext[] = [
      { what: null, until: null },
      { what: 'hide', until: UNTIL },
      { what: 'quickAdd', until: UNTIL },
      { what: 'run', runId: 'run-1', until: UNTIL },
    ];
    for (const answer of answers) {
      const kept = undoNextOf(answer);
      assert.deepEqual(kept, answer);
      assert.ok(sameUndoNext(kept, answer));
    }
  });

  test('only the parts a note reads are kept', () => {
    assert.deepEqual(
      undoNextOf({ what: 'hide', until: UNTIL, runId: 'r', path: '/Users/a' }),
      { what: 'hide', until: UNTIL },
    );
    assert.deepEqual(
      undoNextOf({ what: 'run', runId: 'r', until: UNTIL, extra: 1 }),
      { what: 'run', runId: 'r', until: UNTIL },
    );
  });

  test('anything else is nothing to undo', () => {
    for (const data of [
      undefined,
      null,
      'run',
      42,
      [],
      {},
      { what: 'hide' },
      { what: 'hide', until: null },
      { what: 'hide', until: '1766000010000' },
      { what: 'hide', until: Number.NaN },
      { what: 'hide', until: Number.POSITIVE_INFINITY },
      { what: 'hide', until: -1 },
      { what: 'run', until: UNTIL },
      { what: 'run', runId: '', until: UNTIL },
      { what: 'run', runId: 7, until: UNTIL },
      { what: 'run', runId: 'r'.repeat(201), until: UNTIL },
      { what: 'trash', until: UNTIL },
      { what: '__proto__', until: UNTIL },
    ]) {
      assert.deepEqual(undoNextOf(data), NOTHING_TO_UNDO, JSON.stringify(data));
    }
  });

  test('outlasts a hide, as the core tells it only when it changes', () => {
    // A Quick Add can still be undone after the panel hides and shows
    // again, and the core doesn't tell the same answer twice, so the page
    // would think there is nothing to undo if it forgot on hiding.
    // Set only as the core says, and never cleared as the panel hides.
    const uses = app.match(/\bsetUndoNext\b/g) ?? [];
    assert.equal(uses.length, 2, 'only what the core says is kept');
    assert.match(app, /\[undoNext, setUndoNext\] = useState/);
    assert.match(app, /onUndoNext\(setUndoNext\)/);
  });

  test('nothing to undo can’t be changed by whoever holds it', () => {
    assert.ok(Object.isFrozen(NOTHING_TO_UNDO));
  });
});
