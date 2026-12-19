// SPDX-License-Identifier: GPL-3.0-or-later
// Two cards of the same title, as two runs on one file, are told apart by
// when each ended, as drawn and as read: never by the name each saved,
// which the line under the title says already.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  cardName,
  cardTellers,
  endedTime,
} from '../../../shared/launcher/cardDetail';

describe('cards of the same title', () => {
  const time = (at: number, seconds: boolean) =>
    seconds ? `at ${at}s` : `at ${Math.floor(at / 60)}m`;
  const card = (id: string, detail: string, endedAt?: number) => ({
    id,
    title: 'Compressed short.mp4',
    detail,
    state: 'done',
    ...(endedAt !== undefined && { endedAt }),
  });

  test('are told apart by when each ended, not by what each saved', () => {
    const tellers = cardTellers(
      [
        card('b', 'Saved as short 2.mp4 (2 MB).', 180),
        card('a', 'Saved as short.mp4 (2 MB).', 60),
      ],
      time,
    );
    assert.deepEqual(
      [...tellers],
      [
        ['b', 'at 3m'],
        ['a', 'at 1m'],
      ],
    );
    // The saved name is said once, by the line under the title.
    assert.equal(
      cardName('Compressed short.mp4', tellers.get('b')),
      'Compressed short.mp4 · at 3m',
    );
  });

  test('to the second where both ended in the same minute', () => {
    const tellers = cardTellers(
      [
        card('b', 'Saved as short 2.mp4 (2 MB).', 70),
        card('a', 'Saved as short.mp4 (2 MB).', 65),
      ],
      time,
    );
    assert.deepEqual(
      [...tellers],
      [
        ['b', 'at 70s'],
        ['a', 'at 65s'],
      ],
    );
  });

  test('by this Mac’s clock, its seconds only when asked', () => {
    const at = new Date(2026, 11, 19, 14, 5, 12).getTime();
    assert.equal(endedTime(at), '14:05');
    assert.equal(endedTime(at, true), '14:05:12');
  });

  test('nothing where no time tells them apart, or the title is its own', () => {
    assert.equal(
      cardTellers(
        [
          card('b', 'Saved as short 2.mp4 (2 MB).', 5),
          card('a', 'Saved as short.mp4 (2 MB).', 5),
        ],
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
