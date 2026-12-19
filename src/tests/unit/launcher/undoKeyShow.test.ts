// SPDX-License-Identifier: GPL-3.0-or-later
// ⌘Z in the search field is the launcher's from the moment the panel shows
// until something is typed in it: what was typed before the panel hid
// isn't the field's to take back now, and a field with nothing to take
// back would do nothing and say nothing. The launcher's ⌘Z always answers,
// if only that there is nothing to undo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { UNDO_KEY_MS, type UndoNext } from 'offlane-core/shared/launcher/undo';
import { undoHint } from '../../../shared/launcher/undoHint';
import { undoKeyIsLaunchers } from '../../../shared/launcher/undoKey';

const T = 1_766_000_000_000;

describe('⌘Z as the panel shows', () => {
  test('is the launcher’s before anything is typed, whatever the field holds', () => {
    // Text kept from before the panel hid, just typed then.
    assert.ok(
      undoKeyIsLaunchers({
        typed: true,
        sinceEditMs: 300,
        sinceHideMs: null,
        typedThisShow: false,
      }),
    );
    // An empty field, typed in just before the panel hid.
    assert.ok(
      undoKeyIsLaunchers({
        typed: false,
        sinceEditMs: 300,
        sinceHideMs: null,
        typedThisShow: false,
      }),
    );
  });

  test('is the field’s again once something is typed this show', () => {
    assert.ok(
      !undoKeyIsLaunchers({
        typed: true,
        sinceEditMs: UNDO_KEY_MS * 2,
        sinceHideMs: null,
        typedThisShow: true,
      }),
    );
    assert.ok(
      !undoKeyIsLaunchers({
        typed: false,
        sinceEditMs: 300,
        sinceHideMs: null,
        typedThisShow: true,
      }),
    );
  });

  test('a run’s card says ⌘Z undoes it as the panel shows with text kept', () => {
    const next: UndoNext = {
      what: 'run',
      runId: 'run-1',
      until: T + UNDO_KEY_MS,
    };
    const facts = {
      next,
      now: T + 500,
      typed: true,
      lastEdit: 0,
      lastHide: null,
      keys: 'search' as const,
      pressed: [],
      shown: ['run-1'],
    };
    assert.equal(undoHint(facts).runId, 'run-1');
    // Typing again this show gives ⌘Z back to the field, and the card
    // says nothing.
    assert.equal(undoHint({ ...facts, lastEdit: T + 400 }).runId, null);
  });

  test('the page forgets typing as each show begins, and says so to ⌘Z', () => {
    // The launcher's page can't be drawn here (it bundles every tool), so
    // its source is read.
    const page = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const shown = page.slice(
      page.indexOf('return window.launcher.onShown((shown) => {'),
      page.indexOf('flushSync(', page.indexOf('launcherTrace().shown();')),
    );
    assert.match(shown, /lastEdit\.current = 0;/);
    assert.match(
      page,
      /undoKeyIsLaunchers\(\{[^}]*typedThisShow: lastEdit\.current !== 0,\s*\}\)/,
    );
  });
});
