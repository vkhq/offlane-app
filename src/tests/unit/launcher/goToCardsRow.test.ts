// SPDX-License-Identifier: GPL-3.0-or-later
// Go to Capture Cards is listed in the launcher only while capture cards are
// on screen, as an app command of Offlane's that can only be run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { GO_TO_CARDS } from '../../../shared/capture/cardScreen';
import { keptArt } from '../../../renderer/launcher/captureArt';
import {
  cardsRowFor,
  cardsRowListed,
  commandItems,
  listedCommands,
} from '../../../renderer/launcher/providers/commands';
import { NO_CARDS, runGoToCards } from '../../../main/capture/goToCards';

const ids = (now: { clipboard: boolean; captureCards: boolean }) =>
  listedCommands(commandItems, now).map(({ id }) => id);

describe('Go to Capture Cards in the launcher', () => {
  test('is an app command that can only be run', () => {
    const row = commandItems.find(({ id }) => id === GO_TO_CARDS.id);
    assert.ok(row);
    assert.equal(row.title, 'Go to Capture Cards');
    assert.equal(row.source, 'command');
    assert.equal(row.subtitle, 'Offlane');
    assert.deepEqual(row.actions, ['run']);
    assert.ok(row.keywords?.includes('capture cards'));
  });

  test('is listed only while capture cards are on screen', () => {
    assert.ok(
      !ids({ clipboard: true, captureCards: false }).includes(GO_TO_CARDS.id),
    );
    assert.ok(
      ids({ clipboard: true, captureCards: true }).includes(GO_TO_CARDS.id),
    );
  });

  test('leaves the other commands as they were', () => {
    const shown = ids({ clipboard: true, captureCards: true });
    assert.deepEqual(
      ids({ clipboard: true, captureCards: false }),
      shown.filter((id) => id !== GO_TO_CARDS.id),
    );
    assert.ok(shown.includes('command:clipboard-history'));
    assert.ok(
      !ids({ clipboard: false, captureCards: true }).includes(
        'command:clipboard-history',
      ),
    );
    assert.equal(
      ids({ clipboard: false, captureCards: true }).length,
      shown.length - 1,
    );
  });

  test('has a picture of its own, as the list of captures does', () => {
    assert.equal(keptArt.cards.tile, 'images');
    const source = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/ResultList.tsx',
      ),
      'utf8',
    );
    assert.match(
      source,
      /item\.id === GO_TO_CARDS\.id\) return keptArt\.cards/,
    );
  });
});

describe('Go to Capture Cards, once listed for a search', () => {
  /** The page's steps: each change to whether cards show, or to what is
   *  typed, as its effect sees it; and whether the row is listed then. */
  const steps = (changes: { cards: boolean; query: string }[]) => {
    let listedFor: string | null = null;
    return changes.map(({ cards, query }) => {
      // Drawn before the effect runs, with what it was listed for till now.
      const drawn = cardsRowListed(cards, query, listedFor);
      listedFor = cardsRowFor(cards, query, listedFor);
      return [drawn, cardsRowListed(cards, query, listedFor)];
    });
  };

  test('stays as the cards go, until the search changes', () => {
    assert.deepEqual(
      steps([
        { cards: true, query: 'Go to Capture' },
        // The card's time ran out: the row stays, before and after.
        { cards: false, query: 'Go to Capture' },
        // Something else typed: it goes.
        { cards: false, query: 'Go to Captur' },
        // Typed back as it was: the cards are still gone, so it doesn't
        // come back.
        { cards: false, query: 'Go to Capture' },
      ]),
      [
        [true, true],
        [true, true],
        [false, false],
        [false, false],
      ],
    );
  });

  test('is never listed where no cards showed for the search', () => {
    assert.deepEqual(steps([{ cards: false, query: 'Go to' }]), [
      [false, false],
    ]);
    assert.equal(cardsRowListed(false, '', null), false);
  });

  test('↵ on it with the cards gone says so, and runs nothing else', async () => {
    const done: string[] = [];
    await assert.rejects(
      runGoToCards(
        { itemId: GO_TO_CARDS.id, action: 'run' },
        {
          shown: () => false,
          goTo: () => {
            done.push('go to');
            return false;
          },
          hide: async () => {
            done.push('hide');
          },
        },
      ),
      { message: 'No capture cards are on screen now' },
    );
    assert.equal(NO_CARDS, 'No capture cards are on screen now');
    assert.deepEqual(done, []);
  });
});
