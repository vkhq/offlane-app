// One, two and six run cards above the launcher's list: the list's first
// heading is whole below the cards once the list's height has changed, the
// cards' stack fades where a card is cut off at its edge, and the keys go
// where one ↵ does what is shown: to the search field when a file is handed
// over, up the list rather than into the cards from a row below its first,
// and never shown on a row while a card has them.
//
// There is no layout here, so the panel is laid out from the launcher's own
// tokens, with a card as tall as Chromium draws one with a two-line note.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import {
  heldAnew,
  scrollForHeight,
  shownSelected,
  stackEdges,
  upToCards,
} from '../../../shared/launcher/resultStack';
import { PANEL_HEIGHT } from '../../../shared/launcher/size';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { JobCards } =
  require('../../../renderer/launcher/JobCards') as typeof import('../../../renderer/launcher/JobCards');

const launcherDir = path.join(
  import.meta.dirname,
  '../../../renderer/launcher',
);
const css = readFileSync(path.join(launcherDir, 'launcher.css'), 'utf8');
const app = readFileSync(path.join(launcherDir, 'LauncherApp.tsx'), 'utf8');
const cardsSource = readFileSync(
  path.join(launcherDir, 'JobCards.tsx'),
  'utf8',
);

/** A launcher token in pixels, as launcher.css writes it. */
const pixels = (name: string) => {
  const value = new RegExp(`^\\s*--${name}:\\s*(\\d+)px;`, 'm').exec(css)?.[1];
  assert.ok(value, `--${name} is in pixels`);
  return Number(value);
};

const HEADER = pixels('spacing-launcher-header');
const HEADING = pixels('spacing-launcher-heading');
const ROW = pixels('spacing-launcher-row');
const STACK = pixels('spacing-launcher-jobs');
const LIST_END =
  pixels('spacing-launcher-footer') + pixels('spacing-launcher-list-fade');
/** A card with a two-line note, as Chromium draws it; the gap between
 *  cards (gap-1.5) and the space under the stack (pb-1.5). */
const CARD = 74;
const GAP = 6;
const UNDER = 6;

/** The stack's height and the list's, with `cards` cards. */
const laidOut = (cards: number) => {
  const content = cards * CARD + (cards - 1) * GAP;
  const stack = Math.min(content, STACK);
  return {
    content,
    stack,
    list: PANEL_HEIGHT - HEADER - stack - UNDER,
  };
};

const job = (index: number): QuickJob => ({
  id: `job-${index}`,
  toolId: 'convert-document',
  label: `look-three-test (${index}).md`,
  title: `Converted look-three-test (${index}).md`,
  detail: 'Saved as look-three-test.txt (110 bytes) in the Download Folder.',
  state: 'done',
  progress: null,
  made: 1,
  endedAt: 0,
});

for (const cards of [1, 2, 6]) {
  describe(`${cards} run card${cards > 1 ? 's' : ''} above the list`, () => {
    const { content, stack, list } = laidOut(cards);

    test('the first heading is whole below them, however the list was scrolled', () => {
      // Scrolled while the list was shorter: the panel growing from slim,
      // or the cards coming in above it.
      for (const before of [0, 20, HEADING, 120]) {
        const top = scrollForHeight({
          top: before,
          height: list,
          // The first row of the first section, under its heading.
          row: { top: HEADING, bottom: HEADING + ROW },
          above: HEADING,
          below: LIST_END,
        });
        assert.equal(top, 0, `from ${before}`);
      }
    });

    test('a row further down is brought into view with its heading', () => {
      // Suggestions' first row, under a Just Finished of six rows.
      const rowTop = HEADING + 6 * ROW + HEADING;
      const top = scrollForHeight({
        top: 0,
        height: list,
        row: { top: rowTop, bottom: rowTop + ROW },
        above: HEADING,
        below: LIST_END,
      });
      if (rowTop + ROW + LIST_END <= list) {
        assert.equal(top, 0);
      } else {
        // The row clear of the footer, and its heading whole above it.
        assert.equal(top + list, rowTop + ROW + LIST_END);
        assert.ok(rowTop - HEADING >= top);
      }
    });

    test('the stack ends on a clean edge: a fade wherever a card is cut', () => {
      assert.ok(stack <= STACK);
      const edges = stackEdges(0, content, stack);
      assert.equal(edges.above, false);
      // Only six are more than the stack holds, and fade at its foot.
      assert.equal(edges.below, cards === 6);
      if (cards === 6) {
        const end = stackEdges(content - stack, content, stack);
        assert.deepEqual(end, { above: true, below: false });
        const middle = stackEdges(40, content, stack);
        assert.deepEqual(middle, { above: true, below: true });
      }
    });

    test('every card is in the stack that scrolls and fades', () => {
      const markup = renderToStaticMarkup(
        createElement(JobCards, {
          jobs: Array.from({ length: cards }, (_, index) => job(index)),
          focusId: null,
          inputRef: createRef<HTMLInputElement>(),
          onAction: () => {},
          onUndo: () => {},
        }),
      );
      const region =
        /<div id="launcher-jobs" role="region" aria-label="Jobs" class="([^"]*)"/.exec(
          markup,
        )?.[1];
      assert.ok(region);
      assert.match(region, /\bmax-h-launcher-jobs\b/);
      assert.match(region, /\boverflow-y-auto\b/);
      assert.match(region, /\blauncher-stack-fade\b/);
      assert.equal([...markup.matchAll(/data-job=/g)].length, cards);
    });
  });
}

describe('the fade at the stack’s edges', () => {
  test('is a launcher token, set on the edge the page marks', () => {
    assert.ok(pixels('spacing-launcher-stack-fade') > 0);
    const fade = /@utility launcher-stack-fade \{([\s\S]*?)\n\}/.exec(css)?.[1];
    assert.ok(fade);
    assert.match(
      fade,
      /&\[data-above\] \{\s*--launcher-stack-above: var\(--spacing-launcher-stack-fade\);/,
    );
    assert.match(
      fade,
      /&\[data-below\] \{\s*--launcher-stack-below: var\(--spacing-launcher-stack-fade\);/,
    );
    assert.match(cardsSource, /data-above=\{edges\.above \|\| undefined\}/);
    assert.match(cardsSource, /data-below=\{edges\.below \|\| undefined\}/);
  });
});

describe('the list as its height changes', () => {
  test('is scrolled afresh, unless it keeps its place after a re-rank', () => {
    assert.match(app, /new ResizeObserver\(/);
    assert.match(app, /if \(holdingNow\.current \|\| height === 0\) return;/);
    assert.match(app, /list\.scrollTop = scrollForHeight\(/);
  });

  test('a hidden list, or no selected row, is left as it is or put at its top', () => {
    const base = { top: 50, above: 0, below: LIST_END };
    assert.equal(scrollForHeight({ ...base, height: 0, row: null }), 50);
    assert.equal(scrollForHeight({ ...base, height: 200, row: null }), 0);
  });
});

describe('a file handed over while a card shows', () => {
  test('takes the keys to the search field', () => {
    assert.equal(heldAnew(null, { id: 'held-1' }), true);
    assert.equal(heldAnew('held-1', { id: 'held-2' }), true);
    // The same file again, or nothing held, leaves the keys where they are.
    assert.equal(heldAnew('held-1', { id: 'held-1' }), false);
    assert.equal(heldAnew('held-1', null), false);
    // As main's word comes, and before any card can take them back.
    const onHeld = app.slice(app.indexOf('window.launcher.onHeld('));
    assert.match(
      onHeld,
      /if \(heldAnew\(heldRef\.current\?\.id, incoming\)\) \{\s*setFocusJob\(null\);\s*inputRef\.current\?\.focus\(\);\s*\}/,
    );
  });

  test('no card takes them back as its run goes on', () => {
    // A card whose buttons change keeps the keys only while nothing else
    // has them since.
    assert.match(
      cardsSource,
      /if \(held\.current && keysFree\(ref\.current\)\) \{\s*focusMain\(ref\.current, ring\.current\);/,
    );
  });
});

describe('↑ in the search field with cards above', () => {
  test('goes to the cards only from the first row, or no row', () => {
    assert.equal(upToCards(0), true);
    assert.equal(upToCards(-1), true);
    // A starting row further down moves up the list.
    assert.equal(upToCards(2), false);
    assert.match(
      app,
      /jobs\.length > 0 && upToCards\(selected\) && focusJobs\(\)/,
    );
  });
});

describe('one highlight at a time', () => {
  test('no list row is shown selected while a card has the keys', () => {
    assert.equal(shownSelected(3, true), -1);
    assert.equal(shownSelected(3, false), 3);
    assert.match(
      app,
      /shownSelected\(selected, keysInCards && jobs\.length > 0\)/,
    );
    // Followed wherever the keys go, as a card that goes with them fires
    // nothing as they leave.
    assert.match(app, /addEventListener\('focusin', onFocusIn\)/);
  });
});
