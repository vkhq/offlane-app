import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { userName } from '../../main/userName';

describe('the person’s name for the sidebar', () => {
  const account = () => 'jo';

  test('their full name, when macOS gives one', async () => {
    const name = await userName({
      platform: 'darwin',
      lookup: async () => 'Jo Bloggs\n',
      account,
    });
    assert.equal(name, 'Jo Bloggs');
  });

  test('their account name when the lookup fails or gives nothing', async () => {
    const failing = await userName({
      platform: 'darwin',
      lookup: () => Promise.reject(new Error('no')),
      account,
    });
    const empty = await userName({
      platform: 'darwin',
      lookup: async () => '  \n',
      account,
    });
    assert.deepEqual([failing, empty], ['jo', 'jo']);
  });

  test('a lookup that stalls doesn’t hold anything up', async () => {
    const began = Date.now();
    const name = await userName({
      platform: 'darwin',
      lookup: () => new Promise<string>(() => {}),
      account,
      withinMs: 50,
    });
    assert.equal(name, 'jo');
    assert.ok(Date.now() - began < 2000);
  });

  test('elsewhere, the account name without a lookup', async () => {
    let asked = false;
    const name = await userName({
      platform: 'linux',
      lookup: async () => {
        asked = true;
        return 'Jo Bloggs';
      },
      account,
    });
    assert.equal(name, 'jo');
    assert.equal(asked, false);
  });
});
