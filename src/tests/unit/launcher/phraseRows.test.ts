// A row offered for a phrase, such as one that ends a process, is run only
// by hand: the page names it by the id it was handed this show, and the
// core checks every run against what it handed out. Nothing else can name
// one: not a link, which the app passes to the core as it came, not a
// hotkey or a pin, which keep ids from show to show, and not a script or
// another app, which reach the core with no show of their own. These are
// the checks the core runs, as the app's page and main meet them.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkItemId,
  checkRunRequest,
  ITEM_ACTIONS,
} from 'offlane-core/shared/launcher/commands';
import {
  DEEP_LINK_KINDS,
  deepLinkFor,
} from 'offlane-core/shared/launcher/deepLink';
import { pinnable, readItemIds } from 'offlane-core/shared/launcher/pins';
import {
  phraseItemId,
  phraseRowOf,
} from 'offlane-core/shared/launcher/systemPhrases';
import { parseDeepLink } from '../../../main/deepLink';
import { runStop } from '../../../shared/launcher/dialRow';

const tools = new Set<string>();
const noTools = { ids: new Set<string>(), takeFiles: new Set<string>() };

/** A row that ends a process, as the core hands one out: its id is made
 *  anew for each show. */
const endRow = phraseItemId('free-port', 'end-3000-7f3a9c');
const dialRow = phraseItemId('dont-sleep', 'dial');

/** What the core handed out this show. */
const shown = new Set([endRow, dialRow]);

const run = (itemId: string, more: Record<string, unknown> = {}) => ({
  itemId,
  action: 'run',
  query: 'kill 3000',
  ...more,
});

describe('a phrase’s row is run only by hand', () => {
  test('the page runs one it was handed this show', () => {
    assert.deepEqual(checkItemId(endRow, tools, shown), {
      kind: 'phrase',
      itemId: endRow,
      card: 'free-port',
      row: 'end-3000-7f3a9c',
    });
    assert.ok(checkRunRequest(run(endRow), tools, shown));
  });

  test('once the panel has hidden, or in another show, it is refused', () => {
    assert.equal(checkRunRequest(run(endRow), tools, new Set()), null);
    assert.equal(checkRunRequest(run(endRow), tools, new Set([dialRow])), null);
    // A row of the same card, under an id that wasn't handed out.
    assert.equal(
      checkRunRequest(
        run(phraseItemId('free-port', 'end-3000-000000')),
        tools,
        shown,
      ),
      null,
    );
  });

  test('a link names it, but the app only passes the link on, and the core refuses it', () => {
    const link = deepLinkFor(endRow);
    // Kept as it came: the app decides nothing about what it runs.
    assert.deepEqual(parseDeepLink(link, noTools), { kind: 'run', url: link });
    // No link is ever made to one, and none runs with no show of its own.
    assert.ok(!DEEP_LINK_KINDS.includes('phrase'));
    assert.equal(checkItemId(endRow, tools), null);
  });

  test('it can’t be given a hotkey, a link, a pin or a place in the empty launcher', () => {
    const offered: readonly string[] = ITEM_ACTIONS.phrase;
    for (const action of [
      'set-hotkey',
      'copy-deep-link',
      'pin',
      'set-alias',
      'hide-item',
    ]) {
      assert.ok(!offered.includes(action), action);
    }
    assert.equal(pinnable(endRow), false);
    // Read back from a file of pins, it is left out.
    assert.deepEqual(readItemIds([endRow, 'command:system-sleep'], 10), [
      'command:system-sleep',
    ]);
  });

  test('an id that only looks like one is no row', () => {
    for (const forged of [
      'phrase:free-port',
      'phrase:Free-Port:end',
      'phrase:free-port:end/../x',
      'phrase:free-port:end 3000',
      `phrase:free-port:${'a'.repeat(65)}`,
    ]) {
      assert.equal(phraseRowOf(forged), null, forged);
      assert.equal(checkItemId(forged, tools, new Set([forged])), null);
    }
  });

  test('a dial’s stop is asked for only on a phrase’s row, and only in range', () => {
    const awake = (stop: unknown) =>
      checkRunRequest(
        { itemId: dialRow, action: 'stay-awake', query: 'awake', stop },
        tools,
        shown,
      );
    assert.equal(awake(3)?.kind, 'phrase');
    for (const bad of [-1, 1.5, 24, '2', null, Number.NaN]) {
      assert.equal(awake(bad), null, String(bad));
    }
    assert.equal(
      checkRunRequest(
        { itemId: 'command:system-sleep', action: 'run', query: '', stop: 0 },
        tools,
        shown,
      ),
      null,
    );
    // The page sends a stop only for a row that has a dial.
    assert.equal(
      runStop({ id: 'command:system-sleep' }, null, 'sleep'),
      undefined,
    );
  });
});
