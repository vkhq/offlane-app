import assert from 'node:assert/strict';
import { test } from 'node:test';

import { menuLines } from '../../../main/ipc/contextMenu';

test('items and dividers are kept, each item on unless it says not', () => {
  assert.deepEqual(
    menuLines([
      { id: 'open', label: 'Open' },
      null,
      { id: 'remove', label: 'Remove', enabled: false },
    ]),
    [
      { id: 'open', label: 'Open', enabled: true },
      null,
      { id: 'remove', label: 'Remove', enabled: false },
    ],
  );
});

test('anything else from the page is refused', () => {
  const item = { id: 'a', label: 'A' };
  for (const given of [
    undefined,
    null,
    'Open',
    {},
    [],
    Array.from({ length: 41 }, () => item),
    [{ id: '', label: 'A' }],
    [{ id: 'a', label: '' }],
    [{ id: 'a'.repeat(65), label: 'A' }],
    [{ id: 'a', label: 'A'.repeat(201) }],
    [{ id: 'a', label: 'A', enabled: 'yes' }],
    [{ id: 1, label: 'A' }],
    [['a', 'A']],
    ['divider'],
  ]) {
    assert.throws(
      () => menuLines(given),
      /Invalid menu/,
      JSON.stringify(given),
    );
  }
});
