// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's colours in Dark Mode: every colour token has a dark
// value, words keep 4.5:1 on what they sit on in both looks, and the main
// window's parts draw with tokens rather than a colour fixed in one look.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

const rendererDir = path.join(import.meta.dirname, '../../renderer');
const theme = readFileSync(path.join(rendererDir, 'theme.css'), 'utf8');
const indexCss = readFileSync(path.join(rendererDir, 'index.css'), 'utf8');

/** The tokens a block of CSS sets, by name, as written. */
function tokensIn(block: string): Map<string, string> {
  return new Map(
    [...block.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)].map(
      ([, name, value]) => [name, value.replace(/\s+/g, ' ').trim()],
    ),
  );
}

/** The block a selector or at-rule opens, braces matched. */
function blockAfter(css: string, opener: string): string {
  const start = css.indexOf(`${opener} {`);
  assert.ok(start >= 0, `${opener} is there`);
  let depth = 0;
  for (let at = css.indexOf('{', start); at < css.length; at++) {
    if (css[at] === '{') depth++;
    if (css[at] === '}' && --depth === 0) {
      return css.slice(css.indexOf('{', start) + 1, at);
    }
  }
  throw new Error(`${opener} isn't closed`);
}

const light = tokensIn(blockAfter(theme, '@theme'));
const dark = tokensIn(blockAfter(theme, ':root.dark'));
const colourNames = [...light.keys()].filter((name) =>
  name.startsWith('--color-'),
);

/** A colour written as #rgb or #rrggbb, as sRGB channels 0 to 1; null for
 *  anything else (a mix, a palette colour, a see-through one). */
function channels(value: string | undefined): number[] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value ?? '')?.[1];
  if (!hex) return null;
  const full =
    hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) / 255);
}

/** WCAG's relative luminance. */
function luminance([r, g, b]: number[]): number {
  const linear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast between two tokens in one look's set. */
function contrast(
  set: Map<string, string>,
  front: string,
  back: string,
): number {
  const a = channels(set.get(`--color-${front}`));
  const b = channels(set.get(`--color-${back}`));
  assert.ok(a && b, `${front} and ${back} are plain colours`);
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the theme’s colours', () => {
  test('every colour token has a dark value', () => {
    assert.ok(colourNames.length >= 40);
    const missing = colourNames.filter((name) => !dark.has(name));
    assert.deepEqual(missing, []);
  });

  test('the dark set names no token the light one hasn’t', () => {
    const strays = [...dark.keys()].filter(
      (name) => name.startsWith('--color-') && !light.has(name),
    );
    assert.deepEqual(strays, []);
  });

  test('every dark colour is written out, not borrowed from the palette', () => {
    // A palette colour no light utility uses isn't written into the page,
    // so a dark value naming one would be nothing.
    for (const name of colourNames) {
      assert.doesNotMatch(dark.get(name) ?? '', /var\(/, name);
    }
  });

  test('shadows have dark values too, and the page’s scrollbars and controls are dark', () => {
    for (const name of [...light.keys()].filter((one) =>
      one.startsWith('--shadow-'),
    )) {
      assert.ok(dark.has(name), `${name} has a dark value`);
    }
    assert.match(blockAfter(theme, ':root.dark'), /color-scheme: dark;/);
  });

  test('paper stays white, with black ink, in both looks', () => {
    for (const set of [light, dark]) {
      assert.equal(set.get('--color-paper'), '#ffffff');
      assert.equal(set.get('--color-paper-ink'), '#1d1d1f');
    }
  });

  test('the window’s own wash and veil come from tokens', () => {
    for (const utility of [
      'sidebar-gradient',
      'sidebar-glass',
      'flow-canvas',
    ]) {
      const body = blockAfter(indexCss, `@utility ${utility}`);
      assert.doesNotMatch(body, /#[0-9a-f]{3,6}\b|rgb\(/i, utility);
    }
    // The light material can't be left to show through a dark page.
    assert.match(
      indexCss,
      /html\.vibrant:is\(\.material-follows, :not\(\.dark\)\) \.sidebar-gradient \{\s*background: none;/,
    );
  });
});

describe('words in Dark Mode', () => {
  const surfaces = [
    'canvas',
    'panel',
    'inspector',
    'group',
    'card',
    'field',
    'well',
    'popup',
    'menu',
    'wash',
  ];
  /** What must read at 4.5:1, on what. */
  const pairs: [string, string[]][] = [
    ['ink', [...surfaces, 'raised', 'brand-soft', 'flow-soft']],
    ['ink-soft', [...surfaces, 'brand-soft']],
    ['brand-text', ['canvas', 'wash', 'group', 'brand-soft']],
    ['accent-text', ['canvas', 'wash', 'group']],
    ['flow-text', ['canvas', 'wash', 'group']],
    ['flow-ink', ['flow-soft']],
    ['danger', ['canvas', 'wash', 'group', 'card', 'brand-soft']],
    ['danger-strong', ['brand-soft']],
    ['warning', ['canvas', 'wash', 'group', 'card']],
    ['warning-strong', ['warning-soft']],
    ['success', ['canvas', 'wash', 'success-soft']],
    ['info', ['info-soft']],
    ['link', ['canvas', 'wash']],
    ['feed-ink', ['canvas', 'wash']],
    ['feed-meta', ['canvas', 'wash']],
    ['feed-heading', ['canvas', 'wash']],
    ['accent-ink', ['accent-fill']],
    ['canvas', ['ink']],
    ['paper-ink', ['paper']],
  ];
  for (const [front, backs] of pairs) {
    test(`${front} reads on ${backs.join(', ')}`, () => {
      for (const back of backs) {
        const ratio = contrast(dark, front, back);
        assert.ok(ratio >= 4.5, `${front} on ${back}: ${ratio.toFixed(2)}`);
      }
    });
  }

  test('a pressed tool’s icon, in the brand’s colour, stands out at 3:1', () => {
    const ratio = contrast(dark, 'brand-text', 'raised');
    assert.ok(ratio >= 3, `brand-text on raised: ${ratio.toFixed(2)}`);
  });

  test('a focus ring in the accent stands out at 3:1', () => {
    for (const back of ['canvas', 'wash', 'group', 'field']) {
      const ratio = contrast(dark, 'accent', back);
      assert.ok(ratio >= 3, `accent on ${back}: ${ratio.toFixed(2)}`);
    }
  });
});

describe('white words on the brand’s red', () => {
  /** White against a token's colour in one look. */
  const onWhite = (set: Map<string, string>, back: string) => {
    const colour = channels(set.get(`--color-${back}`));
    assert.ok(colour, `${back} is a plain colour`);
    return 1.05 / (luminance(colour) + 0.05);
  };

  test('read at 4.5:1 on the strong red, in both looks', () => {
    for (const [name, set] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      const ratio = onWhite(set, 'brand-strong');
      assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}`);
    }
    // The brand's own red stays where no words sit on it.
    assert.equal(light.get('--color-brand'), '#e5432a');
    assert.equal(dark.get('--color-brand'), '#e5432a');
    assert.equal(light.get('--color-brand-strong'), '#d63c24');
    assert.equal(dark.get('--color-brand-strong'), '#d63c24');
  });
});

describe('the shade behind a dialog', () => {
  /** A colour written as rgb(r g b / a), as its channels 0 to 255 and its
   *  alpha. */
  function rgba(value: string | undefined): number[] {
    const found = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value ?? '');
    assert.ok(found, `${value} is written as rgb() with an alpha`);
    return found.slice(1).map(Number);
  }

  test('dims with ink in light, and darkens with black in Dark Mode', () => {
    const ink = channels(light.get('--color-ink'))?.map((c) =>
      Math.round(c * 255),
    );
    assert.deepEqual(rgba(light.get('--color-scrim')), [...(ink ?? []), 0.15]);
    const [r, g, b, a] = rgba(dark.get('--color-scrim'));
    assert.deepEqual([r, g, b], [0, 0, 0]);
    assert.ok(a >= 0.4 && a <= 0.5, `${a} is between 40% and 50%`);
  });

  test('every overlay dims with the scrim, never with ink, which lightens in Dark Mode', () => {
    const files = readdirSync(rendererDir, {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => file.endsWith('.tsx'));
    // A backdrop's classes are on one line, with the inset that stretches
    // it over the window.
    const backdrops = files.flatMap((file) =>
      readFileSync(path.join(rendererDir, file), 'utf8')
        .split('\n')
        .filter((line) => /\binset-0\b/.test(line))
        .map((body) => ({ file, body })),
    );
    assert.deepEqual(
      backdrops
        .filter(({ body }) => /\bbg-ink\/\d+/.test(body))
        .map(({ file, body }) => `${file}: ${body}`),
      [],
    );
    // The dialogs and sheets known to have a backdrop all use the scrim.
    for (const file of [
      'pdf/sign/MakeSignature.tsx',
      'components/SettingsModal.tsx',
      'engines/Sheet.tsx',
      'components/StopRunsDialog.tsx',
      'pdf/board/MoveTo.tsx',
      'pdf/viewer/Things.tsx',
      'recipes/SaveRecipeSheet.tsx',
      'settings/folder/StepDialog.tsx',
      'components/Toolkits.tsx',
      'components/LauncherFileSearch.tsx',
      'usage/AskCard.tsx',
      'pad/Switcher.tsx',
    ]) {
      assert.ok(
        backdrops.some(
          (found) => found.file === file && /\bbg-scrim\b/.test(found.body),
        ),
        `${file} dims with the scrim`,
      );
    }
  });
});

describe('a range slider', () => {
  test('has a dark empty track in Dark Mode, and the brand’s red up to its thumb', () => {
    const track = channels(dark.get('--color-track'));
    assert.ok(track, 'the dark track is a colour written out');
    // Dark, as the surfaces it sits on are, not the nearly white track
    // Chromium draws.
    assert.ok(luminance(track) < 0.15, `${dark.get('--color-track')} is dark`);
    assert.ok(channels(light.get('--color-track')), 'a light track too');
    assert.equal(light.get('--color-brand'), '#e5432a');
    assert.equal(dark.get('--color-brand'), '#e5432a');
    const utility = blockAfter(indexCss, '@utility range-brand');
    assert.match(utility, /appearance: none;/);
    assert.match(utility, /var\(--color-brand\) 0 calc\([^;]*var\(--fill/);
    assert.match(utility, /var\(--color-track\) 0/);
  });

  test('every one that shows is drawn by range-brand, filled to its value', () => {
    // The speed's slider is unseen over a pill of its own, and the volume's
    // sits on a video's dark controls in both looks.
    const ownLook = new Set([
      'toolkit/SpeedEditor.tsx',
      'toolkit/PlayerModal.tsx',
    ]);
    const found = readdirSync(rendererDir, {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((file) => file.endsWith('.tsx') && !ownLook.has(file))
      .flatMap((file) =>
        [
          ...readFileSync(path.join(rendererDir, file), 'utf8').matchAll(
            /<input\b(?:(?!<input\b)[\s\S])*?\/>/g,
          ),
        ]
          .map(([input]) => ({ file, input }))
          .filter(({ input }) => input.includes('type="range"')),
      );
    assert.ok(found.length >= 3, 'the sliders are found');
    for (const { file, input } of found) {
      assert.match(input, /\brange-brand\b/, `${file} draws with range-brand`);
      assert.match(
        input,
        /style=\{rangeFill\(/,
        `${file} says how far it fills`,
      );
      assert.doesNotMatch(input, /\baccent-brand\b/, file);
    }
  });
});

describe('words in light, as before', () => {
  test('ink and ink-soft read on the greys text sits on', () => {
    for (const back of ['canvas', 'panel', 'group', 'card', 'well']) {
      for (const front of ['ink', 'ink-soft']) {
        const ratio = contrast(light, front, back);
        assert.ok(ratio >= 4.5, `${front} on ${back}: ${ratio.toFixed(2)}`);
      }
    }
    assert.ok(contrast(light, 'ink-soft', 'brand-soft') >= 4.5);
  });
});

describe('the main window’s parts', () => {
  // The windows the main window's page draws alone stay light for now, and
  // the launcher and Pad have their own looks.
  const skipped = /^renderer\/(?:launcher|pad|activity|tidy|meetings)\//;
  // Ink as a signature or a PDF's text is written: on paper, in both looks.
  const paperInk = /^renderer\/pdf\/sign\/(?:TextThing|TypeIt)\.tsx$/;
  const srcDir = path.join(import.meta.dirname, '../..');
  const parts = ['renderer', 'tools'].flatMap((dir) =>
    readdirSync(path.join(srcDir, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${dir}/${file}`)
      .filter((file) => !skipped.test(file)),
  );

  test('draw no words in a deep shade, or a pale fill, that is fixed in one look', () => {
    const found = parts.flatMap((file) =>
      paperInk.test(file)
        ? []
        : [
            ...readFileSync(path.join(srcDir, file), 'utf8').matchAll(
              /\b(?:text-[a-z]+-(?:[6-9]00|950)|bg-[a-z]+-(?:50|100|200))\b/g,
            ),
          ].map(([utility]) => `${file}: ${utility}`),
    );
    assert.deepEqual(found, []);
  });

  test('put white words only on the strong red, never the brand’s own', () => {
    // White icons alone, with no words, stay on the brand's own red: a
    // trim handle's chevron and a page gap's scissors.
    const iconsOnly: [string, string][] = [
      [
        'renderer/toolkit/TrimEditor.tsx',
        '-inset-y-0.5 grid place-items-center bg-brand text-white',
      ],
      ['renderer/pdf/board/Gap.tsx', 'group-hover/gap:bg-brand'],
    ];
    const found = parts.flatMap((file) =>
      [
        ...readFileSync(path.join(srcDir, file), 'utf8').matchAll(
          /(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g,
        ),
      ]
        .map(([, , body]) => body)
        .filter(
          // A class list, not a stretch of markup between two quotes.
          (body) =>
            !/[<>]/.test(body) &&
            /\bbg-brand(?![-\w/])/.test(body) &&
            /\btext-white\b/.test(body) &&
            !iconsOnly.some(
              ([where, mark]) => file === where && body.includes(mark),
            ),
        )
        .map((body) => `${file}: ${body}`),
    );
    assert.deepEqual(found, []);
  });

  test('edge every ink swatch, so black and blue show on any surface', () => {
    const edge = /export const SWATCH_EDGE = 'border border-([a-z-]+)';/.exec(
      readFileSync(path.join(srcDir, 'renderer/pdf/sign/ink.ts'), 'utf8'),
    )?.[1];
    assert.ok(edge, 'the edge is one token');
    for (const [name, set] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      for (const back of [
        'canvas',
        'inspector',
        'panel',
        'group',
        'card',
        'popup',
        'wash',
      ]) {
        const ratio = contrast(set, edge, back);
        assert.ok(ratio >= 3, `${name}, on ${back}: ${ratio.toFixed(2)}`);
      }
    }
    for (const file of [
      'renderer/pdf/sign/MakeSignature.tsx',
      'renderer/pdf/sign/TextThing.tsx',
    ]) {
      const swatches = [
        ...readFileSync(path.join(srcDir, file), 'utf8').matchAll(
          /className=\{`size-5 rounded-full[^`]*`\}/g,
        ),
      ].map(([one]) => one);
      assert.equal(swatches.length, 1, file);
      assert.match(swatches[0], /\$\{SWATCH_EDGE\}/, file);
    }
  });

  test('put no ink-coloured words on a fixed white', () => {
    const found = parts.flatMap((file) =>
      [
        ...readFileSync(path.join(srcDir, file), 'utf8').matchAll(
          /(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g,
        ),
      ]
        .map(([, , body]) => body)
        .filter(
          (body) =>
            /\bbg-white\b(?!\/)/.test(body) && /\btext-ink\b/.test(body),
        )
        .map((body) => `${file}: ${body}`),
    );
    assert.deepEqual(found, []);
  });
});
