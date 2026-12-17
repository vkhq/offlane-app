// How a row's picture is drawn: one flat white glyph on a solid tile of its
// kind's colour, fitted to its own box, every line one weight once fitted,
// two colours only, and no badge. Drawn to markup, as the page would draw it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Link2 } from '../../../renderer/components/icons';
import {
  DRAWN,
  fitScale,
  fitTransform,
  GAP,
  LINE,
} from '../../../renderer/launcher/artFit';
import {
  boxOf,
  commandArt,
  otherArt,
  type RowArt,
  type TileName,
  toolArt,
} from '../../../renderer/launcher/rowArt';
import { LineIcon, RowIcon } from '../../../renderer/launcher/RowIcon';

const css = readFileSync(
  path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
  'utf8',
);

const draw = (art: RowArt) =>
  renderToStaticMarkup(createElement(RowIcon, { art }));

/** Each path drawn, with what it was drawn with. */
const paths = (markup: string) =>
  [...markup.matchAll(/<path ([^>]*)><\/path>/g)].map(([, attributes]) => ({
    d: attributes.match(/(?:^|\s)d="([^"]*)"/)?.[1],
    className: attributes.match(/class="([^"]*)"/)?.[1],
    fill: attributes.match(/fill="([^"]*)"/)?.[1],
    stroke: attributes.match(/stroke="([^"]*)"/)?.[1],
    width: Number(attributes.match(/stroke-width="([^"]*)"/)?.[1]),
    dash: attributes.match(/stroke-dasharray="([^"]*)"/)?.[1],
  }));

/** The scale the glyph was drawn at, from its transform. */
const scaleOf = (markup: string) =>
  Number(markup.match(/<g transform="[^"]*scale\(([\d.]+)\)"/)?.[1]);

/** Each kind of row's tile, in one colour. */
const colours: Record<TileName, string> = {
  video: '#2b6cf0',
  pdf: '#e5453b',
  images: '#1fa45a',
  audio: '#f08a1c',
  text: '#0f9fb5',
  files: '#8556e8',
  system: '#5f6672',
  brand: 'var(--color-brand)',
  clipboard: '#e0a100',
  link: '#5b5bd6',
  timer: '#e85d8a',
  folder: '#1e9bf0',
  ink: '#30343c',
  web: '#0a84ff',
  quiet: '#c9ccd3',
  none: '#9aa0aa',
};

describe('a row’s picture', () => {
  test('is on a tile of its kind’s one colour, with nothing over it', () => {
    for (const [tile, colour] of Object.entries(colours)) {
      const markup = draw({
        tile: tile as TileName,
        marks: otherArt.done.marks,
      });
      const span = markup.match(/^<span class="([^"]*)"/)?.[1] ?? '';
      // The tile's ground, and the colour its cut-out details are painted
      // in, are both its token.
      assert.match(span, new RegExp(`\\bbg-launcher-tile-${tile}\\b`), tile);
      assert.match(span, new RegExp(`\\btext-launcher-tile-${tile}\\b`), tile);
      assert.match(
        css,
        new RegExp(
          `--color-launcher-tile-${tile}: ${colour.replace(/[()]/g, '\\$&')};`,
        ),
        tile,
      );
      // One solid colour: no gradient and no shadow.
      assert.doesNotMatch(span, /gradient|shadow|from-|to-/, tile);
      assert.doesNotMatch(markup, /Gradient|url\(/, tile);
    }
    assert.doesNotMatch(css, /--shadow-launcher-tile/);
    // The brand's tile is the brand colour itself.
    assert.match(
      readFileSync(
        path.join(import.meta.dirname, '../../../renderer/theme.css'),
        'utf8',
      ),
      /--color-brand: #e5432a;/,
    );
  });

  test('is flat white, and soft is white at half strength', () => {
    assert.match(css, /--color-launcher-glyph: #ffffff;/);
    const drawn = paths(draw(commandArt['command:system-dark-mode']));
    const tones = paths(
      draw({
        tile: 'system',
        marks: [
          ['white', 'M2 2h4'],
          ['soft', 'M2 8h4'],
          ['cut', 'M2 12h4'],
        ],
      }),
    );
    assert.deepEqual(
      tones.map(({ className }) => className),
      ['text-launcher-glyph', 'text-launcher-glyph/50', undefined],
    );
    for (const { fill, stroke } of [...drawn, ...tones]) {
      assert.ok(fill === 'currentColor' || fill === 'none');
      assert.ok(stroke === 'currentColor' || stroke === 'none');
    }
  });

  test('has two colours only: what was dark or coloured is the tile’s', () => {
    const drawn = paths(
      draw({
        tile: 'none',
        marks: [
          ['white', 'M2 2h18v18H2Z'],
          ['dark', 'M4 4h4v4H4Z'],
          ['red', 'M10 4h4v4h-4Z'],
          ['green', 'M4 10h4', 1.5],
          ['blue', 'M10 10h4', 1.5],
        ],
      }),
    );
    // No class, so they take the tile's own colour.
    assert.deepEqual(
      drawn.map(({ className }) => className),
      ['text-launcher-glyph', undefined, undefined, undefined, undefined],
    );
  });

  test('draws no badge', () => {
    const plain = { tile: 'link', marks: otherArt.quicklink.marks } as const;
    for (const badge of ['plus', 'search', 'cross', 'cycle'] as const) {
      assert.equal(draw({ ...plain, badge }), draw(plain));
    }
    const badged = draw(commandArt['command:create-quicklink']);
    assert.doesNotMatch(badged, /<circle/);
    assert.equal(paths(badged).length, otherArt.quicklink.marks.length);
  });

  test('is fitted to its box: its larger side 70% of the tile, centred', () => {
    // A box 18 wide and 9 high, about (11, 8.5).
    const box = [2, 4, 20, 13] as const;
    const scale = (0.7 * 22) / 18;
    assert.equal(fitScale(box), scale);
    assert.equal(
      fitTransform(box),
      `translate(${+(11 - scale * 11).toFixed(3)} ${+(11 - scale * 8.5).toFixed(3)}) scale(${+scale.toFixed(4)})`,
    );
    // A tall box is fitted by its height.
    assert.equal(fitScale([5, 1, 9, 17]), (0.7 * 22) / 16);
    // Drawn, the glyph is in that place.
    const art = commandArt['command:history'];
    const box2 = boxOf(art);
    assert.ok(box2);
    assert.match(
      draw(art),
      new RegExp(
        `<g transform="${fitTransform(box2)!.replace(/[().]/g, '\\$&')}">`,
      ),
    );
  });

  test('has every line 1.4 units thick once fitted, but dots as they are', () => {
    // A white line, on a glyph drawn small and so scaled up.
    const done = draw(otherArt.done);
    const [tick] = paths(done);
    assert.ok(Math.abs(tick.width * scaleOf(done) - LINE) < 0.005);
    // A cut line, the clock's hands, on a glyph scaled otherwise.
    const clock = draw(commandArt['command:history']);
    const hands = paths(clock).find(({ d }) => d?.startsWith('M11 7v'));
    assert.ok(hands);
    assert.equal(hands.className, undefined);
    assert.ok(Math.abs(hands.width * scaleOf(clock) - LINE) < 0.005);
    assert.notEqual(scaleOf(done), scaleOf(clock));
    // A soft line, and one of a tool's, are the same weight.
    for (const art of [toolArt['cut-by-words'], toolArt['trim-video']]) {
      const markup = draw(art);
      for (const { width, fill } of paths(markup)) {
        if (fill === 'none') {
          assert.ok(Math.abs(width * scaleOf(markup) - LINE) < 0.005);
        }
      }
    }
    // A cut dot keeps the width it was given; a white one is drawn at the
    // weight white lines are measured at.
    const keys = paths(draw(otherArt.calc)).find(({ d }) =>
      d?.includes('h.01'),
    );
    assert.equal(keys?.width, 1.9);
    const point = paths(draw(otherArt.failed)).find(({ d }) =>
      d?.includes('h.01'),
    );
    assert.equal(point?.width, +(2.9 * DRAWN).toFixed(2));
  });

  test('draws a dark line as a gap in the tile’s colour, then white', () => {
    const art = commandArt['command:mute-microphones'];
    const markup = draw(art);
    const slash = art.marks.find(([tone]) => tone === 'dark');
    assert.ok(slash);
    const drawn = paths(markup).filter(({ d }) => d === slash[1]);
    assert.equal(drawn.length, 2);
    const [gap, line] = drawn;
    // The gap first, in the tile's colour, then the white line on it.
    assert.equal(gap.className, undefined);
    assert.equal(line.className, 'text-launcher-glyph');
    assert.ok(Math.abs(line.width * scaleOf(markup) - LINE) < 0.005);
    assert.ok(Math.abs(gap.width * scaleOf(markup) - (LINE + GAP)) < 0.005);
  });

  test('stands every slash as clear of what it crosses, whatever its scale', () => {
    // Each row with a slash: Mute All Microphones beside the others, whose
    // glyphs are fitted at other scales.
    const slashed = Object.values({ ...commandArt, ...otherArt })
      .filter((art): art is RowArt => art !== undefined)
      .filter(({ marks }) =>
        marks.some(([tone, d]) => tone === 'dark' && d === 'M4.5 4.5l13 13'),
      );
    assert.ok(slashed.includes(commandArt['command:mute-microphones']!));
    assert.ok(slashed.length >= 4);
    const scales = new Set<number>();
    for (const art of slashed) {
      const markup = draw(art);
      const [gap, line] = paths(markup).filter(
        ({ d }) => d === 'M4.5 4.5l13 13',
      );
      const scale = scaleOf(markup);
      scales.add(scale);
      // The same weight and the same gap on the tile, so none looks
      // heavier than another.
      assert.ok(Math.abs(line.width * scale - LINE) < 0.005);
      assert.ok(Math.abs(gap.width * scale - (LINE + GAP)) < 0.005);
    }
    assert.ok(scales.size > 1, 'the slashed glyphs are fitted at other scales');
  });

  test('rounds a filled shape with an edge only when it asks for one', () => {
    const drawn = paths(
      draw({
        tile: 'video',
        marks: [
          ['white', 'M2 2h8v8H2Z', undefined, { edge: true }],
          ['white', 'M12 12h8v8h-8Z'],
          ['white', 'M2 18h8', 2, { dash: '1.6 2.4' }],
        ],
      }),
    );
    assert.equal(drawn[0].stroke, 'currentColor');
    assert.equal(drawn[0].width, 1);
    assert.equal(drawn[1].stroke, 'none');
    assert.equal(drawn[2].dash, '1.6 2.4');
  });

  test('a quicklink’s own icon sits in white on the same tile', () => {
    const markup = renderToStaticMarkup(
      createElement(LineIcon, { Icon: Link2, tile: 'link' }),
    );
    assert.match(markup, /^<span class="[^"]*\bbg-launcher-tile-link\b/);
    assert.match(markup, /<svg[^>]*class="[^"]*\btext-launcher-glyph\b/);
  });
});
