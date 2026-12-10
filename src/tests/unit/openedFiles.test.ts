import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';

import { GATHER_MS, OpenedFiles } from '../../main/openedFiles';

describe('files opened with the app', () => {
  test('gathered, and handed over together once it is ready', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const given: string[][] = [];
      const opened = new OpenedFiles();
      assert.equal(opened.pending(), false);
      opened.add('/a');
      opened.add('/b');
      mock.timers.tick(GATHER_MS * 5);
      assert.equal(given.length, 0);
      // Waiting as the app starts, which then leaves the window to them.
      assert.equal(opened.pending(), true);
      opened.ready((files) => void given.push(files));
      opened.add('/c');
      mock.timers.tick(GATHER_MS - 1);
      opened.add('/a');
      mock.timers.tick(GATHER_MS - 1);
      assert.equal(given.length, 0);
      mock.timers.tick(1);
      assert.deepEqual(given, [['/a', '/b', '/c']]);
      assert.equal(opened.pending(), false);
      // Later ones are another lot.
      opened.add('/d');
      mock.timers.tick(GATHER_MS);
      assert.deepEqual(given[1], ['/d']);
      mock.timers.tick(GATHER_MS * 5);
      assert.equal(given.length, 2);
    } finally {
      mock.timers.reset();
    }
  });
});
