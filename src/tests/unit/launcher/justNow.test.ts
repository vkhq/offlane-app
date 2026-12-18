// The Just Now row's ⌘K actions, and when the row goes: dismissed, or once
// its file has been moved to the Trash.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ActionDescriptor } from 'offlane-core/shared/launcher/types';
import {
  DISMISS_JUST_NOW,
  goneAfter,
  justNowActions,
} from '../../../shared/launcher/justNow';

/** A file's actions as main gives them, in their groups. */
const fileActions: ActionDescriptor[] = [
  { id: 'open', title: 'Open', group: 'main', shortcut: '↵' },
  { id: 'reveal', title: 'Show in Finder', group: 'file' },
  { id: 'copy-path', title: 'Copy Path', group: 'file' },
  { id: 'trash', title: 'Move to Trash', group: 'danger', destructive: true },
];

describe('the Just Now row’s ⌘K actions', () => {
  test('offer Dismiss, last of the row’s own, before those on its file', () => {
    assert.deepEqual(
      justNowActions(fileActions).map(({ id }) => id),
      ['open', 'dismiss', 'reveal', 'copy-path', 'trash'],
    );
    const dismiss = justNowActions(fileActions)[1];
    assert.equal(dismiss.title, 'Dismiss');
    assert.equal(dismiss.group, 'main');
    // Never asked for twice, nor shown in red: nothing is lost by it.
    assert.equal(dismiss.destructive, undefined);
  });

  test('offer it once, however often they are given', () => {
    const twice = justNowActions(justNowActions(fileActions));
    assert.equal(twice.filter(({ id }) => id === 'dismiss').length, 1);
  });

  test('offer it last when all are the row’s own, and alone when none are', () => {
    assert.deepEqual(
      justNowActions(fileActions.slice(0, 1)).map(({ id }) => id),
      ['open', 'dismiss'],
    );
    assert.deepEqual(justNowActions([]), [DISMISS_JUST_NOW]);
  });

  test('leave what main gave as it was', () => {
    const given = [...fileActions];
    justNowActions(given);
    assert.deepEqual(given, fileActions);
  });
});

describe('the Just Now row after an action', () => {
  test('goes once its file is in the Trash', () => {
    assert.equal(
      goneAfter('trash', { kind: 'done', hide: false, toast: 'Moved' }),
      true,
    );
  });

  test('stays while the Trash is only asked about', () => {
    assert.equal(
      goneAfter('trash', { kind: 'done', hide: false, confirm: true }),
      false,
    );
  });

  test('stays after anything that leaves its file where it is', () => {
    for (const action of [
      'open',
      'reveal',
      'copy-path',
      'quick-look',
    ] as const) {
      assert.equal(goneAfter(action, { kind: 'done', hide: false }), false);
    }
    assert.equal(
      goneAfter('trash', { kind: 'push', viewId: 'v', view: {} as never }),
      false,
    );
  });
});
