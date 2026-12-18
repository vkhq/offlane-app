// SPDX-License-Identifier: GPL-3.0-or-later
// Go to Capture Cards gives the cards the keys from the launcher: only while
// cards are on screen, and only after the panel has hidden, so the panel
// doesn't take the keys back as it goes.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  asksGoToCards,
  goToCardsActions,
  isGoToCards,
  NO_CARDS,
  runGoToCards,
} from '../../../main/capture/goToCards';
import { GO_TO_CARDS } from '../../../shared/capture/cardScreen';

/** Fake panel and cards, saying in order what was done. */
const fake = (shown: boolean, reached = shown) => {
  const done: string[] = [];
  return {
    done,
    deps: {
      shown: () => shown,
      goTo: () => {
        done.push('go to');
        return reached;
      },
      hide: async () => {
        done.push('hide');
      },
    },
  };
};

const ask = (action: unknown) => ({ itemId: GO_TO_CARDS.id, action });

describe('Go to Capture Cards', () => {
  test('is known by its id, and nothing else is', () => {
    assert.equal(isGoToCards(GO_TO_CARDS.id), true);
    assert.equal(isGoToCards('command:captures'), false);
    assert.equal(isGoToCards(undefined), false);
    assert.equal(asksGoToCards(ask('run')), true);
    assert.equal(asksGoToCards({ itemId: 'command:captures' }), false);
    assert.equal(asksGoToCards(null), false);
    assert.equal(asksGoToCards('command:capture-cards'), false);
  });

  test('offers only Run, under its own title', () => {
    assert.deepEqual(goToCardsActions(), [
      { id: 'run', title: 'Go to Capture Cards', group: 'main' },
    ]);
  });

  test('hides the panel, then gives the cards the keys', async () => {
    const { done, deps } = fake(true);
    const acted = await runGoToCards(ask('run'), deps);
    assert.deepEqual(done, ['hide', 'go to']);
    assert.deepEqual(acted, {
      value: { kind: 'done', hide: true },
      effects: [],
    });
  });

  test('with no cards on screen, does nothing and says so', async () => {
    const { done, deps } = fake(false);
    await assert.rejects(runGoToCards(ask('run'), deps), { message: NO_CARDS });
    assert.deepEqual(done, []);
  });

  test('says so when the cards went as the panel hid', async () => {
    const { done, deps } = fake(true, false);
    await assert.rejects(runGoToCards(ask('run'), deps), { message: NO_CARDS });
    assert.deepEqual(done, ['hide', 'go to']);
  });

  test('refuses any other action from the page', async () => {
    for (const action of ['copy', '', 1, undefined]) {
      const { done, deps } = fake(true);
      await assert.rejects(runGoToCards(ask(action), deps));
      assert.deepEqual(done, []);
    }
    const { done, deps } = fake(true);
    await assert.rejects(runGoToCards(null, deps));
    assert.deepEqual(done, []);
  });
});
