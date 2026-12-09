// SPDX-License-Identifier: GPL-3.0-or-later
// What the core passes on to open (`app:open`): Offlane opened again, a
// link or files, each checked before it goes where it would have gone had
// macOS handed it to the app.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { followAppOpen } from '../../main/appOpen';

const setUp = () => {
  const done: unknown[] = [];
  const actions = {
    reopen: () => void done.push('reopen'),
    link: (url: string) => void done.push({ link: url }),
    files: (files: string[]) => void done.push({ files }),
  };
  return { done, follow: (data: unknown) => followAppOpen(data, actions) };
};

test('reopen shows the window', () => {
  const { done, follow } = setUp();
  assert.equal(follow({ kind: 'reopen' }), true);
  assert.deepEqual(done, ['reopen']);
});

test('a link goes where an offlane:// link goes; others are refused', () => {
  const { done, follow } = setUp();
  assert.equal(
    follow({ kind: 'link', url: 'offlane://open/trim-video' }),
    true,
  );
  assert.equal(follow({ kind: 'link', url: 'https://example.com/' }), false);
  assert.equal(follow({ kind: 'link', url: 42 }), false);
  assert.equal(
    follow({ kind: 'link', url: `offlane://${'x'.repeat(9000)}` }),
    false,
  );
  assert.deepEqual(done, [{ link: 'offlane://open/trim-video' }]);
});

test('files go where files opened with the app go, full paths only', () => {
  const { done, follow } = setUp();
  assert.equal(
    follow({
      kind: 'files',
      files: [
        '/Users/a/b.mov',
        'relative.mov',
        7,
        '/x\0y',
        `/${'a'.repeat(2000)}`,
      ],
    }),
    true,
  );
  assert.deepEqual(done, [{ files: ['/Users/a/b.mov'] }]);
  // None to take: nothing is done.
  assert.equal(follow({ kind: 'files', files: ['a.mov'] }), false);
  assert.equal(follow({ kind: 'files', files: 'a.mov' }), false);
  // At most as many as the core passes on.
  const many = Array.from({ length: 300 }, (_, i) => `/f${i}`);
  follow({ kind: 'files', files: many });
  assert.equal((done[1] as { files: string[] }).files.length, 256);
});

test('anything else is left alone', () => {
  const { done, follow } = setUp();
  for (const odd of [null, 'reopen', [], {}, { kind: 'quit' }]) {
    assert.equal(follow(odd), false);
  }
  assert.deepEqual(done, []);
});
