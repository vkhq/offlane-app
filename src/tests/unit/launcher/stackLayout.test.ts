// One, two and six run cards above the launcher's list, and conversions
// one after another: the list is placed so that no heading is ever cut off
// at its top under the cards, whatever it was scrolled to before; the
// cards' stack fades where a card is cut off at its edge; and the keys go
// where one ↵ does what is shown.
//
// The list is laid out from what ResultList itself draws: its headings and
// rows, in its order, each as tall as its own class's launcher token. The
// list's height under the cards is as Chromium lays out the panel with
// them, measured; and every height besides is tried too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { finishedItem } from 'offlane-core/shared/launcher/finished';
import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  heldAnew,
  type ListPlace,
  listRowsKey,
  listShownKey,
  placedFromTop,
  placeList,
  scrolledSincePlaced,
  shownSelected,
  type PlaceWhy,
  type Span,
  stackEdges,
  stackToTop,
  upToCards,
} from '../../../shared/launcher/resultStack';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { focusJobs, JobCards } =
  require('../../../renderer/launcher/JobCards') as typeof import('../../../renderer/launcher/JobCards');
const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');
const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');

const launcherDir = path.join(
  import.meta.dirname,
  '../../../renderer/launcher',
);
const css = readFileSync(path.join(launcherDir, 'launcher.css'), 'utf8');
const app = readFileSync(path.join(launcherDir, 'LauncherApp.tsx'), 'utf8');
const keysPlace = readFileSync(
  path.join(launcherDir, 'useKeysPlace.ts'),
  'utf8',
);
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

/** What is kept clear under the selected row, and under the list's last:
 *  the footer and the fade above it. */
const LIST_END =
  pixels('spacing-launcher-footer') + pixels('spacing-launcher-list-fade');

/** The list, as ResultList draws it: each heading and row in its order,
 *  as tall as the launcher token its class names. */
function layOut(sections: { heading: string; items: LauncherItem[] }[]) {
  const markup = renderToStaticMarkup(
    createElement(ResultList, {
      sections,
      selected: 0,
      onSelect: () => {},
      onRun: () => {},
    }),
  );
  const root = /<div id="launcher-results"[^>]*class="([^"]*)"/.exec(markup);
  assert.ok(root);
  // Its own space under the last row: pb-1.
  assert.match(root[1]!, /\bpb-1\b/);
  const headings: Span[] = [];
  const rows: (Span & { heading: Span; first: boolean })[] = [];
  let y = 0;
  let heading: Span | null = null;
  const parts = markup.matchAll(
    /<(?:p|div) id="launcher-result(?:s-heading-\d+|-\d+)"[^>]*?class="([^"]*)"/g,
  );
  for (const [tag, classes = ''] of parts) {
    const size = /\bh-launcher-([a-z-]+)\b/.exec(classes)?.[1];
    assert.ok(size, `a height of its own: ${tag}`);
    const span = { top: y, bottom: y + pixels(`spacing-launcher-${size}`) };
    y = span.bottom;
    // By its id, which marks it as a heading and not a row.
    if (tag.startsWith('<p id="launcher-results-heading-')) {
      heading = span;
      headings.push(span);
    } else {
      assert.ok(heading);
      rows.push({ ...span, heading, first: rows.at(-1)?.heading !== heading });
    }
  }
  return { headings, rows, content: y + 4 + LIST_END };
}

const run = (index: number) =>
  finishedItem({
    id: `0b6f3c56-1f3e-4c8e-9d2a-5e7f8a9b0c${String(index).padStart(2, '0')}`,
    title: `Converted look-three-test (${index}).md`,
    detail: 'Saved as look-three-test.txt (110 bytes) in the Download Folder.',
    state: 'done',
    made: 1,
    endedAt: 0,
    carded: false,
    seen: true,
    retry: false,
  });

const appRow = (title: string): LauncherItem => ({
  id: `app:${title}`,
  source: 'app',
  title,
  actions: ['open'],
});

const SUGGESTIONS = ['Safari', 'Notes', 'Mail', 'Music', 'Maps', 'Photos'];

/** The list after a run: the runs passed over under Just Finished, then
 *  the suggestions, whose first is the starting row. */
const afterRun = (passedOver: number) =>
  layOut([
    {
      heading: 'Just Finished',
      items: Array.from({ length: passedOver }, (_, index) => run(index)),
    },
    { heading: 'Suggestions', items: SUGGESTIONS.map(appRow) },
  ]);

/** The list's height under the cards, as Chromium lays out the 475-high
 *  panel with them: while the newest card's run is under way, and once it
 *  has ended (its progress bar gone, its note's lines come). Six fill the
 *  stack to its height either way. */
const MEASURED: Record<number, readonly number[]> = {
  1: [320, 332],
  2: [240, 252],
  6: [229, 229],
};

/** The list placed for `row`, from `top`, at `height`. */
const place = (
  list: ReturnType<typeof layOut>,
  row: number,
  height: number,
  top: number,
  fromTop: boolean,
) => {
  const at = list.rows[row]!;
  const place: ListPlace = {
    top,
    height,
    max: Math.max(0, list.content - height),
    below: LIST_END,
    headings: list.headings,
    row: at,
    heading: at.heading,
    first: at.first,
    fromTop,
  };
  return placeList(place);
};

/** What is seen at the list's top edge, scrolled to `at`. */
const atTopEdge = (list: ReturnType<typeof layOut>, at: number) => ({
  headingCut: list.headings.some((one) => one.top < at && at < one.bottom),
  rowCut: list.rows.some((one) => one.top < at && at < one.bottom),
});

/** The list with nothing run before: the suggestions only, whose fourth
 *  is the starting row, as the core's mark of a safe first row puts it. */
const suggestionsOnly = () =>
  layOut([
    {
      heading: 'Suggestions',
      items: ['Safari', 'Notes', 'Mail', 'Download Video', 'Maps'].map(appRow),
    },
  ]);

for (const cards of [1, 2, 3, 6]) {
  // Three cards fill the stack to its height, as six do.
  const heights = MEASURED[cards === 3 ? 6 : cards]!;
  describe(`${cards} run card${cards > 1 ? 's' : ''} above the list, after a run`, () => {
    for (const height of heights) {
      test(`the list ${height} high, the starting row its fourth: at its top, the first heading whole`, () => {
        const list = suggestionsOnly();
        const start = 3;
        // Scrolled before, as the held file's rows were, or not at all.
        for (const before of [0, 19, 32, 78, 89, 184]) {
          const at = place(list, start, height, before, true);
          assert.equal(at, 0, `from ${before}`);
          assert.equal(atTopEdge(list, at).headingCut, false);
          // The starting row stays in sight, if under the footer's fade.
          assert.ok(list.rows[start]!.top < at + height - LIST_END);
        }
      });
    }

    for (const passedOver of [4, 5]) {
      const list = afterRun(passedOver);
      const start = passedOver;
      for (const height of heights) {
        test(`${passedOver} finished rows, the list ${height} high: at its top, Just Finished whole, the starting row still selected`, () => {
          for (const before of [0, 37, 78, 89, 184, 300]) {
            const at = place(list, start, height, before, true);
            assert.equal(at, 0, `from ${before}`);
            assert.equal(atTopEdge(list, at).headingCut, false);
            // The first heading is Just Finished's, whole at the top.
            assert.equal(list.headings[0]!.top, 0);
          }
          // Moved from there, ↓ to the row after it: in sight, clear of
          // the footer, with no heading cut.
          const moved = place(list, start + 1, height, 0, false);
          const row = list.rows[start + 1]!;
          assert.ok(row.top >= moved);
          assert.ok(row.bottom + LIST_END <= moved + height);
          assert.equal(atTopEdge(list, moved).headingCut, false);
        });
      }
    }
  });
}

describe('six conversions in a row', () => {
  test('each run places the list again from its top, its height the same or not', () => {
    // A card more each run; the stack is full from the third on, so the
    // list's height stays the same, but what is above its rows changes.
    const keys = new Set<string>();
    for (let cards = 1; cards <= 6; cards += 1) {
      const handed = listShownKey(cards - 1, 'held-file');
      const ran = listShownKey(cards, null);
      assert.notEqual(handed, ran);
      keys.add(handed);
      keys.add(ran);
    }
    assert.equal(keys.size, 12);
    // Its rows on their own are another key, which places it as a move.
    assert.notEqual(
      listRowsKey([{ heading: 'Suggestions', items: [appRow('Safari')] }]),
      listRowsKey([{ heading: 'Suggestions', items: [appRow('Notes')] }]),
    );
  });

  test('the page places the list by those keys', () => {
    assert.match(
      app,
      /shown: listShownKey\(jobs\.length, attached\?\.id\),\s*rows: listRowsKey\(sections\),/,
    );
    assert.match(app, /free: chosenRow < 0,/);
  });
});

describe('a list the person has scrolled', () => {
  test('is left where they put it as a card changes height', () => {
    assert.equal(scrolledSincePlaced(0, 100), true);
    assert.equal(scrolledSincePlaced(184, 184.4), false);
    assert.equal(scrolledSincePlaced(null, 100), false);
  });

  test('is placed again when the browser, not the person, moved it', () => {
    // At its last row the list is scrolled as far as it goes. A running
    // card that ends grows the list, and the browser pulls its scroll back
    // to the new end: that is no scroll of the person's, and the list is
    // placed again, or a heading can be left cut at its top.
    const list = afterRun(5);
    const last = list.rows.length - 1;
    let clamped = 0;
    for (const [running, ended] of [MEASURED[1]!, MEASURED[2]!]) {
      for (let height = running; height <= 400; height += 1) {
        const grown = height + (ended - running);
        const at = place(list, last, height, 0, false);
        const max = Math.max(0, list.content - grown);
        if (at <= max) continue;
        clamped += 1;
        assert.equal(scrolledSincePlaced(at, max, max), false);
        assert.equal(
          atTopEdge(list, place(list, last, grown, max, false)).headingCut,
          false,
          `${height} high, grown to ${grown}`,
        );
      }
    }
    assert.ok(clamped > 0);
    // Scrolled by the person short of the end, it is still theirs.
    assert.equal(scrolledSincePlaced(300, 250, 288), true);
    assert.equal(scrolledSincePlaced(200, 288, 288), true);
  });

  test('moving the selection from there scrolls only as far as it must', () => {
    const list = afterRun(5);
    // Scrolled to 100 by the person, ↓ to the row after the starting row.
    const at = place(list, 6, 332, 100, false);
    const row = list.rows[6]!;
    assert.ok(row.bottom + LIST_END <= at + 332);
    assert.ok(at >= 100);
    assert.equal(atTopEdge(list, at).headingCut, false);
  });
});

describe('the list, at every height', () => {
  test('never stops with a heading cut at its top', () => {
    const list = afterRun(5);
    for (let height = 100; height <= 411; height += 1) {
      for (let row = 0; row < list.rows.length; row += 1) {
        for (const fromTop of [true, false]) {
          for (const before of [0, 50, 150]) {
            const at = place(list, row, height, before, fromTop);
            assert.equal(
              atTopEdge(list, at).headingCut,
              false,
              `${height} high, row ${row}, from ${before}`,
            );
            // From its top, at its top; else the selected row in sight.
            if (fromTop) assert.equal(at, 0);
            else {
              assert.ok(list.rows[row]!.top >= at);
              assert.ok(list.rows[row]!.bottom <= at + height);
            }
          }
        }
      }
    }
  });

  test('a hidden list is left as it is; no row, at its top', () => {
    const base = {
      top: 50,
      max: 500,
      below: LIST_END,
      headings: [],
      heading: null,
      first: false,
    };
    assert.equal(
      placeList({ ...base, height: 0, row: null, fromTop: true }),
      50,
    );
    assert.equal(
      placeList({ ...base, height: 200, row: null, fromTop: true }),
      0,
    );
  });
});

describe('the list follows its selection only as it moves', () => {
  test('not on every drawing', () => {
    const list = readFileSync(path.join(launcherDir, 'ResultList.tsx'), 'utf8');
    assert.doesNotMatch(list, /ref=\{\s*active && follow/);
    assert.match(list, /\[follow, selected, selectedItem\]/);
    // The launcher's own list is placed by the page alone.
    assert.match(app, /follow=\{false\}/);
  });
});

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

describe('the cards’ stack', () => {
  test('fades only at an edge with more cards past it', () => {
    // Six cards' content in the stack's height, scrolled to its top, its
    // middle and its end.
    const stack = pixels('spacing-launcher-jobs');
    const content = 6 * 74 + 5 * 6;
    assert.deepEqual(stackEdges(0, content, stack), {
      above: false,
      below: true,
    });
    assert.deepEqual(stackEdges(40, content, stack), {
      above: true,
      below: true,
    });
    assert.deepEqual(stackEdges(content - stack, content, stack), {
      above: true,
      below: false,
    });
    // One or two that fit: no fade.
    assert.deepEqual(stackEdges(0, 74, 74), { above: false, below: false });
  });

  test('is drawn with every card in what scrolls and fades', () => {
    // Runs under way, as their cards are never folded away.
    for (const cards of [1, 2, 6]) {
      const markup = renderToStaticMarkup(
        createElement(JobCards, {
          jobs: Array.from({ length: cards }, (_, index) => ({
            ...job(index),
            state: 'running' as const,
            progress: 40,
          })),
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
    }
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
  });
});

describe('a file handed over while a card shows', () => {
  test('takes the keys to the search field', () => {
    assert.equal(heldAnew(null, { id: 'held-1' }), true);
    assert.equal(heldAnew('held-1', { id: 'held-2' }), true);
    // The same file again, or nothing held, leaves the keys where they are.
    assert.equal(heldAnew('held-1', { id: 'held-1' }), false);
    assert.equal(heldAnew('held-1', null), false);
    const onHeld = app.slice(app.indexOf('window.launcher.onHeld('));
    assert.match(
      onHeld,
      /if \(heldAnew\(heldRef\.current\?\.id, incoming\)\) \{\s*inputRef\.current\?\.focus\(\);\s*\}/,
    );
  });

  test('no card takes them back as its run goes on', () => {
    // As the cards are drawn with their effects run, see cardKeys.test.ts.
    assert.doesNotMatch(cardsSource, /focusMain|keysFree/);
  });
});

describe('↑ in the search field with cards above', () => {
  test('goes to the cards only from the first row, or no row', () => {
    assert.equal(upToCards(0), true);
    assert.equal(upToCards(-1), true);
    assert.equal(upToCards(2), false);
    // To the stack's last row, so ↑ goes up through it in order.
    assert.match(
      app,
      /jobs\.length > 0 &&\s*upToCards\(selected\) &&\s*focusJobs\('foot'\)/,
    );
    // ↑ from the walkthrough's card, which is under the stack, too.
    assert.match(
      app,
      /onAbove=\{\(\) => jobs\.length > 0 && focusJobs\('foot'\)\}/,
    );
  });
});

describe('one highlight at a time', () => {
  test('no list row is shown selected while a card has the keys', () => {
    assert.equal(shownSelected(3, true), -1);
    assert.equal(shownSelected(3, false), 3);
    assert.match(
      app,
      /shownSelected\(\s*selected,\s*cardButton !== null && jobs\.length > 0,?\s*\)/,
    );
    assert.match(keysPlace, /addEventListener\('focusin', onFocusIn\)/);
  });
});

describe('after a run starts', () => {
  test('the keys stay in the search field: no card takes them', () => {
    // What comes of a run: the search field has the keys, whatever it
    // started, and the run's card is never handed them.
    const settle = app.slice(app.indexOf('const settle = '));
    const body = settle.slice(0, settle.indexOf('\n  };\n'));
    assert.match(
      body,
      /inputRef\.current\?\.focus\(\);\s*if \(result\.job\) return;/,
    );
    assert.doesNotMatch(app, /setFocusJob|focusId=/);
  });

  test('so one ↵ never presses a card’s button: the footer names the row’s action', () => {
    const row = appRow('Download Video');
    const markup = renderToStaticMarkup(
      createElement(Footer, { item: row, toast: null }),
    );
    assert.match(markup, />Open Application</);
    assert.doesNotMatch(markup, /Copy/);
  });
});

describe('moving the keys into the cards', () => {
  test('gives the top card’s main button the keys, or the last row’s, with the ring', () => {
    const calls: [string, FocusOptions | undefined][] = [];
    const selectors: string[] = [];
    /** A row of the stack, whose first button but its title has `name`. */
    const row = (name: string) => ({
      querySelector: (selector: string) => {
        selectors.push(selector);
        return {
          focus: (options?: FocusOptions) => calls.push([name, options]),
        };
      },
    });
    const was = globalThis.document;
    globalThis.document = {
      querySelector: (selector: string) => {
        selectors.push(selector);
        return { children: [row('top'), row('middle'), row('line')] };
      },
    } as unknown as Document;
    try {
      assert.equal(focusJobs(), true);
      assert.equal(focusJobs('foot'), true);
    } finally {
      globalThis.document = was;
    }
    assert.deepEqual(calls, [
      ['top', { focusVisible: true }],
      ['line', { focusVisible: true }],
    ]);
    assert.equal(selectors[0], '#launcher-jobs');
    assert.equal(selectors[1], 'button:not([data-title])');
  });

  test('the footer then names that button, not the row', () => {
    const markup = renderToStaticMarkup(
      createElement(Footer, {
        item: appRow('Download Video'),
        toast: null,
        card: 'Copy',
      }),
    );
    assert.match(markup, />Copy<\/span><kbd[^>]*>↵</);
    assert.doesNotMatch(markup, /Open Application/);
    // Each of a card's buttons says what it does, for the footer.
    const markupCards = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [{ ...job(0), opens: true }],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const buttons = [...markupCards.matchAll(/<button[^>]*>/g)];
    assert.ok(buttons.length > 1);
    for (const [button] of buttons) assert.match(button, /data-says="[^"]+"/);
    assert.match(
      keysPlace,
      /const onFocusIn = \(\) => setCardButton\(focusedCardButton\(\)\);/,
    );
    assert.match(app, /const \{ cardButton, keysInSearch \} = useKeysPlace\(/);
    assert.match(
      app,
      /card=\{\s*cardButton !== null && jobs\.length > 0 \? cardButton : undefined\s*\}/,
    );
  });
});

describe('the cards’ stack, scrolled', () => {
  test('goes back to its top as a new card comes, unless the keys are in it', () => {
    const before = new Set(['a', 'b']);
    assert.equal(stackToTop(before, ['c', 'a', 'b'], false), true);
    assert.equal(stackToTop(new Set(), ['a'], false), true);
    // The button with the keys stays in sight.
    assert.equal(stackToTop(before, ['c', 'a', 'b'], true), false);
    // Cards that only change, or go, leave it where it is.
    assert.equal(stackToTop(before, ['a', 'b'], false), false);
    assert.equal(stackToTop(before, ['a'], false), false);
    assert.match(
      cardsSource,
      /if \(region && stackToTop\(shown\.current, ids, keysIn\)\) region\.scrollTop = 0;/,
    );
  });

  test('goes back to its top as the keys leave it', () => {
    assert.match(
      cardsSource,
      /if \(region && !region\.contains\(event\.target as Node\)\) \{\s*region\.scrollTop = 0;/,
    );
    assert.match(
      cardsSource,
      /document\.addEventListener\('focusin', onFocusIn\);\s*return \(\) => document\.removeEventListener\('focusin', onFocusIn\);/,
    );
  });

  test('draws its scroll bar beside the cards, not over their edge', () => {
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [job(0)],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const frame = /<div class="([^"]*)"><div id="launcher-jobs"/.exec(
      markup,
    )?.[1];
    const region = /<div id="launcher-jobs"[^>]*class="([^"]*)"/.exec(
      markup,
    )?.[1];
    assert.ok(frame && region);
    // The space at the right is what scrolls, where the bar is drawn.
    assert.match(frame, /\bpl-2\b/);
    assert.doesNotMatch(frame, /\b(?:px|pr)-/);
    assert.match(region, /\bpr-launcher-scroll-gutter\b/);
    assert.match(region, /\boverflow-y-auto\b/);
  });
});

describe('the scroll bars of the cards and the list, at their widest', () => {
  /** How wide macOS draws an overlay scroll bar's track as the pointer is
   *  over it, at the right edge of what scrolls; narrower otherwise. */
  const WIDEST_BAR = 16;
  const NARROW_BAR = 11;
  /** Tailwind's spacing step, which px-2 and pl-2 are two of. */
  const STEP = 4;
  /** The panel's width, as wide as it is drawn at any size. */
  const PANEL = 750;
  const gutter = pixels('spacing-launcher-scroll-gutter');

  /** A length the CSS gives as a calc of that gutter and steps. */
  const listGutter = () => {
    const calc =
      /--spacing-launcher-list-gutter:\s*calc\(\s*var\(--spacing-launcher-scroll-gutter\)\s*-\s*var\(--spacing\)\s*\*\s*(\d+)\s*\)/.exec(
        css,
      );
    assert.ok(calc, 'the list gutter is the scroll gutter less px-2');
    return gutter - STEP * Number(calc[1]);
  };

  test('the cards’ right edge stays clear of the bar, narrow or wide', () => {
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: Array.from({ length: 6 }, (_, index) => job(index)),
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const region = /<div id="launcher-jobs"[^>]*class="([^"]*)"/.exec(
      markup,
    )?.[1];
    assert.ok(region);
    // What scrolls runs to the panel's right edge, where the bar is drawn;
    // the cards in it end the gutter short of that edge.
    assert.match(region, /\bpr-launcher-scroll-gutter\b/);
    const cardRight = PANEL - gutter;
    for (const bar of [NARROW_BAR, WIDEST_BAR]) {
      assert.ok(cardRight <= PANEL - bar, `a ${bar}-wide bar`);
    }
    // The cards fill what is left, so none runs into the gutter.
    for (const [, classes = ''] of markup.matchAll(
      /<div data-job="[^"]*"[^>]*class="([^"]*)"/g,
    )) {
      assert.doesNotMatch(classes, /\b(?:-?m[rx]-|w-|translate-x)/);
    }
  });

  test('so do the list’s rows, which end where the cards do', () => {
    const list =
      /<div\s+ref=\{listRefSet\}[\s\S]*?className=\{`([^`]*)`\}/.exec(app)?.[1];
    assert.ok(list);
    assert.match(list, /\boverflow-y-auto\b/);
    assert.match(list, /\bpr-launcher-list-gutter\b/);
    // The rows' own px-2 inside it.
    const rows = renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Suggestions', items: [appRow('Safari')] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );
    assert.match(
      /<div id="launcher-results"[^>]*class="([^"]*)"/.exec(rows)?.[1] ?? '',
      /\bpx-2\b/,
    );
    const rowRight = PANEL - listGutter() - 2 * STEP;
    assert.equal(rowRight, PANEL - gutter);
    assert.ok(rowRight <= PANEL - WIDEST_BAR);
  });
});

describe('why the list is placed, not which row is selected', () => {
  const why = (over: Partial<PlaceWhy> = {}): PlaceWhy => ({
    shown: '1|',
    rows: 'rows',
    query: '',
    opened: 1,
    selected: 5,
    selectedId: 'start',
    free: true,
    ...over,
  });

  test('from its top after a run, a card or held file, a reopen, or the field cleared', () => {
    assert.equal(placedFromTop(null, why(), undefined, false), true);
    // A run: a card more, and the selection set afresh to the starting row.
    assert.equal(
      placedFromTop(
        why({ selected: 6, selectedId: 'next', free: false }),
        why({ shown: '2|', rows: 'more' }),
        undefined,
        false,
      ),
      true,
    );
    // A held file handed over, or let go.
    assert.equal(
      placedFromTop(why(), why({ shown: '1|held' }), undefined, false),
      true,
    );
    assert.equal(
      placedFromTop(why({ opened: 1 }), why({ opened: 2 }), undefined, false),
      true,
    );
    assert.equal(
      placedFromTop(why({ query: 'sa' }), why({ query: '' }), undefined, false),
      true,
    );
    // A run's rows come after its card, the starting row the same.
    assert.equal(
      placedFromTop(
        why(),
        why({ rows: 'with the run', selected: 6 }),
        undefined,
        true,
      ),
      true,
    );
  });

  test('as a move for anything else', () => {
    // Text typed.
    assert.equal(
      placedFromTop(why(), why({ query: 's', selected: 0 }), undefined, true),
      false,
    );
    // Back from a tool picked first: the text before, its row chosen.
    assert.equal(
      placedFromTop(
        why({ query: 'mov' }),
        why({ query: '', selected: 9, selectedId: 'tool', free: false }),
        undefined,
        true,
      ),
      false,
    );
    // The held file's rows offered again, its row chosen where it now is.
    assert.equal(
      placedFromTop(
        why({ selected: 2, selectedId: 'row', free: false }),
        why({ rows: 'again', selected: 7, selectedId: 'row', free: false }),
        undefined,
        true,
      ),
      false,
    );
    // A refused row left: the selection goes to another starting row.
    assert.equal(
      placedFromTop(
        why({ selected: 0, selectedId: 'refused' }),
        why({ rows: 'without it', selected: 4, selectedId: 'start' }),
        undefined,
        true,
      ),
      false,
    );
    // Its rows changed, placed before as a move.
    assert.equal(
      placedFromTop(why(), why({ rows: 'more' }), undefined, false),
      false,
    );
  });

  test('not for a move of the person’s, onto the starting row too', () => {
    assert.equal(
      placedFromTop(
        why({ selected: 6, selectedId: 'next' }),
        why(),
        'start',
        true,
      ),
      false,
    );
  });

  /** The list after a run with five runs passed over, placed as the page
   *  places it, step by step: what each step changed, and the person's
   *  move if there was one. */
  const walk = (
    height: number,
    steps: { change: Partial<PlaceWhy>; movedTo?: string }[],
  ) => {
    const list = afterRun(5);
    let before: PlaceWhy | null = null;
    let fromTop = false;
    let top = 0;
    const tops: number[] = [];
    for (const { change, movedTo } of steps) {
      const now: PlaceWhy = { ...(before ?? why()), ...change };
      fromTop = placedFromTop(before, now, movedTo, fromTop);
      top = place(list, now.selected, height, top, fromTop);
      before = now;
      tops.push(top);
    }
    return { list, tops };
  };

  /** Whether row `row` is seen, clear of the footer, with no heading cut. */
  const inView = (
    list: ReturnType<typeof afterRun>,
    row: number,
    at: number,
    height: number,
  ) => {
    const span = list.rows[row]!;
    assert.ok(span.top >= at, `${at}`);
    assert.ok(span.bottom + LIST_END <= at + height, `${at}`);
    assert.equal(atTopEdge(list, at).headingCut, false);
  };

  const start = 5;
  /** After a run: at its top, the starting row selected. */
  const ran = { change: { selected: start, selectedId: `row-${start}` } };

  for (const height of [...MEASURED[2]!, ...MEASURED[6]!]) {
    test(`↓ then ↑ back onto the starting row, the list ${height} high: the row is in view`, () => {
      const { list, tops } = walk(height, [
        ran,
        {
          change: {
            selected: start + 1,
            selectedId: `row-${start + 1}`,
            free: false,
          },
          movedTo: `row-${start + 1}`,
        },
        {
          change: { selected: start, selectedId: `row-${start}`, free: false },
          movedTo: `row-${start}`,
        },
      ]);
      assert.equal(tops[0], 0);
      inView(list, start, tops[2]!, height);
    });

    test(`Back from a tool picked first, the list ${height} high: row 9 is in view`, () => {
      const { list, tops } = walk(height, [
        ran,
        // The tool picked first: its files listed for what is typed.
        { change: { query: 'mov', selected: 0, selectedId: 'file' } },
        // Back: the text before it, and the tool's row, 9, chosen again.
        {
          change: { query: '', selected: 9, selectedId: 'row-9', free: false },
        },
      ]);
      inView(list, 9, tops[2]!, height);
    });

    test(`the app moving the selection to a held file's row, the list ${height} high: the row is in view`, () => {
      const { list, tops } = walk(height, [
        { change: { shown: '1|held', selected: 0, selectedId: 'row-0' } },
        // Offered again: the row it was on, now further down (heldReselect).
        {
          change: {
            rows: 'again',
            selected: 8,
            selectedId: 'row-0',
            free: false,
          },
        },
      ]);
      assert.equal(tops[0], 0);
      inView(list, 8, tops[1]!, height);
    });

    test(`a click on a row, the list ${height} high: it is in view, the list moved no further than it must`, () => {
      // Scrolled by the person to see the rows, then a row there clicked.
      const list = afterRun(5);
      const scrolled = 120;
      for (let row = 0; row < list.rows.length; row += 1) {
        const span = list.rows[row]!;
        // Only rows the person can see to click.
        if (span.top < scrolled || span.bottom + LIST_END > scrolled + height) {
          continue;
        }
        const fromTop = placedFromTop(
          why({ selected: 5, selectedId: 'row-5' }),
          why({ selected: row, selectedId: `row-${row}`, free: false }),
          `row-${row}`,
          true,
        );
        assert.equal(fromTop, false);
        assert.equal(place(list, row, height, scrolled, fromTop), scrolled);
      }
    });
  }

  test('the page marks the person’s moves and the panel’s shows', () => {
    assert.match(
      app,
      /const select = \(index: number\) => \{[\s\S]*?movedTo\.current = rows\[index\]\?\.id \?\? null;/,
    );
    assert.match(app, /opened: showSeq,\s*movedTo,/);
    assert.match(app, /onSelect=\{select\}/);
  });
});

describe('after Try Again', () => {
  test('the new card takes no keys, so one ↵ after it never presses Copy', () => {
    // What comes of a card's button: a note, if it asks; the keys are left
    // where they were, as no card is ever handed them.
    const action = app.slice(app.indexOf('const jobAction = '));
    const body = action.slice(0, action.indexOf('\n  /**'));
    assert.match(
      body,
      /\.then\(\(\{ ask \}\) => \{\s*if \(ask\) setToast\(ask\);\s*\}\)/,
    );
    assert.doesNotMatch(body, /focus|job\)/);
    // No card takes the keys as it is drawn, or as its run ends: drawn
    // with their effects run, in cardKeys.test.ts.
    assert.doesNotMatch(cardsSource, /takesKeys|focusId|focusMain/);
    // The card's buttons are drawn with none of them focused.
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [{ ...job(0), retry: true } as QuickJob],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    assert.doesNotMatch(markup, /autofocus|autoFocus/i);
  });
});
