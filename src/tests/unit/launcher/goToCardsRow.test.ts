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
  commandItems,
  listedCommands,
} from '../../../renderer/launcher/providers/commands';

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
