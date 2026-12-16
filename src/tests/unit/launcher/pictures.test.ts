// The pictures the launcher's page asks main for by key: which are good only
// while the panel shows (windows' thumbnails), and what is done with each
// answer, the thumbnails main left out of a full one among them.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  cyclerShotKey,
  windowShotKey,
} from 'offlane-core/shared/windows/windowList';
import { keptPictureKey } from '../../../shared/capture/keptList';
import { forThisShow, sortAnswer } from '../../../shared/launcher/pictures';

const shot = (n: number) => windowShotKey(n);
const URL = 'data:image/png;base64,AAAA';

describe('a picture good only for this show', () => {
  test('is a window’s thumbnail', () => {
    assert.equal(forThisShow(shot(41)), true);
  });

  test('is a window’s picture in Window Cycler’s strip', () => {
    assert.equal(forThisShow(cyclerShotKey(41)), true);
  });

  test('is a capture’s in the list of those kept, which may be deleted', () => {
    assert.equal(
      forThisShow(keptPictureKey('11111111-1111-4111-8111-111111111111')),
      true,
    );
    assert.equal(forThisShow('kept-capture-picture:x'), false);
  });

  test('isn’t an app’s icon, a site’s or anything else', () => {
    for (const key of [
      'app:com.example.notes',
      'site:example.com',
      'window-shot:',
      'window-shot:x',
      'window:3',
      'window-cycler:',
      'window-cycler:x',
      '',
    ]) {
      assert.equal(forThisShow(key), false, key);
    }
  });
});

describe('an answer’s keys', () => {
  test('that came with a picture are drawn', () => {
    const answered = sortAnswer(['app:a', shot(1)], {
      'app:a': URL,
      [shot(1)]: URL,
    });
    assert.deepEqual(answered, {
      found: ['app:a', shot(1)],
      again: [],
      none: [],
    });
  });

  test('of thumbnails left out of a full answer are asked for again', () => {
    const answered = sortAnswer([shot(1), shot(2), shot(3), 'app:a'], {
      [shot(1)]: URL,
    });
    assert.deepEqual(answered.found, [shot(1)]);
    assert.deepEqual(answered.again, [shot(2), shot(3)]);
    // An icon main didn't have is never asked for again.
    assert.deepEqual(answered.none, ['app:a']);
  });

  test('of thumbnails aren’t asked again after an answer with none', () => {
    // Screen Recording turned off, the windows gone or the list forgotten:
    // asking again would bring nothing, for ever.
    const answered = sortAnswer([shot(1), shot(2)], {});
    assert.deepEqual(answered, {
      found: [],
      again: [],
      none: [shot(1), shot(2)],
    });
  });

  test('of thumbnails aren’t asked again when only icons came', () => {
    const answered = sortAnswer([shot(1), 'app:a'], { 'app:a': URL });
    assert.deepEqual(answered.again, []);
    assert.deepEqual(answered.none, [shot(1)]);
  });

  test('take nothing main wasn’t asked for, nor what isn’t a picture', () => {
    const answered = sortAnswer([shot(1), shot(2), 'app:b'], {
      [shot(1)]: URL,
      [shot(2)]: '',
      'app:b': 7 as unknown as string,
      'app:other': URL,
    });
    assert.deepEqual(answered.found, [shot(1)]);
    assert.deepEqual(answered.again, [shot(2)]);
    assert.deepEqual(answered.none, ['app:b']);
  });

  test('are each sorted once, however often asked', () => {
    const answered = sortAnswer([shot(1), shot(1), shot(2), shot(2)], {
      [shot(1)]: URL,
    });
    assert.deepEqual(answered.found, [shot(1)]);
    assert.deepEqual(answered.again, [shot(2)]);
  });

  test('don’t take a key from what every object has', () => {
    const answered = sortAnswer(['constructor', 'toString'], {});
    assert.deepEqual(answered.none, ['constructor', 'toString']);
  });
});
