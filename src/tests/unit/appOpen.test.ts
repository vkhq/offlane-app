// SPDX-License-Identifier: GPL-3.0-or-later
// What the core passes on to open (`app:open`): Offlane opened again, a
// link or files, each checked before it goes where it would have gone had
// macOS handed it to the app; and a page the native launcher opened, checked
// before it opens as one picked in the app's own launcher does.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { followAppOpen, pageRequestOf } from '../../main/appOpen';

const setUp = () => {
  const done: unknown[] = [];
  const actions = {
    reopen: () => void done.push('reopen'),
    link: (url: string) => void done.push({ link: url }),
    files: (files: string[]) => void done.push({ files }),
    page: (request: unknown) => void done.push({ page: request }),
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

const ITEM = {
  kind: 'saved-file',
  token: 'tok-1',
  name: 'job1.mp4',
  size: 1234,
  type: 'video/mp4',
};

test('a page opens as one picked in the app’s own launcher', () => {
  const { done, follow } = setUp();
  const request = {
    path: '/video-to-gif',
    items: [ITEM],
    values: { fps: 12, loop: true, size: 'medium' },
    background: false,
    start: true,
    link: 'https://example.com/v',
    from: 'Finder',
  };
  assert.equal(follow({ kind: 'page', request }), true);
  assert.deepEqual(done, [
    {
      page: {
        path: '/video-to-gif',
        items: [ITEM],
        values: { fps: 12, loop: true, size: 'medium' },
        start: true,
        link: 'https://example.com/v',
        from: 'Finder',
      },
    },
  ]);
  // A route alone: History, Settings.
  assert.equal(follow({ kind: 'page', request: { path: '/history' } }), true);
  assert.deepEqual(done[1], { page: { path: '/history' } });
  // A tab behind is said, for the window not to come forward.
  follow({
    kind: 'page',
    request: { path: '/compress-video', background: true },
  });
  assert.deepEqual(done[2], {
    page: { path: '/compress-video', background: true },
  });
});

test('only what an open request has reaches the page', () => {
  const request = pageRequestOf({
    path: '/history',
    via: 'link',
    extra: 'x',
    items: [{ ...ITEM, path: '/Users/a/job1.mp4' }],
  });
  assert.deepEqual(request, { path: '/history', items: [ITEM] });
});

test('a page that isn’t a route of the app is refused', () => {
  const { done, follow } = setUp();
  for (const path of [
    undefined,
    42,
    '',
    'history',
    'https://example.com/',
    '//example.com/x',
    '/history\n',
    '/a\u0000b',
    '/tab\tx',
    `/${'a'.repeat(3000)}`,
  ]) {
    assert.equal(
      follow({ kind: 'page', request: { path } }),
      false,
      String(path),
    );
  }
  assert.equal(follow({ kind: 'page' }), false);
  assert.equal(follow({ kind: 'page', request: '/history' }), false);
  assert.equal(follow({ kind: 'page', request: ['/history'] }), false);
  assert.deepEqual(done, []);
});

test('a page with files that aren’t held files is refused', () => {
  const { done, follow } = setUp();
  for (const items of [
    'a',
    {},
    ['/Users/a/job1.mp4'],
    [null],
    [{ ...ITEM, kind: 'file' }],
    [{ ...ITEM, token: '' }],
    [{ ...ITEM, token: 7 }],
    [{ ...ITEM, name: undefined }],
    [{ ...ITEM, size: -1 }],
    [{ ...ITEM, size: Number.NaN }],
    [{ ...ITEM, size: '12' }],
    [{ ...ITEM, type: null }],
    [ITEM, { ...ITEM, token: 'x'.repeat(300) }],
    Array.from({ length: 1001 }, () => ITEM),
  ]) {
    assert.equal(
      follow({ kind: 'page', request: { path: '/compress-pdf', items } }),
      false,
      JSON.stringify(items).slice(0, 60),
    );
  }
  assert.deepEqual(done, []);
});

test('a page with values that aren’t a plain object of values is refused', () => {
  const { done, follow } = setUp();
  for (const values of [
    null,
    'fps=12',
    [12],
    new Date(),
    new Map(),
    { fps: { nested: 1 } },
    { fps: [12] },
    { fps: null },
    { fps: Number.POSITIVE_INFINITY },
    { text: 'x'.repeat(200_000) },
  ]) {
    assert.equal(
      follow({ kind: 'page', request: { path: '/video-to-gif', values } }),
      false,
      String(values),
    );
  }
  assert.deepEqual(done, []);
});

test('a page with flags or text of the wrong type is refused', () => {
  const { done, follow } = setUp();
  for (const odd of [
    { background: 'yes' },
    { background: 1 },
    { start: 'true' },
    { link: 42 },
    { link: `https://${'x'.repeat(9000)}` },
    { from: false },
    { from: 'x'.repeat(300) },
  ]) {
    assert.equal(
      follow({ kind: 'page', request: { path: '/history', ...odd } }),
      false,
      JSON.stringify(odd).slice(0, 60),
    );
  }
  assert.deepEqual(done, []);
});
