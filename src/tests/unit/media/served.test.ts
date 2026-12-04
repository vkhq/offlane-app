// SPDX-License-Identifier: GPL-3.0-or-later
// Playing files with the core in its own process: the core's answer is
// checked and split, the page is given a URL and never a path, and only a
// file made playable for a page is served to that page, in byte ranges, as
// the core's own player serves it in one process.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import {
  checkPrepared,
  idOfUrl,
  mediaType,
  mediaUrl,
  rangeOf,
  ServedMedia,
} from '../../../main/media/served';

/** An answer to `media.prepare`, as the core gives it. */
const answer = (file: string, id = 'file-abc') => ({
  url: `media://job/${id}?v=x`,
  prepared: 'direct',
  aspect: 16 / 9,
  size: { width: 1920, height: 1080 },
  audioTracks: [],
  audioTrack: 0,
  subtitles: [],
  id,
  path: file,
});

describe('the core’s answer', () => {
  test('the page’s part has no path and no id; main keeps both', () => {
    const { id, path: file, source } = checkPrepared(answer('/a/b.mp4'));
    assert.equal(id, 'file-abc');
    assert.equal(file, '/a/b.mp4');
    assert.equal('path' in source, false);
    assert.equal('id' in source, false);
    assert.equal(source.prepared, 'direct');
    assert.deepEqual(source.size, { width: 1920, height: 1080 });
  });

  test('an answer that isn’t one is refused', () => {
    for (const wrong of [
      null,
      'media://job/x',
      [],
      { ...answer('/a.mp4'), path: 'a.mp4' },
      { ...answer('/a.mp4'), path: '/a\0.mp4' },
      { ...answer('/a.mp4'), path: 7 },
      { ...answer('/a.mp4'), id: '' },
      { ...answer('/a.mp4'), id: 'x'.repeat(300) },
      { ...answer('/a.mp4'), url: 3 },
      { ...answer('/a.mp4'), prepared: 'copied' },
    ]) {
      assert.throws(() => checkPrepared(wrong), JSON.stringify(wrong));
    }
  });
});

describe('media:// URLs', () => {
  test('an id goes there and back, whatever it holds', () => {
    for (const id of ['4b3c', 'file-a_b', 'source-1', 'x y/z?#%']) {
      assert.equal(idOfUrl(mediaUrl(id, '/c/v.mp4')), id);
    }
    assert.match(mediaUrl('a', '/c/v 1.mp4'), /\?v=v%201\.mp4$/);
  });

  test('anything else names nothing', () => {
    for (const url of [
      'media://other/a',
      'media://job/',
      'pdf://job/a',
      'app://offlane/a',
      'media://job/%E0%A4%A',
      'not a url',
    ]) {
      assert.equal(idOfUrl(url), null, url);
    }
  });
});

describe('byte ranges', () => {
  test('as the player in one process reads them', () => {
    assert.deepEqual(rangeOf(null, 100), { whole: true });
    assert.deepEqual(rangeOf('bytes=-', 100), { whole: true });
    assert.deepEqual(rangeOf('items=0-1', 100), { whole: true });
    assert.deepEqual(rangeOf('bytes=0-', 100), {
      whole: false,
      start: 0,
      end: 99,
    });
    assert.deepEqual(rangeOf('bytes=10-19', 100), {
      whole: false,
      start: 10,
      end: 19,
    });
    assert.deepEqual(rangeOf('bytes=90-500', 100), {
      whole: false,
      start: 90,
      end: 99,
    });
    assert.deepEqual(rangeOf('bytes=-30', 100), {
      whole: false,
      start: 70,
      end: 99,
    });
    assert.deepEqual(rangeOf('bytes=-300', 100), {
      whole: false,
      start: 0,
      end: 99,
    });
    assert.deepEqual(rangeOf('bytes=100-', 100), { unsatisfiable: true });
    assert.deepEqual(rangeOf('bytes=20-10', 100), { unsatisfiable: true });
    assert.deepEqual(rangeOf('bytes=0-', 0), { unsatisfiable: true });
  });

  test('a file is served as its kind', () => {
    assert.equal(mediaType('/a/B.MP4'), 'video/mp4');
    assert.equal(mediaType('/a/b.webm'), 'video/webm');
    assert.equal(mediaType('/a/b.m4a'), 'audio/mp4');
    assert.equal(mediaType('/a/b'), 'application/octet-stream');
  });
});

describe('serving a page’s files', () => {
  let root: string;
  let video: string;
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-served-')));
    video = path.join(root, 'clip.mp4');
    writeFileSync(video, bytes);
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  const get = (url: string, range?: string) =>
    new Request(url, range ? { headers: { range } } : undefined);

  test('the page gets the app’s URL, which serves the file whole or in ranges', async () => {
    const served = new ServedMedia();
    const source = served.keep(4, answer(video));
    assert.equal(source.url, mediaUrl('file-abc', video));
    assert.equal('path' in source, false);

    const whole = await served.handle(get(source.url), 4);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('content-type'), 'video/mp4');
    assert.equal(whole.headers.get('content-length'), '1000');
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), bytes);

    const part = await served.handle(get(source.url, 'bytes=10-19'), 4);
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      bytes.subarray(10, 20),
    );

    const past = await served.handle(get(source.url, 'bytes=2000-'), 4);
    assert.equal(past.status, 416);
    assert.equal(past.headers.get('content-range'), 'bytes */1000');
  });

  test('another page, no page, or an id never answered, gets nothing', async () => {
    const served = new ServedMedia();
    const { url } = served.keep(4, answer(video));
    assert.equal((await served.handle(get(url), 9)).status, 404);
    assert.equal((await served.handle(get(url), null)).status, 404);
    assert.equal(
      (await served.handle(get(mediaUrl('file-other', video)), 4)).status,
      404,
    );
    assert.equal(
      (await served.handle(get('media://job/..%2Fclip.mp4'), 4)).status,
      404,
    );
  });

  test('what a page was given goes when the page goes', async () => {
    const served = new ServedMedia();
    const { url } = served.keep(4, answer(video));
    served.keep(9, answer(video));
    served.forgetPage(4);
    assert.equal((await served.handle(get(url), 4)).status, 404);
    assert.equal((await served.handle(get(url), 9)).status, 200);
  });

  test('a file gone, or a folder, is not found', async () => {
    const served = new ServedMedia();
    const { url } = served.keep(4, answer(path.join(root, 'gone.mp4')));
    assert.equal((await served.handle(get(url), 4)).status, 404);
    const folder = served.keep(4, answer(root, 'folder'));
    assert.equal((await served.handle(get(folder.url), 4)).status, 404);
  });

  test('a track prepared afresh replaces the file served under its id', async () => {
    const served = new ServedMedia();
    const other = path.join(root, 'other.m4a');
    writeFileSync(other, 'abc');
    served.keep(4, answer(video));
    const { url } = served.keep(4, answer(other));
    assert.equal(served.fileOf(4, 'file-abc'), other);
    const response = await served.handle(get(url), 4);
    assert.equal(response.headers.get('content-type'), 'audio/mp4');
    assert.equal(await response.text(), 'abc');
  });

  test('a page keeps only its newest files', () => {
    const served = new ServedMedia();
    for (let i = 0; i < 300; i += 1) served.keep(4, answer(video, `f-${i}`));
    assert.equal(served.fileOf(4, 'f-0'), undefined);
    assert.equal(served.fileOf(4, 'f-299'), video);
    assert.equal(served.fileOf(4, 'f-44'), video);
    assert.equal(served.fileOf(4, 'f-43'), undefined);
  });
});
