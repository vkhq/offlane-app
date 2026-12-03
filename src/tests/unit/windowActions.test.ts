// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  dialogKey,
  dropToolOf,
  moveSelection,
} from '../../renderer/components/dropActions';
import { rowFiles, windowStep } from 'offlane-core/shared/launcher/window';

describe('the dialog of what can be done', () => {
  test('a row opens with its files, joined ones by name', () => {
    const given = ['clip 10.mov', 'clip 2.mov', 'song.mp3'];
    assert.deepEqual(
      rowFiles({ files: [0, 1], byName: true }, given, (name) => name),
      ['clip 2.mov', 'clip 10.mov'],
    );
    assert.deepEqual(
      rowFiles({}, given, (name) => name),
      given,
    );
    // A place it wasn't given is left out.
    assert.deepEqual(
      rowFiles({ files: [2, 7] }, given, (name) => name),
      ['song.mp3'],
    );
  });

  test('a toolkit missing still opens its tool, where it is installed', () => {
    assert.deepEqual(
      windowStep({
        blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
      }),
      { step: 'open' },
    );
    assert.deepEqual(windowStep({}), { step: 'open' });
  });

  test('a drop on a tool’s card or link is for that tool', () => {
    const ids = new Set(['trim-video']);
    assert.equal(
      dropToolOf('/main_window/trim-video', '/main_window', ids),
      'trim-video',
    );
    assert.equal(dropToolOf('/main_window/history', '/main_window', ids), null);
    assert.equal(
      dropToolOf('/main_window/settings/x', '/main_window', ids),
      null,
    );
    assert.equal(dropToolOf('https://x/trim-video', '/main_window', ids), null);
    assert.equal(dropToolOf(null, '/main_window', ids), null);
  });

  test('Esc and ⌘W close it alone; arrows and ↵ choose', () => {
    const press = (key: string, code: string, more = {}) =>
      dialogKey({
        key,
        code,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        ...more,
      });
    assert.equal(press('Escape', 'Escape'), 'close');
    assert.equal(press('w', 'KeyW', { metaKey: true }), 'close');
    assert.equal(press('w', 'KeyW'), null);
    assert.equal(press('W', 'KeyW', { metaKey: true, shiftKey: true }), null);
    assert.equal(press('ArrowDown', 'ArrowDown'), 'down');
    assert.equal(press('ArrowUp', 'ArrowUp'), 'up');
    assert.equal(press('Enter', 'Enter'), 'pick');
    assert.equal(press('Enter', 'Enter', { metaKey: true }), null);
    assert.equal(press('a', 'KeyA'), null);
    assert.equal(moveSelection(0, -1, 3), 2);
    assert.equal(moveSelection(2, 1, 3), 0);
    assert.equal(moveSelection(0, 1, 0), 0);
  });
});
