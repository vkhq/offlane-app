// The sidebar's list keeps its scroll where the person left it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sidebarList } from '../../renderer/components/sidebarRow';

describe('the sidebar’s list', () => {
  test('never moves its own scroll as its rows change', () => {
    // A run moves its tool to the top of Recents: with the browser's
    // scroll anchoring the list would slide by a row under the person.
    assert.ok(sidebarList.split(' ').includes('[overflow-anchor:none]'));
  });

  test('still scrolls', () => {
    assert.ok(sidebarList.split(' ').includes('overflow-y-auto'));
  });
});
