// What a toolkit's card asks before it removes a toolkit.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { removeToolkitWords } from '../../renderer/components/toolkitWords';

describe('removing a toolkit', () => {
  test('is asked first, naming it and the room it gives back', () => {
    const words = removeToolkitWords({
      name: 'Documents',
      installed: {
        variant: 'standard',
        version: '1',
        size: 450 * 1024 * 1024,
        source: 'user',
      },
    });
    assert.equal(words.title, 'Remove the Documents Toolkit?');
    assert.match(words.body, /^Removing it frees 450\.0 MB\. /);
    assert.equal(words.confirm, 'Remove');
    assert.equal(words.keep, 'Cancel');
  });

  test('says nothing of its size when that isn’t known', () => {
    const { body } = removeToolkitWords({
      name: 'Media',
      installed: { variant: 'lgpl', version: '1', size: null, source: 'user' },
    });
    assert.doesNotMatch(body, /frees|MB/);
    assert.match(body, /won’t work until it’s installed again/);
  });
});
