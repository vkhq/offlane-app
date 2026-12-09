import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CANT_WATCH_WINDOWS } from 'offlane-core/shared/launcher/lastWindow';
import {
  DISMISS_NOTE,
  keepNote,
  NEEDS_ACCESSIBILITY,
  switchNote,
} from '../../../shared/launcher/macSwitches';

describe('what a Mac-wide switch’s row says', () => {
  test('off, or on and working: what it does, and nothing to allow', () => {
    assert.deepEqual(switchNote({ missing: [] }, DISMISS_NOTE), {
      text: DISMISS_NOTE,
      wrong: false,
      allow: false,
    });
  });

  test('waiting for Accessibility: says so, and offers System Settings', () => {
    assert.deepEqual(switchNote({ missing: ['accessibility'] }, DISMISS_NOTE), {
      text: NEEDS_ACCESSIBILITY,
      wrong: true,
      allow: true,
    });
  });

  test('unable to work on this Mac: why, with nothing to allow', () => {
    assert.deepEqual(
      switchNote({ missing: [], problem: CANT_WATCH_WINDOWS }, DISMISS_NOTE),
      { text: CANT_WATCH_WINDOWS, wrong: true, allow: false },
    );
  });

  test('a problem is said before a missing permission, which wouldn’t help', () => {
    const problem =
      'This version of macOS lays notifications out in a way Offlane doesn’t know.';
    assert.deepEqual(
      switchNote({ missing: ['accessibility'], problem }, DISMISS_NOTE),
      { text: problem, wrong: true, allow: false },
    );
  });
});

describe('the apps that stay open', () => {
  test('none yet: what adding one does', () => {
    assert.equal(
      keepNote([]),
      'Apps added here stay open when their last window closes.',
    );
  });

  test('some: each by name, in the order kept', () => {
    assert.equal(
      keepNote([{ name: 'Preview' }, { name: 'TextEdit' }]),
      'These stay open when their last window closes: Preview, TextEdit.',
    );
  });
});
