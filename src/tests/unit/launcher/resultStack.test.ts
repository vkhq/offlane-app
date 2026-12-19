// The run cards under the search field, the list under them and the footer
// over the list's end: the cards' stack keeps to a height of its own and
// scrolls inside itself, the list's first heading is never left under it,
// and the list ends above the footer however short the cards make it.
// Drawn to markup and read from the page's classes and tokens, as there is
// no layout here to measure.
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

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the list is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

const { ResultList } =
  require('../../../renderer/launcher/ResultList') as typeof import('../../../renderer/launcher/ResultList');
const { JobCards } =
  require('../../../renderer/launcher/JobCards') as typeof import('../../../renderer/launcher/JobCards');

const launcherDir = path.join(
  import.meta.dirname,
  '../../../renderer/launcher',
);
const css = readFileSync(path.join(launcherDir, 'launcher.css'), 'utf8');
const app = readFileSync(path.join(launcherDir, 'LauncherApp.tsx'), 'utf8');
const footer = readFileSync(path.join(launcherDir, 'Footer.tsx'), 'utf8');

/** A launcher token's value, as launcher.css writes it. */
const token = (name: string) =>
  new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm')
    .exec(css)?.[1]
    ?.replace(/\s+/g, ' ')
    .replace(/\(\s/g, '(')
    .replace(/\s\)/g, ')')
    .trim();

/** A token in pixels. */
const pixels = (name: string) => {
  const value = token(name);
  assert.match(value ?? '', /^\d+px$/, `--${name} is in pixels`);
  return Number.parseInt(value!, 10);
};

const NOTE =
  'Saved as look-three-test (3).txt (110 bytes) in the Download Folder, so it isn’t deleted with the original.';

// Runs under way, as their cards are never folded away: all six are drawn.
const jobs: QuickJob[] = Array.from({ length: 6 }, (_, index) => ({
  id: `job-${index}`,
  toolId: 'convert-document',
  label: `look-three-test (${index}).md`,
  title: `Converting look-three-test (${index}).md`,
  detail: '40%\nThis can take a few minutes.',
  state: 'running',
  progress: 40,
  made: 0,
  opens: true,
}));

const finished = (state: 'done' | 'failed', index = 0) =>
  finishedItem({
    id: `0b6f3c56-1f3e-4c8e-9d2a-5e7f8a9b0c1${index}`,
    title: `Converted look-three-test (${index}).md`,
    detail: NOTE,
    state,
    made: state === 'done' ? 1 : 0,
    endedAt: 0,
    carded: false,
    seen: false,
    retry: false,
  });

const appRow = (id: string): LauncherItem => ({
  id: `app:${id}`,
  source: 'app',
  title: id,
  actions: ['open'],
});

describe('six run cards above the list', () => {
  const markup = renderToStaticMarkup(
    createElement(JobCards, {
      jobs,
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
    }),
  );

  test('scroll inside a stack of a fixed height, which keeps its own', () => {
    const stack =
      /<div class="([^"]*)"><div id="launcher-jobs" role="region" aria-label="Jobs" class="([^"]*)"/.exec(
        markup,
      );
    assert.ok(stack, 'the stack sits in a frame of its own');
    const [, frame = '', region = ''] = stack;
    // The frame is never squeezed, nor grown: it is as tall as the stack,
    // which is never taller than its token.
    assert.match(frame, /\bshrink-0\b/);
    assert.match(region, /\bmax-h-launcher-jobs\b/);
    assert.match(region, /\boverflow-y-auto\b/);
    // The space under the stack is the frame's, outside what scrolls, so
    // it is always there between the stack and the list's first heading.
    assert.match(frame, /\bpb-/);
    assert.doesNotMatch(region, /\b(?:p|pb|py|mb|my)-/);
    // Every card is in the part that scrolls, and keeps its own height.
    const cards = [
      ...markup.matchAll(/<div data-job="[^"]+" class="([^"]*)"/g),
    ];
    assert.equal(cards.length, 6);
    const inside = markup.slice(markup.indexOf('id="launcher-jobs"'));
    assert.equal([...inside.matchAll(/data-job=/g)].length, 6);
    for (const [, classes = ''] of cards) {
      assert.match(classes, /\bshrink-0\b/);
    }
  });

  test('are more than the stack holds, so they scroll', () => {
    // A card is at least its buttons' height, its padding and its edge.
    const leastCard = pixels('spacing-launcher-card-button') + 16 + 2;
    assert.ok(6 * leastCard > pixels('spacing-launcher-jobs'));
    // Two cards are seen whole, with the top of a third.
    assert.ok(2 * leastCard < pixels('spacing-launcher-jobs'));
  });

  test('come before the list in the panel, never over it', () => {
    // In the panel's column, one after the other: the stack, then the
    // list, which takes what is left and scrolls under its own top edge.
    const cards = app.indexOf('<JobCards');
    const list = app.indexOf('ref={listRefSet}');
    assert.ok(cards > 0 && list > cards);
    assert.match(app, /className="relative flex h-full flex-col"/);
    const between = app.slice(cards, list);
    assert.doesNotMatch(between, /\babsolute\b|-mt-|-mb-/);
    assert.match(
      app.slice(list, app.indexOf('<ResultList', list)),
      /\bmin-h-0 flex-1\b[^`]*\boverflow-y-auto\b/,
    );
  });
});

describe('the first section heading under the cards', () => {
  const markup = renderToStaticMarkup(
    createElement(ResultList, {
      sections: [
        {
          heading: 'Just Finished',
          items: [finished('done', 0), finished('done', 1)],
        },
        { heading: 'Do Now', items: [appRow('Safari'), appRow('Notes')] },
      ],
      selected: 0,
      onSelect: () => {},
      onRun: () => {},
    }),
  );
  const rows = [
    ...markup.matchAll(/<div id="launcher-result-(\d+)"[^>]*class="([^"]*)"/g),
  ].map(([, index, classes = '']) => ({ index: Number(index), classes }));

  test('is brought into view with its first row, whole', () => {
    assert.equal(rows.length, 4);
    // The first row of each section keeps its heading's height above it
    // when it is scrolled to, so the heading is never cut at the top.
    for (const { index, classes } of rows) {
      if (index === 0 || index === 2) {
        assert.match(classes, /\bscroll-mt-launcher-heading\b/);
      } else {
        assert.doesNotMatch(classes, /\bscroll-mt-/);
      }
    }
    assert.match(
      markup,
      /<p id="[^"]*-heading-0" class="[^"]*\bh-launcher-heading\b/,
    );
  });
});

describe('the list’s end, above the footer', () => {
  test('fades out over a fixed length just above the footer', () => {
    const list = /ref=\{listRefSet\}[\s\S]*?className=\{`([^`]*)`\}/.exec(app);
    assert.ok(list);
    const [, classes = ''] = list;
    assert.match(classes, /\blauncher-list-fade\b/);
    // Not a share of the list, which reaches the footer only while the
    // list is tall.
    assert.doesNotMatch(classes, /\bmask-b-from-\d+%/);
    // The last row, and the selected one, stop clear of the fade.
    assert.match(classes, /\bpb-launcher-list-end\b/);
    assert.match(classes, /\bscroll-pb-launcher-list-end\b/);
    const fade = /@utility launcher-list-fade \{([^}]*)\}/.exec(css)?.[1];
    assert.ok(fade);
    assert.match(
      fade.replace(/\s+/g, ' '),
      /black calc\(100% - var\(--spacing-launcher-list-end\)\), transparent calc\(100% - var\(--spacing-launcher-footer\)\)/,
    );
    assert.equal(
      token('spacing-launcher-list-end'),
      'calc(var(--spacing-launcher-footer) + var(--spacing-launcher-list-fade))',
    );
  });

  test('is where the footer begins: its bar and the space under it', () => {
    // The footer lies over the list's foot, its bar on the space under it.
    const bars = [
      ...footer.matchAll(
        /className="absolute inset-x-0 bottom-0 flex [^"]*\bpb-2\b[^"]*"/g,
      ),
    ];
    assert.ok(bars.length >= 1);
    // So does a list's whose note is drawn whole: in the panel's column,
    // over the list's foot by as much, and lifting it by what is taller.
    const placed = /export const barPlace = [\s\S]*?`([^`]*)`;/.exec(footer);
    assert.ok(placed);
    assert.match(placed[1], /'relative -mt-launcher-footer shrink-0'/);
    assert.match(placed[1], /'absolute inset-x-0 bottom-0'/);
    assert.match(placed[1], /\bpb-2\b/);
    assert.match(footer, /flex h-launcher-bar shrink-0 items-center/);
    // pb-2 is 8px.
    assert.equal(
      pixels('spacing-launcher-footer'),
      pixels('spacing-launcher-bar') + 8,
    );
  });
});

describe('a Just Finished row’s note', () => {
  const draw = (item: LauncherItem) =>
    renderToStaticMarkup(
      createElement(ResultList, {
        sections: [{ heading: 'Just Finished', items: [item] }],
        selected: 0,
        onSelect: () => {},
        onRun: () => {},
      }),
    );

  test('is read whole, though cut on screen', () => {
    // In the row's name, which the row takes from an element that is never
    // read on its own.
    const names = (markup: string, spoken: string) =>
      markup.includes('aria-labelledby="launcher-result-0-name"') &&
      markup.includes(
        `<span id="launcher-result-0-name" hidden="">${spoken}</span>`,
      );
    const markup = draw(finished('done'));
    assert.ok(
      names(markup, `Converted look-three-test (0).md, ${NOTE}`),
      markup,
    );
    // A run that failed still says so, the note's stop left out before
    // the comma.
    assert.ok(
      names(
        draw(finished('failed')),
        `Converted look-three-test (0).md, ${NOTE.slice(0, -1)}, Failed`,
      ),
    );
  });

  test('is there whole under the pointer', () => {
    const markup = draw(finished('done'));
    assert.match(
      markup,
      new RegExp(
        `<span title="${NOTE.replace(/[()]/g, '\\$&')}" class="[^"]*\\btruncate\\b`,
      ),
    );
  });

  test('other rows are read from what they show', () => {
    assert.doesNotMatch(
      draw(appRow('Safari')),
      /role="option"[^>]*aria-label=/,
    );
  });
});
