import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  PAD_PLACE_FILE,
  readPlaceFile,
  writePlaceFile,
} from '../../../main/pad/placeFile';
import {
  hotkeyDoes,
  openableLink,
  PAD_MIN_SIZE,
  PAD_SIZE,
  padIdFromRoute,
  placePad,
  readPlace,
} from '../../../shared/pad/window';

const ID = '0123456789abcdef0123456789abcdef';

describe('the page a route names', () => {
  test('is the id in /pad/<id>', () => {
    assert.equal(padIdFromRoute(`/pad/${ID}`), ID);
  });

  test('is nothing for any other route, or a malformed id', () => {
    for (const route of [
      '/pad',
      '/pad/',
      `/pad/${ID}/x`,
      `/pad/${ID}?x=1`,
      `/pad/${ID.toUpperCase()}`,
      `/pad/${ID.slice(1)}`,
      '/pad/../settings',
      `/tools/pad/${ID}`,
      '/history',
      42,
      null,
    ]) {
      assert.equal(padIdFromRoute(route), null, String(route));
    }
  });
});

describe('where the window shows', () => {
  const main = { x: 0, y: 25, width: 1440, height: 875 };
  const side = { x: 1440, y: 0, width: 1920, height: 1080 };

  test('the first time, in the middle of the pointer’s screen at its first size', () => {
    const place = placePad(null, [main, side], side);
    assert.deepEqual(place, {
      x: side.x + (side.width - PAD_SIZE.width) / 2,
      y: side.y + (side.height - PAD_SIZE.height) / 2,
      ...PAD_SIZE,
    });
  });

  test('back where it was, at the size it was, while that is on a screen', () => {
    const saved = { x: 1500, y: 40, width: 500, height: 700 };
    assert.deepEqual(placePad(saved, [main, side], main), saved);
  });

  test('where it was on a screen now gone, in the middle of the pointer’s', () => {
    const saved = { x: 4000, y: 40, width: 500, height: 700 };
    const place = placePad(saved, [main], main);
    assert.equal(place.width, PAD_SIZE.width);
    assert.ok(place.x >= main.x && place.x + place.width <= main.width);
  });

  test('with only a sliver of its top on a screen, it comes back where it can be taken hold of', () => {
    const saved = { x: 1430, y: 40, width: 500, height: 700 };
    const place = placePad(saved, [main], main);
    assert.notEqual(place.x, 1430);
  });

  test('with its top above the screens, it comes back too', () => {
    const saved = { x: 100, y: -600, width: 500, height: 700 };
    assert.notEqual(placePad(saved, [main], main).y, -600);
  });

  test('never larger than the screen, nor smaller than it may be', () => {
    const small = { x: 0, y: 0, width: 300, height: 200 };
    const place = placePad(null, [small], small);
    assert.ok(place.width <= small.width && place.height <= small.height);
    const tiny = placePad(
      { x: 10, y: 30, width: 50, height: 50 },
      [main],
      main,
    );
    assert.ok(tiny.width >= PAD_MIN_SIZE.width);
    assert.ok(tiny.height >= PAD_MIN_SIZE.height);
  });
});

describe('a place read back', () => {
  test('is taken only when it is one', () => {
    assert.deepEqual(readPlace({ x: 1, y: -2, width: 3, height: 4 }), {
      x: 1,
      y: -2,
      width: 3,
      height: 4,
    });
    for (const raw of [
      null,
      'x',
      [],
      {},
      { x: 1, y: 2, width: 0, height: 4 },
      { x: 1, y: 2, width: 3, height: -4 },
      { x: 1.5, y: 2, width: 3, height: 4 },
      { x: '1', y: 2, width: 3, height: 4 },
      { x: 1e9, y: 2, width: 3, height: 4 },
      { x: Number.NaN, y: 2, width: 3, height: 4 },
    ]) {
      assert.equal(readPlace(raw), null, JSON.stringify(raw));
    }
  });

  test('keeps only the place, not anything else in it', () => {
    assert.deepEqual(
      Object.keys(readPlace({ x: 1, y: 2, width: 3, height: 4, page: 'a' })!),
      ['x', 'y', 'width', 'height'],
    );
  });
});

describe('the file where the window’s place is kept', () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-pad-')));
  const file = path.join(dir, PAD_PLACE_FILE);
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('gives back what was written, and only the place', () => {
    writePlaceFile(file, { x: 10, y: 20, width: 400, height: 500 });
    assert.deepEqual(readPlaceFile(file), {
      x: 10,
      y: 20,
      width: 400,
      height: 500,
    });
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), [
      'x',
      'y',
      'width',
      'height',
    ]);
  });

  test('is nothing when missing, broken, too large or a link', () => {
    assert.equal(readPlaceFile(path.join(dir, 'missing.json')), null);
    writeFileSync(file, '{"x": 1, ');
    assert.equal(readPlaceFile(file), null);
    writeFileSync(
      file,
      JSON.stringify({ x: 1, y: 2, width: 3, height: 4, pad: ' '.repeat(600) }),
    );
    assert.equal(readPlaceFile(file), null);
    const real = path.join(dir, 'elsewhere.json');
    writeFileSync(real, JSON.stringify({ x: 1, y: 2, width: 3, height: 4 }));
    const link = path.join(dir, 'link.json');
    symlinkSync(real, link);
    assert.equal(readPlaceFile(link), null);
  });

  test('a place that isn’t one is never written', () => {
    writePlaceFile(file, { x: 1, y: 2, width: 3, height: 4 });
    writePlaceFile(file, { x: 1, y: 2, width: -3, height: 4 });
    assert.deepEqual(readPlaceFile(file), { x: 1, y: 2, width: 3, height: 4 });
  });
});

describe('the hotkey', () => {
  test('puts the window away only when it is in front', () => {
    assert.equal(hotkeyDoes({ visible: true, focused: true }), 'hide');
    assert.equal(hotkeyDoes({ visible: true, focused: false }), 'show');
    assert.equal(hotkeyDoes({ visible: false, focused: false }), 'show');
  });
});

describe('a link in a page', () => {
  test('opens when it is a web or mail address', () => {
    for (const href of [
      'https://example.com/a?b#c',
      'http://example.com',
      'mailto:someone@example.com',
    ]) {
      assert.equal(openableLink(href), true, href);
    }
  });

  test('never when it is a file, a script, or anything else', () => {
    for (const href of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'offlane://run/x',
      'pad-picture:' + ID,
      '/relative',
      'not a link',
      `https://example.com/${'a'.repeat(3000)}`,
      42,
      null,
    ]) {
      assert.equal(openableLink(href), false, String(href));
    }
  });
});
