// A page's thumbnail: its box has the page's shape from the start and takes
// the turned shape when turned, its picture fills that box once turned, and
// pictures already shown are reused as the thumbnail grows and shrinks.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

// The type check reaches the stories through these, though a test can't
// draw them.
import type {} from '../../../../scripts/pdf-bench/stories/page-thumb';
import type {} from '../../../../scripts/pdf-bench/stories/page-thumb-large';
import { buildStory } from '../../../../scripts/pdf-bench/build';
import { pageUrl, pageWidths } from 'offlane-core/shared/pdf/pageUrl';
import {
  ASPECT_LIMIT,
  CAPTION_HEIGHT,
  PictureMemory,
  THUMB_PAD,
  cellSize,
  pictureKey,
  pictureWidth,
  thumbHeights,
  thumbLayout,
} from '../../../shared/pdf/thumb';
import type { Turn } from 'offlane-core/shared/pdf/types';

const a4 = [595, 842] as const;
const across = [842, 595] as const;
const turns: Turn[] = [0, 90, 180, 270];

const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

describe('a thumbnail’s layout', () => {
  test('is as tall as asked, and as wide as the page’s shape', () => {
    for (const height of thumbHeights) {
      const { box, picture } = thumbLayout(a4, 0, height);
      assert.equal(box.height, height);
      assert.equal(box.width, Math.round((height * 595) / 842));
      near(picture.height, height);
      near(picture.width / picture.height, 595 / 842);
    }
  });

  test('a turn across swaps the box’s sides, and the picture fills it once turned', () => {
    for (const height of thumbHeights)
      for (const turn of turns) {
        const { box, picture } = thumbLayout(a4, turn, height);
        const sideways = turn % 180 !== 0;
        const shown = sideways
          ? { width: picture.height, height: picture.width }
          : picture;
        assert.equal(box.height, height);
        assert.equal(
          box.width,
          Math.round(height * (sideways ? 842 / 595 : 595 / 842)),
        );
        // Rounded to whole pixels, the box is never more than half a pixel
        // from the page.
        assert.ok(Math.abs(shown.width - box.width) <= 0.5);
        near(shown.height, box.height);
        // The picture itself is always the page as the file shows it.
        near(picture.width / picture.height, 595 / 842);
      }
  });

  test('a page across, turned a quarter, stands up', () => {
    const { box, picture } = thumbLayout(across, 270, 140);
    assert.ok(box.height > box.width);
    assert.ok(picture.width > picture.height);
    assert.equal(thumbLayout(across, 270, 140).turn, 270);
  });

  test('turning keeps the same height, so a row never changes height', () => {
    for (const turn of turns)
      assert.equal(thumbLayout(across, turn, 200).box.height, 200);
  });

  test('a very long or very wide page is drawn smaller inside a box of the limit', () => {
    const receipt = thumbLayout([200, 4000], 0, 140);
    assert.equal(receipt.box.width, Math.round(140 / ASPECT_LIMIT));
    near(receipt.picture.height, 140);
    assert.ok(receipt.picture.width < receipt.box.width);

    const banner = thumbLayout([5000, 100], 0, 96);
    assert.equal(banner.box.width, 96 * ASPECT_LIMIT);
    near(banner.picture.width, banner.box.width);
    assert.ok(banner.picture.height < 96);

    // Turned, the long page lies across within the widest box.
    const lying = thumbLayout([200, 4000], 90, 96);
    assert.equal(lying.box.width, 96 * ASPECT_LIMIT);
    near(lying.picture.height, lying.box.width);
  });

  test('a page with no sensible size is drawn as A4, never as nothing', () => {
    for (const size of [
      [0, 0],
      [Number.NaN, 842],
      [-1, 5],
      [Infinity, 10],
    ] as const) {
      const { box, picture } = thumbLayout(size, 0, 140);
      assert.deepEqual(box, thumbLayout(a4, 0, 140).box);
      assert.ok(picture.width > 0 && picture.height > 0);
    }
  });

  test('a height that makes no sense is the smallest size', () => {
    assert.equal(thumbLayout(a4, 0, Number.NaN).box.height, thumbHeights[0]);
    assert.equal(thumbLayout(a4, 0, -5).box.height, thumbHeights[0]);
  });

  test('a box is at least a pixel wide', () => {
    assert.ok(thumbLayout([1, 1e9], 0, 96).box.width >= 1);
  });

  test('a cell is the box with its padding and number', () => {
    for (const turn of turns) {
      const { box } = thumbLayout(a4, turn, 200);
      assert.deepEqual(cellSize(a4, turn, 200), {
        width: box.width + 2 * THUMB_PAD,
        height: 200 + 2 * THUMB_PAD + CAPTION_HEIGHT,
      });
    }
  });

  test('the picture asked for is sharp at the picture’s width, turned or not', () => {
    assert.equal(pictureWidth(thumbLayout(a4, 0, 96)), 160);
    assert.equal(pictureWidth(thumbLayout(a4, 0, 96), 2), 160);
    assert.equal(pictureWidth(thumbLayout(a4, 0, 280), 2), 640);
    // Turned across, the picture is as wide as the box is tall.
    assert.equal(pictureWidth(thumbLayout(a4, 90, 280), 1), 320);
    assert.equal(pictureWidth(thumbLayout(across, 90, 280), 2), 640);
  });
});

describe('pictures already shown', () => {
  const key = pictureKey('Ab3_-defGHIJklmn0123', 4, 1);
  const url = (width: (typeof pageWidths)[number], priority = 'visible') =>
    pageUrl({
      id: 'Ab3_-defGHIJklmn0123',
      page: 4,
      width,
      version: 1,
      priority: priority as 'visible',
    });

  test('none at first: the wanted one is loaded, with nothing under it', () => {
    assert.deepEqual(new PictureMemory().pick(key, 320), {
      show: null,
      done: false,
    });
  });

  test('the one wanted is shown as it was shown before, priority and all', () => {
    const memory = new PictureMemory();
    memory.remember(key, 320, url(320, 'near'));
    assert.deepEqual(memory.pick(key, 320), {
      show: url(320, 'near'),
      done: true,
    });
  });

  test('one step larger is used instead of drawing a smaller one', () => {
    const memory = new PictureMemory();
    memory.remember(key, 640, url(640));
    assert.deepEqual(memory.pick(key, 320), { show: url(640), done: true });
  });

  test('much larger is not: decoding it for a small thumbnail costs more', () => {
    const memory = new PictureMemory();
    memory.remember(key, 2400, url(2400));
    assert.deepEqual(memory.pick(key, 160), { show: null, done: false });
  });

  test('the nearest smaller one is scaled up while the sharp one loads', () => {
    const memory = new PictureMemory();
    memory.remember(key, 160, url(160));
    memory.remember(key, 320, url(320));
    assert.deepEqual(memory.pick(key, 1280), { show: url(320), done: false });
    assert.deepEqual(memory.pick(key, 640), { show: url(320), done: false });
  });

  test('the smallest that is enough wins over a larger one', () => {
    const memory = new PictureMemory();
    memory.remember(key, 1280, url(1280));
    memory.remember(key, 640, url(640));
    assert.deepEqual(memory.pick(key, 640), { show: url(640), done: true });
  });

  test('another page, or another version of the file, shares nothing', () => {
    const memory = new PictureMemory();
    memory.remember(key, 320, url(320));
    assert.equal(
      memory.pick(pictureKey('Ab3_-defGHIJklmn0123', 4, 2), 320).show,
      null,
    );
    assert.equal(
      memory.pick(pictureKey('Ab3_-defGHIJklmn0123', 5, 1), 320).show,
      null,
    );
  });

  test('a page forgotten is loaded again', () => {
    const memory = new PictureMemory();
    memory.remember(key, 320, url(320));
    memory.forget(key);
    assert.deepEqual(memory.pick(key, 320), { show: null, done: false });
  });

  test('gives back what it no longer remembers, so the page can let it go', () => {
    const memory = new PictureMemory(2);
    const other = pictureKey('Ab3_-defGHIJklmn0123', 5, 1);
    const third = pictureKey('Zz3_-defGHIJklmn0123', 0, 1);
    assert.deepEqual(memory.remember(key, 160, url(160)), []);
    assert.deepEqual(memory.remember(key, 320, url(320)), []);
    // The same width again, from another URL: the first is let go.
    assert.deepEqual(memory.remember(key, 160, url(160, 'near')), [url(160)]);
    assert.deepEqual(memory.remember(key, 160, url(160, 'near')), []);
    assert.deepEqual(memory.remember(other, 160, 'b'), []);
    // A third page pushes out the oldest, with every width it had.
    assert.deepEqual(
      memory.remember(third, 160, 'c').sort(),
      [url(160, 'near'), url(320)].sort(),
    );
    assert.deepEqual(memory.forget(other), ['b']);
    assert.deepEqual(memory.forget(other), []);
  });

  test('forgets every page of a PDF that closes, and only that PDF', () => {
    const memory = new PictureMemory();
    const doc = 'Ab3_-defGHIJklmn0123';
    memory.remember(pictureKey(doc, 0, 1), 160, 'a');
    memory.remember(pictureKey(doc, 1, 1), 160, 'b');
    memory.remember(pictureKey(doc, 1, 1), 320, 'c');
    memory.remember(pictureKey(`${doc}x`, 0, 1), 160, 'd');
    assert.deepEqual(memory.forgetDoc(doc).sort(), ['a', 'b', 'c']);
    assert.equal(memory.size, 1);
    assert.equal(memory.pick(pictureKey(`${doc}x`, 0, 1), 160).show, 'd');
  });

  test('keeps only the pages used most lately', () => {
    const memory = new PictureMemory(3);
    const keys = [0, 1, 2, 3].map((page) =>
      pictureKey('x'.repeat(16), page, 1),
    );
    memory.remember(keys[0], 160, 'a');
    memory.remember(keys[1], 160, 'b');
    memory.remember(keys[2], 160, 'c');
    // Using the first again keeps it; the second is now the oldest.
    assert.equal(memory.pick(keys[0], 160).show, 'a');
    memory.remember(keys[3], 160, 'd');
    assert.equal(memory.size, 3);
    assert.equal(memory.pick(keys[1], 160).show, null);
    assert.equal(memory.pick(keys[0], 160).show, 'a');
    assert.equal(memory.pick(keys[3], 160).show, 'd');
  });

  test('every width wanted, with every width shown, gives a picture no smaller than half', () => {
    for (const shown of pageWidths)
      for (const wanted of pageWidths) {
        const memory = new PictureMemory();
        memory.remember(key, shown, url(shown));
        const choice = memory.pick(key, wanted);
        if (shown === wanted) assert.equal(choice.done, true);
        if (shown < wanted)
          assert.deepEqual(choice, { show: url(shown), done: false });
        if (choice.done) assert.ok(shown >= wanted && shown <= wanted * 2);
      }
  });
});

describe('the thumbnail on screen', () => {
  const src = path.resolve(import.meta.dirname, '..', '..', '..');
  const read = (file: string) =>
    readFileSync(path.join(src, 'renderer', 'pdf', file), 'utf8');

  test('names pages only through the picture URL, never by path or bytes', () => {
    for (const file of ['PageThumb.tsx', 'usePagePicture.tsx']) {
      const source = read(file);
      assert.doesNotMatch(
        source,
        /\bfile:|\bblob:|data:|Uint8Array|ArrayBuffer/,
      );
      assert.doesNotMatch(source, /\bfrom '(?:electron|node:[a-z]+)'/);
    }
  });

  test('its stories build', async () => {
    for (const story of ['page-thumb', 'page-thumb-large']) {
      const built = await buildStory(story);
      assert.ok(built.has('story.js'));
      const css = new TextDecoder().decode(built.get('app.css')!.body);
      // Classes only the thumbnail uses reach the app's styles.
      assert.match(css, /\.-rotate-90\b/);
      assert.match(css, /\.ring-red-600\b/);
    }
  });
});
