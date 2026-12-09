import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MAX_PAD_PICTURE_BYTES,
  MAX_PAD_PICTURE_PART,
} from 'offlane-core/shared/launcher/pad';
import {
  keepPicture,
  PictureCache,
  pictureIdOf,
  toBase64,
} from '../../../renderer/pad/pictures';

const ID = '0123456789abcdef0123456789abcdef';
const PAGE = 'f'.repeat(32);

/** The first bytes of a PNG, then `size` more. */
const png = (size: number) => {
  const bytes = new Uint8Array(8 + size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};

/** The core's picture calls, noted, each failing if `fail` names it. */
function fakeCore(fail?: 'start' | 'part' | 'finish') {
  const calls: string[] = [];
  const parts: Uint8Array[] = [];
  return {
    calls,
    parts,
    api: {
      pictureStart: async (page: string, type: string, size: number) => {
        calls.push(`start ${page} ${type} ${size}`);
        if (fail === 'start') throw new Error('No room');
        return { upload: 'u'.repeat(32) };
      },
      picturePart: async (upload: string, data: string) => {
        calls.push('part');
        if (fail === 'part') throw new Error('Too slow');
        const bytes = Buffer.from(data, 'base64');
        parts.push(bytes);
        return { received: bytes.length };
      },
      pictureFinish: async () => {
        calls.push('finish');
        if (fail === 'finish') throw new Error('Not a picture');
        return { id: ID, ref: `pad-picture:${ID}` };
      },
      pictureCancel: async () => {
        calls.push('cancel');
      },
    },
  };
}

describe('keeping a picture', () => {
  test('sends it in parts no larger than one call may carry, and answers how the page names it', async () => {
    const core = fakeCore();
    const bytes = png(MAX_PAD_PICTURE_PART * 2 + 10);
    for (let at = 8; at < bytes.length; at++) bytes[at] = at % 251;
    assert.equal(await keepPicture(core.api, PAGE, bytes), `pad-picture:${ID}`);
    assert.equal(core.calls[0], `start ${PAGE} image/png ${bytes.length}`);
    assert.equal(core.calls.filter((call) => call === 'part').length, 3);
    assert.ok(core.parts.every((part) => part.length <= MAX_PAD_PICTURE_PART));
    assert.deepEqual(Buffer.concat(core.parts), Buffer.from(bytes));
    assert.equal(core.calls.at(-1), 'finish');
  });

  test('is refused before anything is sent when its bytes aren’t a picture', async () => {
    const core = fakeCore();
    await assert.rejects(
      keepPicture(core.api, PAGE, new TextEncoder().encode('<svg onload=x>')),
      /only PNG, JPEG, GIF, WebP and HEIC/,
    );
    assert.deepEqual(core.calls, []);
  });

  test('is refused before anything is sent when it is too large', async () => {
    const core = fakeCore();
    await assert.rejects(
      keepPicture(core.api, PAGE, png(MAX_PAD_PICTURE_BYTES)),
      /too large/,
    );
    assert.deepEqual(core.calls, []);
  });

  test('half sent, it is let go of in the core', async () => {
    for (const fail of ['part', 'finish'] as const) {
      const core = fakeCore(fail);
      await assert.rejects(keepPicture(core.api, PAGE, png(10)));
      assert.equal(core.calls.at(-1), 'cancel', fail);
    }
    const core = fakeCore('start');
    await assert.rejects(keepPicture(core.api, PAGE, png(10)), /No room/);
    assert.equal(core.calls.includes('cancel'), false);
  });

  test('base64 of many bytes is had in parts, and is right', () => {
    const bytes = new Uint8Array(200_000).map((_, at) => at % 256);
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
    assert.equal(toBase64(new Uint8Array()), '');
  });
});

describe('the pictures shown', () => {
  test('only a page’s own picture is fetched', () => {
    assert.equal(pictureIdOf(`pad-picture:${ID}`), ID);
    for (const src of [
      'https://example.com/a.png',
      'file:///Users/me/a.png',
      'pad-picture:../x',
      `pad-picture:${ID}x`,
      'pad-picture:',
      null,
    ]) {
      assert.equal(pictureIdOf(src), null, String(src));
    }
  });

  test('each is fetched once, and its address let go of when cleared', async () => {
    const fetched: string[] = [];
    const dropped: string[] = [];
    let made = 0;
    const cache = new PictureCache(
      {
        picture: async (id) => {
          fetched.push(id);
          return png(4);
        },
      },
      (_bytes, type) => `blob:${type}:${++made}`,
      (url) => dropped.push(url),
    );
    const src = `pad-picture:${ID}`;
    assert.equal(await cache.url(src), 'blob:image/png:1');
    assert.equal(await cache.url(src), 'blob:image/png:1');
    assert.deepEqual(fetched, [ID]);
    assert.equal(await cache.url('https://example.com/x.png'), null);
    assert.deepEqual(fetched, [ID]);
    cache.clear();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(dropped, ['blob:image/png:1']);
  });

  test('bytes that aren’t a picture, or a picture gone, show as words', async () => {
    const cache = new PictureCache(
      {
        picture: async (id) => {
          if (id === ID) return new TextEncoder().encode('<html>');
          throw new Error('That picture isn’t there any more');
        },
      },
      () => 'blob:x',
      () => {},
    );
    assert.equal(await cache.url(`pad-picture:${ID}`), null);
    assert.equal(await cache.url(`pad-picture:${'b'.repeat(32)}`), null);
  });
});
