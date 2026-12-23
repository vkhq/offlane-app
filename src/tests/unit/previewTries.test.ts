// SPDX-License-Identifier: GPL-3.0-or-later
// Video to GIF's preview where the core says the GIF is too large to show:
// smaller ones are tried in turn, each saying how it differs from what will
// be saved, and only if none fits is it said that there is no preview.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { options } from 'offlane-core/tools/video/video-to-gif/options';
import {
  firstThatFits,
  previewError,
  gifPreviewTries,
  noPreview,
  TOO_LARGE,
  TOO_LARGE_TO_SEND,
} from '../../renderer/toolkit/previewTries';

const chosen = {
  start: 3,
  end: 11,
  width: '640 px',
  frameRate: '15 fps',
  loop: true,
};

describe('the smaller GIFs tried', () => {
  test('the whole part smaller, then its first seconds', () => {
    const tries = gifPreviewTries(chosen);
    const small = { ...chosen, width: '320 px', frameRate: '10 fps' };
    assert.deepEqual(
      tries.map(({ values }) => values),
      [small, { ...small, end: 5 }, { ...small, end: 4 }],
    );
    assert.match(tries[0]!.said, /saved at the size and frame rate you chose/);
    assert.match(tries[1]!.said, /^Only the first 2 seconds are shown/);
    assert.match(tries[2]!.said, /^Only the first second is shown/);
  });

  test('ask only for what the tool offers', () => {
    for (const { values } of gifPreviewTries(chosen)) {
      assert.ok(options.width.options.includes(values.width as never));
      assert.ok(options.frameRate.options.includes(values.frameRate as never));
    }
  });

  test('none is what was too large already', () => {
    const small = { ...chosen, width: '320 px', frameRate: '10 fps' };
    assert.deepEqual(
      gifPreviewTries({ ...small, end: 5 }).map(({ values }) => values.end),
      [4],
    );
    assert.deepEqual(gifPreviewTries({ ...small, end: 3.5 }), []);
  });
});

describe('the first that fits', () => {
  /** A maker whose GIFs are too large until the try `fits`. */
  const maker = (fits: number, words = TOO_LARGE) => {
    const asked: unknown[] = [];
    return {
      asked,
      make: async (values: unknown) => {
        asked.push(values);
        if (asked.length <= fits) throw new Error(words);
        return 'gif';
      },
    };
  };

  test('is the one chosen, with nothing said, when it can be sent', async () => {
    const { asked, make } = maker(0);
    assert.deepEqual(
      await firstThatFits(chosen, gifPreviewTries(chosen), make),
      { made: 'gif', said: '' },
    );
    assert.deepEqual(asked, [chosen]);
  });

  test('else a smaller one, saying so', async () => {
    const tries = gifPreviewTries(chosen);
    const { asked, make } = maker(2);
    const { said } = await firstThatFits(chosen, tries, make);
    assert.equal(said, tries[1]!.said);
    assert.equal(asked.length, 3);
  });

  test('an older core’s words for too large are known too', async () => {
    const tries = gifPreviewTries(chosen);
    const { asked, make } = maker(1, TOO_LARGE_TO_SEND);
    const { said } = await firstThatFits(chosen, tries, make);
    assert.equal(said, tries[0]!.said);
    assert.equal(asked.length, 2);
    assert.equal(previewError(TOO_LARGE_TO_SEND, 'GIF'), noPreview('GIF'));
  });

  test('with none, says the GIF can still be saved', async () => {
    const tries = gifPreviewTries(chosen);
    await assert.rejects(firstThatFits(chosen, tries, maker(9).make), {
      message: TOO_LARGE,
    });
    assert.equal(previewError(TOO_LARGE, 'GIF'), noPreview('GIF'));
    assert.equal(
      noPreview('GIF'),
      'The preview couldn’t be made. The GIF can still be saved.',
    );
  });

  test('any other failure is given as it is, and nothing more is tried', async () => {
    let asked = 0;
    const words = 'End must be after Start.';
    await assert.rejects(
      firstThatFits(chosen, gifPreviewTries(chosen), async () => {
        asked += 1;
        throw new Error(words);
      }),
      { message: words },
    );
    assert.equal(asked, 1);
    assert.equal(previewError(words, 'GIF'), words);
  });
});
