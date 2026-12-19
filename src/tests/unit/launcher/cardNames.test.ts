// SPDX-License-Identifier: GPL-3.0-or-later
// Two cards of the same title, as two runs on one file, are told apart by
// what each saved, or else by when each ended, as drawn and as read.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cardName, cardTellers } from '../../../shared/launcher/cardDetail';

describe('cards of the same title', () => {
  const time = (at: number) => `at ${at}`;
  const card = (id: string, detail: string, endedAt?: number) => ({
    id,
    title: 'Compressed short.mp4',
    detail,
    state: 'done',
    ...(endedAt !== undefined && { endedAt }),
  });

  test('are told apart by what each saved', () => {
    const tellers = cardTellers(
      [
        card('b', 'Saved as short 2.mp4 (2 MB).', 20),
        card('a', 'Saved as short.mp4 (2 MB).', 10),
      ],
      time,
    );
    assert.equal(tellers.get('b'), 'short 2.mp4');
    assert.equal(tellers.get('a'), 'short.mp4');
    assert.equal(
      cardName('Compressed short.mp4', tellers.get('b')),
      'Compressed short.mp4 · short 2.mp4',
    );
  });

  test('else by when each ended, where both saved the same name', () => {
    const tellers = cardTellers(
      [
        card('b', 'Saved as short.mp4 (2 MB).', 20),
        card('a', 'Saved as short.mp4 (2 MB).', 10),
      ],
      time,
    );
    assert.deepEqual(
      [...tellers],
      [
        ['b', 'at 20'],
        ['a', 'at 10'],
      ],
    );
  });

  test('a long name is cut in the middle, its extension kept', () => {
    const long = `${'a very long name for a video '.repeat(3)}.mp4`;
    const tellers = cardTellers(
      [
        card('b', `Saved as ${long} (2 MB).`),
        card('a', 'Saved as short.mp4 (2 MB).'),
      ],
      time,
    );
    assert.match(tellers.get('b') ?? '', /^a very long.*….*\.mp4$/);
  });

  test('nothing where neither tells them apart, or the title is its own', () => {
    assert.equal(
      cardTellers(
        [card('b', 'It couldn’t be read.', 5), card('a', 'Gone.', 5)],
        time,
      ).size,
      0,
    );
    assert.equal(
      cardTellers([card('a', 'Saved as short.mp4 (2 MB).', 5)], time).size,
      0,
    );
    assert.equal(
      cardName('Compressed short.mp4', undefined),
      'Compressed short.mp4',
    );
  });

  test('runs under way get nothing: they say how far they are', () => {
    const running = { ...card('b', '40%'), state: 'running' };
    assert.equal(cardTellers([running, { ...running, id: 'a' }], time).size, 0);
  });
});
