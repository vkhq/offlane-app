// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's glass: the panel's tint is the set's own, whatever lies
// behind, so what lies behind is seen through it; and what is read on it is
// drawn as strong as the lightest and the darkest glass need. The
// arithmetic is done here again from the glass up (glass, tint, fill,
// text), apart from the code that works the colours out and from the
// stylesheet's own text, for every set, both appearances of macOS, every
// ground, and with Increase Contrast and Reduce Transparency on and off.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  contrast,
  hexOf,
  MARK_CONTRAST,
  moreContrast,
  over,
  type Rgba,
  rgbaOf,
  SCHEME_MODES,
  SCHEME_TOKENS,
  type SchemeBody,
  type SchemeColours,
  type SchemeMode,
  schemeProblems,
  type SchemeToken,
  TEXT_CONTRAST,
  withAlpha,
} from 'offlane-core/shared/launcher/scheme';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  schemeInUse,
  type SchemeState,
} from 'offlane-core/shared/launcher/schemeList';
import {
  GLASS_MEDIA,
  glassCss,
  LIGHTEST_DARK_GLASS,
  MEASURED_GLASS,
  MORE_CONTRAST_MEDIA,
  onGlass,
} from '../../../shared/launcher/darkGlass';

const here = import.meta.dirname;
const read = (file: string) => readFileSync(path.join(here, file), 'utf8');
const css = read('../../../renderer/launcher/launcher.css');
const page = read('../../../renderer/launcher/scheme.ts');
const grid = read('../../../renderer/launcher/views/GridView.tsx');

const [own] = BUILT_IN_SCHEMES;
const BUILT_IN = BUILT_IN_SCHEMES.length;

/** A window let through whole, as nothing behind the panel ever is under
 *  a dark set, and as a window is under a card that has no material. */
const WHITE = '#ffffff';
const BLACK = '#000000';

/**
 * What can lie under the tint of a set. Under a dark set: the lightest
 * glass it is drawn for, the glass as measured over a white and a black
 * window, and black whole. Under a light set, whose glass has not been
 * measured: a white and a black window, whole.
 */
const GLASS: Record<SchemeMode, Record<string, string>> = {
  dark: {
    'the lightest glass': '#b4b4b4',
    'the glass measured over a white window': '#a5a5a5',
    'the glass measured over a black window': '#191919',
    'a black window, whole': BLACK,
  },
  light: { 'a white window, whole': WHITE, 'a black window, whole': BLACK },
};

/** Every surface text is written on: the panel itself (which the pill, the
 *  edge tray, a note and a held file's row are too, each a window of the
 *  same page and tint), and each fill over it. */
const SURFACES = {
  'the panel': (set: SchemeColours, panel: Rgba) => panel,
  'the selected row': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(set.active), panel),
  'a row under the pointer': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(withAlpha(set.active, rgbaOf(set.active).a / 2)), panel),
  'the footer’s bar': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(set.bar), panel),
  'a field or a card': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(set.field), panel),
  'the ⌘K menu': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(set.menu), panel),
  'a form’s pill': (set: SchemeColours, panel: Rgba) =>
    over(rgbaOf(withAlpha(set.menu, rgbaOf(set.menu).a * 0.9)), panel),
} as const;
type Surface = keyof typeof SURFACES;
const EVERY_SURFACE = Object.keys(SURFACES) as Surface[];

/** What is read, on which surfaces, and its target there: 4.5:1 for all
 *  text, 3:1 for the lines that say what has the keys. */
const READ: readonly {
  token: SchemeToken;
  on: readonly Surface[];
  target: number;
}[] = [
  { token: 'ink', on: EVERY_SURFACE, target: TEXT_CONTRAST },
  { token: 'soft', on: EVERY_SURFACE, target: TEXT_CONTRAST },
  {
    token: 'faint',
    on: ['the panel', 'a field or a card'],
    target: TEXT_CONTRAST,
  },
  { token: 'focus', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'focus-edge', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'focus-strong', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'error', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'error-soft', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'danger', on: ['the panel', 'the ⌘K menu'], target: TEXT_CONTRAST },
  { token: 'done', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'insert', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'insert-hover', on: ['the panel'], target: TEXT_CONTRAST },
  {
    token: 'calc-unit',
    on: ['the panel', 'the selected row'],
    target: TEXT_CONTRAST,
  },
  {
    token: 'calc-operator',
    on: ['the panel', 'the selected row'],
    target: TEXT_CONTRAST,
  },
];

/** The contrast of a colour on a surface of a set, over this glass; with
 *  `solid`, on the tint's colour whole, as Reduce Transparency draws it. */
const ratio = (
  set: SchemeColours,
  colour: string,
  surface: Surface,
  glass: string,
  solid = false,
): number => {
  const tint = rgbaOf(set.tint);
  const panel = over(solid ? { ...tint, a: 1 } : tint, rgbaOf(glass));
  return contrast(rgbaOf(colour), SURFACES[surface](set, panel));
};

/** Fails for any text of `set` under its target where it is written, with
 *  no exception for any text, ground or glass. */
function assertRead(
  set: SchemeColours,
  mode: SchemeMode,
  what: string,
  solid = false,
): void {
  for (const { token, on, target } of READ) {
    for (const surface of on) {
      for (const [name, glass] of Object.entries(GLASS[mode])) {
        const has = ratio(set, set[token], surface, glass, solid);
        assert.ok(
          has >= target,
          `${what}: ${token} on ${surface} over ${name} has ` +
            `${has.toFixed(2)}:1 and needs ${target}:1`,
        );
      }
    }
  }
}

/** What a stylesheet declares under one media query, by token. */
function declared(sheet: string, media: string): Record<string, string> {
  const from = sheet.indexOf(`@media ${media}`);
  if (from === -1) return {};
  const body = sheet.slice(from, sheet.indexOf('}', from));
  return Object.fromEntries(
    [...body.matchAll(/--color-launcher-([a-z-]+):\s*([^;]+);/g)].map(
      ([, name, value]) => [name, value.trim()],
    ),
  );
}

/** A set with what a stylesheet declares for it laid over. */
function withDeclared(
  set: SchemeColours,
  declarations: Record<string, string>,
): SchemeColours {
  const drawn = { ...set };
  for (const token of SCHEME_TOKENS) {
    if (declarations[token] !== undefined) drawn[token] = declarations[token];
  }
  return drawn;
}

/** Whether Increase Contrast is on, and whether Reduce Transparency is. */
const SETTINGS = [
  { more: false, solid: false, name: 'as it comes' },
  { more: true, solid: false, name: 'with Increase Contrast' },
  { more: false, solid: true, name: 'with Reduce Transparency' },
  { more: true, solid: true, name: 'with both' },
] as const;

/**
 * What a launcher is drawn by, for a scheme, the appearance it is set to
 * and the one macOS is in: the set as main works it out (`set`), and the
 * colours the page's stylesheets then give it (`shown`) with Increase
 * Contrast off or on, read back from the stylesheet's own text, with the
 * dots and fills it declares (`sheet`).
 */
function drawn(
  state: SchemeState,
  mode: SchemeMode,
  systemDark: boolean,
  more = false,
): {
  set: SchemeColours;
  shown: SchemeColours;
  sheet: Record<string, string>;
} {
  const inUse = schemeInUse({ ...state, appearance: mode }, systemDark, mode);
  assert.equal(inUse.mode, mode);
  // The launcher's own dark colours are its CSS's, which has this set.
  const set = inUse.colours ?? own.dark;
  const sheet = declared(
    glassCss(set, mode),
    more ? MORE_CONTRAST_MEDIA : GLASS_MEDIA,
  );
  return {
    set,
    shown: withDeclared(more ? moreContrast(set) : set, sheet),
    sheet,
  };
}

/** Sets of a person's own: each one the core takes as it is. */
const CUSTOM: readonly SchemeBody[] = [
  {
    // A tint so thin that nothing can be read through it over a white
    // window, and greys of its own.
    name: 'Thin',
    dark: {
      ...own.dark,
      tint: '#10141840',
      ink: '#f4f1e8',
      soft: '#b9c2cc',
      faint: '#8a93a0',
      active: '#ffffff26',
      bar: '#ffffff33',
    },
    light: {
      ...own.light,
      tint: '#fffdf540',
      ink: '#201a10',
      soft: '#5c5546',
      faint: '#857d6c',
    },
  },
  {
    // Coloured glass, strong fills, and text that is see-through.
    name: 'Loud',
    dark: {
      ...own.dark,
      tint: '#2a0a3cb3',
      ink: '#ffe9a8f0',
      soft: '#ffe9a8f0',
      active: '#ffffff4d',
      bar: '#7ad9ff59',
      field: '#ffffff40',
      menu: '#3a1450',
      'calc-unit': '#e4f6ff',
      'calc-operator': '#fff3c4',
    },
    light: {
      ...own.light,
      tint: '#d8f0ff8c',
      ink: '#0b2536e6',
      soft: '#0b2536b0',
      active: '#0b253626',
      bar: '#0b253622',
      menu: '#c4e4f8',
    },
  },
  {
    // Already as strong as anything gets.
    name: 'Plain',
    dark: {
      ...own.dark,
      tint: '#000000f2',
      soft: '#ffffff',
      faint: '#ffffff',
      focus: '#ffffff',
      'focus-edge': '#ffffff',
      'focus-strong': '#ffffff',
    },
    light: {
      ...own.light,
      tint: '#fffffff2',
      soft: '#000000',
      faint: '#000000',
      ink: '#000000',
    },
  },
];

const customState = (index: number): SchemeState => ({
  ...DEFAULT_SCHEME_STATE,
  chosen: `custom-${index}`,
  custom: CUSTOM.map((body, at) => ({ id: `custom-${at}`, ...body })),
});

/** Every scheme there is to draw by: each Offlane comes with, and each of
 *  a person's own. */
const EVERY_SCHEME: readonly { name: string; state: SchemeState }[] = [
  ...BUILT_IN_SCHEMES.map(({ id, name }) => ({
    name,
    state: { ...DEFAULT_SCHEME_STATE, chosen: id },
  })),
  ...CUSTOM.map(({ name }, index) => ({ name, state: customState(index) })),
];

/** A block of the launcher's CSS, from `start` to the brace that ends it. */
function block(start: string): string {
  const from = css.indexOf(start);
  assert.notEqual(from, -1, start);
  let depth = 0;
  for (let at = css.indexOf('{', from); at < css.length; at += 1) {
    if (css[at] === '{') depth += 1;
    if (css[at] === '}' && (depth -= 1) === 0) return css.slice(from, at + 1);
  }
  throw new Error(`${start} never ends`);
}

describe('the glass stays at the set’s own tint', () => {
  test('the page’s tint is the set’s, with no stronger one for any desk', () => {
    assert.match(
      css,
      /\nhtml \{\s*height: 100%;\s*background-color: var\(--color-launcher-tint\);\s*\}/,
    );
    assert.match(css, /--color-launcher-tint: rgb\(12 12 12 \/ 0\.6\);/);
    assert.equal(rgbaOf(own.dark.tint).a, 0.6);
    // Nothing is left of the tint that was raised over a light Mac.
    for (const source of [css, page]) {
      assert.doesNotMatch(source, /light-desk|LightDesk/);
    }
    // Only Increase Contrast and Reduce Transparency draw another.
    assert.equal(css.match(/--color-launcher-tint:/g)?.length, 2);
    assert.equal(css.match(/background-color:[^;]*launcher-tint/g)?.length, 3);
  });

  test('every set Offlane comes with keeps its tint, in both appearances of macOS', () => {
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      for (const mode of SCHEME_MODES) {
        for (const systemDark of [false, true]) {
          const { set, shown } = drawn(state, mode, systemDark);
          assert.equal(shown.tint, set.tint, `${name}, ${mode}`);
          assert.doesNotMatch(glassCss(set, mode), /launcher-tint/);
        }
      }
    }
    // And is the same set, drawn the same, whatever macOS is in.
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          assert.deepEqual(
            drawn(state, mode, false, more),
            drawn(state, mode, true, more),
          );
        }
      }
    }
  });

  test('a clear window stays untinted, with or without the blur', () => {
    assert.match(
      css,
      /:root\[data-launcher-clear\] \{\s*background-color: transparent;\s*\}/,
    );
    const solid = block('@media (prefers-reduced-transparency: reduce)');
    assert.match(solid, /:root:not\(\[data-launcher-clear\]\) \{/);
    assert.equal(solid.match(/\{/g)?.length, 2);
  });
});

describe('the glass, as measured', () => {
  /** The panel, and the selected row on it, under the tint the measure
   *  was taken with: the launcher's own at 0.85. */
  const measured = (glass: string) => {
    const panel = over(rgbaOf(withAlpha(own.dark.tint, 0.85)), rgbaOf(glass));
    return [panel, over(rgbaOf(own.dark.active), panel)].map(hexOf);
  };

  test('the glass worked back from the captures gives the captures', () => {
    // Over a pure white window: the panel #232323, the row #393939.
    assert.deepEqual(measured(MEASURED_GLASS.white), ['#232323', '#393939']);
    // Over a pure black one: the panel #0e0e0e, the row #272727 (to one).
    const [panel, row] = measured(MEASURED_GLASS.black);
    assert.equal(panel, '#0e0e0e');
    assert.ok(Math.abs(rgbaOf(row).r - 0x27) <= 1, row);
    assert.deepEqual(MEASURED_GLASS, { white: '#a5a5a5', black: '#191919' });
  });

  test('a dark set is drawn for glass lighter than the measure, its error and a margin', () => {
    assert.equal(LIGHTEST_DARK_GLASS, GLASS.dark['the lightest glass']);
    const lightest = rgbaOf(LIGHTEST_DARK_GLASS).r;
    assert.equal(lightest, 180);
    // The measure is true to about ±7.
    assert.ok(lightest >= rgbaOf(MEASURED_GLASS.white).r + 7 + 8);
    // On it the panel is #4f4f4f at the launcher's own tint.
    assert.equal(
      hexOf(over(rgbaOf(own.dark.tint), rgbaOf(LIGHTEST_DARK_GLASS))),
      '#4f4f4f',
    );
    // The launcher's CSS says the same numbers.
    for (const said of ['#232323', '#393939', '#a5a5a5', '#b4b4b4']) {
      assert.ok(css.includes(said), said);
    }
  });

  test('grey text on the set’s own tint couldn’t be read there, as it was', () => {
    const at = (surface: Surface) =>
      ratio(own.dark, own.dark.soft, surface, LIGHTEST_DARK_GLASS).toFixed(1);
    assert.equal(at('the panel'), '4.1');
    assert.equal(at('the selected row'), '3.4');
    assert.equal(at('the footer’s bar'), '3.2');
    assert.throws(() => assertRead(own.dark, 'dark', 'the set as it is'));
    assert.throws(() => assertRead(own.light, 'light', 'the set as it is'));
  });
});

describe('every set can be read over the glass, at 4.5:1 everywhere', () => {
  for (const { name, state } of EVERY_SCHEME) {
    for (const mode of SCHEME_MODES) {
      for (const systemDark of [false, true]) {
        for (const { more, solid, name: setting } of SETTINGS) {
          const macos = systemDark ? 'Dark' : 'Light';
          test(`${name}, its ${mode} set, macOS ${macos}, ${setting}`, () => {
            const { shown } = drawn(state, mode, systemDark, more);
            assertRead(shown, mode, name, solid);
          });
        }
      }
    }
  }

  test('a person’s own sets are ones the core takes', () => {
    for (const body of CUSTOM) assert.deepEqual(schemeProblems(body), []);
  });

  test('the stylesheet says what the code works out', () => {
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set, shown } = drawn(state, mode, false);
        assert.deepEqual(shown, onGlass(set, mode));
        const more = drawn(state, mode, false, true);
        assert.deepEqual(more.shown, onGlass(moreContrast(set), mode));
      }
    }
  });

  test('a colour that can be read already is left exactly as it is', () => {
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set, shown } = drawn(state, mode, true);
        // Worked out again from what it gave, nothing changes.
        assert.deepEqual(onGlass(shown, mode), shown);
        // Only what is read, and a fill it is read on, is ever changed.
        for (const token of ['line', 'menu', 'icon-tile'] as const) {
          assert.equal(shown[token], set[token]);
        }
      }
    }
    const plain = customState(2);
    for (const mode of SCHEME_MODES) {
      const { set, shown } = drawn(plain, mode, false);
      for (const token of ['tint', 'ink', 'soft', 'faint'] as const) {
        assert.equal(shown[token], set[token], `${mode} ${token}`);
      }
    }
  });

  test('grey text is the least that holds 4.5:1, and stays softer than names', () => {
    const { set, shown } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    assert.equal(shown.soft, '#ffffffd2');
    assert.equal(shown.faint, '#ffffffb0');
    assert.equal(shown.ink, set.ink);
    assert.deepEqual(
      [shown.active, shown.bar, shown.field],
      [set.active, set.bar, set.field],
    );
    // One step fainter, and it falls short on the footer's bar, the
    // lightest ground it is written on; a placeholder, in a field.
    const fainter = { ...shown, soft: '#ffffffd1' };
    assert.throws(
      () => assertRead(fainter, 'dark', 'fainter'),
      /soft on the footer’s bar over the lightest glass/,
    );
    const marks = { ...shown, faint: '#ffffffaf' };
    assert.throws(
      () => assertRead(marks, 'dark', 'fainter'),
      /faint on a field or a card over the lightest glass/,
    );
    // Every built-in dark set's grey text is well short of its ink, and
    // a placeholder softer again.
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      const dark = drawn(state, 'dark', false).shown;
      const [soft, faint] = [rgbaOf(dark.soft).a, rgbaOf(dark.faint).a];
      assert.ok(soft >= 0.8 && soft <= 0.86, `${name}: ${soft}`);
      assert.ok(faint < soft - 0.1, `${name}: ${faint}`);
    }
  });

  test('a card on a window with no glass can be read too', () => {
    // A capture's card is the tint laid straight on the person's window.
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { shown } = drawn(state, mode, false);
        for (const window of [WHITE, BLACK]) {
          const has = ratio(shown, shown.ink, 'the panel', window);
          assert.ok(has >= TEXT_CONTRAST, `${name} ${mode}: ${has}`);
        }
      }
    }
  });

  test('a tint is made stronger only where the set’s ink can’t be read on it', () => {
    // A tint that covers a quarter of what is behind it: over a white
    // window even the ink has nothing to be read on.
    const thin = customState(0);
    for (const mode of SCHEME_MODES) {
      const { set, shown } = drawn(thin, mode, false);
      const [before, after] = [rgbaOf(set.tint), rgbaOf(shown.tint)];
      assert.ok(after.a > before.a, mode);
      assert.deepEqual({ ...after, a: 0 }, { ...before, a: 0 });
      // As little as lets the ink be read: a step less, and it can't.
      const less = { ...shown, tint: withAlpha(shown.tint, after.a - 1 / 255) };
      const worst = (tinted: SchemeColours) =>
        Math.min(
          ...[WHITE, BLACK].map((window) =>
            ratio(tinted, tinted.ink, 'the panel', window),
          ),
        );
      assert.ok(worst(shown) >= TEXT_CONTRAST);
      assert.ok(worst(less) < TEXT_CONTRAST);
      // And still glass: something is seen through it.
      assert.ok(after.a < 0.75, `${mode}: ${after.a}`);
    }
  });

  test('a fill the ink can’t be read on is made fainter, not the tint stronger', () => {
    const { set, shown } = drawn(customState(1), 'dark', false);
    assert.equal(shown.tint, set.tint);
    for (const fill of ['active', 'bar', 'field'] as const) {
      const [before, after] = [rgbaOf(set[fill]), rgbaOf(shown[fill])];
      assert.ok(after.a < before.a, fill);
      assert.ok(after.a > 0, fill);
    }
  });
});

describe('Increase Contrast keeps its own tint and text', () => {
  /** The tokens a block of CSS sets, by name. */
  const tokens = (text: string) =>
    Object.fromEntries(
      [...text.matchAll(/--(color-launcher-[a-z-]+):\s*([^;]+);/g)].map(
        ([, name, value]) => [name, value.trim()],
      ),
    );

  test('the launcher’s CSS has it as it was', () => {
    assert.deepEqual(tokens(block('@media (prefers-contrast: more)')), {
      'color-launcher-tint': 'rgb(12 12 12 / 0.85)',
      'color-launcher-soft': 'rgb(255 255 255 / 0.85)',
      'color-launcher-faint': 'rgb(255 255 255 / 0.7)',
      'color-launcher-active': 'rgb(255 255 255 / 0.22)',
      'color-launcher-bar': 'rgb(255 255 255 / 0.25)',
      'color-launcher-line': 'rgb(255 255 255 / 0.5)',
      'color-launcher-field': 'rgb(255 255 255 / 0.1)',
      'color-launcher-focus': 'rgb(255 255 255 / 0.9)',
      'color-launcher-focus-edge': '#ffffff',
      'color-launcher-focus-strong': '#ffffff',
    });
  });

  test('its tint, names, grey text, fills and lines stay in every built-in set', () => {
    const kept = [
      'tint',
      'ink',
      'soft',
      'active',
      'bar',
      'line',
      'field',
      'menu',
      'focus',
      'focus-edge',
      'focus-strong',
    ] as const;
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      for (const mode of SCHEME_MODES) {
        const { set, shown } = drawn(state, mode, false, true);
        const more = moreContrast(set);
        assert.ok(rgbaOf(shown.tint).a >= 0.85);
        for (const token of kept) {
          assert.equal(shown[token], more[token], `${name} ${mode} ${token}`);
        }
      }
    }
  });

  test('only text that fell short of 4.5:1 under it is made stronger', () => {
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      for (const mode of SCHEME_MODES) {
        const { set, shown } = drawn(state, mode, false, true);
        const more = moreContrast(set);
        for (const { token, on } of READ) {
          if (shown[token] === more[token]) continue;
          // It fell short somewhere, as Increase Contrast had it.
          const least = Math.min(
            ...on.flatMap((surface) =>
              Object.values(GLASS[mode]).map((glass) =>
                ratio(more, more[token], surface, glass),
              ),
            ),
          );
          assert.ok(least < TEXT_CONTRAST, `${name} ${mode} ${token}`);
        }
      }
    }
    // The launcher's own dark set: a calculation's units on the selected
    // row alone, from 4.48:1.
    const { set, shown } = drawn(DEFAULT_SCHEME_STATE, 'dark', false, true);
    const more = moreContrast(set);
    assert.deepEqual(
      SCHEME_TOKENS.filter((token) => shown[token] !== more[token]),
      ['calc-unit'],
    );
    assert.equal(shown['calc-unit'], '#77d5ff');
  });

  test('the glass’s colours are each drawn under one of the two', () => {
    assert.equal(GLASS_MEDIA, '(prefers-contrast: no-preference)');
    assert.equal(MORE_CONTRAST_MEDIA, '(prefers-contrast: more)');
    assert.equal(css.split(`@media ${GLASS_MEDIA}`).length, 2);
    assert.equal(css.split(`@media ${MORE_CONTRAST_MEDIA}`).length, 3);
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const sheet = glassCss(drawn(state, mode, false).set, mode);
        assert.ok(sheet.startsWith(`@media ${GLASS_MEDIA}{html:root{`));
        assert.ok(sheet.endsWith('}}'));
        assert.equal(sheet.match(/@media/g)?.length, 2);
        assert.equal(sheet.match(/[{}]/g)?.length, 8);
        assert.doesNotMatch(
          sheet.slice(1),
          /@media (?!\(prefers-contrast: more\)\{html:root\{)/,
        );
      }
    }
  });
});

describe('Reduce Transparency', () => {
  test('draws the tint’s colour whole, as macOS draws no blur', () => {
    assert.match(
      block('@media (prefers-reduced-transparency: reduce)'),
      /background-color: rgb\(from var\(--color-launcher-tint\) r g b \/ 1\);/,
    );
  });
});

describe('a grid’s dots keep their hue', () => {
  /** A colour's hue in degrees, and how far its strongest channel is from
   *  its weakest: none for a grey. */
  const hueOf = (colour: string) => {
    const { r, g, b } = rgbaOf(colour);
    const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
    const chroma = most - least;
    const turn =
      most === r
        ? ((g - b) / chroma) % 6
        : most === g
          ? (b - r) / chroma + 2
          : (r - g) / chroma + 4;
    return { hue: (turn * 60 + 360) % 360, chroma };
  };
  const apart = (a: number, b: number) =>
    Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const DOTS = [
    ['state-end', 'danger'],
    ['state-private', 'done'],
    ['state-network', 'calc-operator'],
  ] as const;

  test('each is a token of its own in the CSS, and the grid draws by them', () => {
    const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@utility'));
    for (const [dot, token] of DOTS) {
      assert.match(
        theme,
        new RegExp(
          `--color-launcher-${dot}: var\\(--color-launcher-${token}\\);`,
        ),
      );
      assert.ok(grid.includes(`bg-launcher-${dot}`), dot);
    }
    // The link a chain ends at is a dot, not the text's colour.
    assert.doesNotMatch(grid, /bg-launcher-danger/);
  });

  for (const more of [false, true]) {
    test(`can be told from the tile and from each other${more ? ', with Increase Contrast' : ''}`, () => {
      for (const { state, name } of EVERY_SCHEME) {
        for (const mode of SCHEME_MODES) {
          const { set, shown, sheet } = drawn(state, mode, false, more);
          const dots = DOTS.map(([dot, token]) => ({
            dot,
            own: set[token],
            // Where the stylesheet names none, the dot is the text's.
            colour: sheet[dot] ?? shown[token],
          }));
          for (const { dot, colour } of dots) {
            for (const surface of ['the panel', 'the selected row'] as const) {
              for (const glass of Object.values(GLASS[mode])) {
                const has = ratio(shown, colour, surface, glass);
                assert.ok(
                  has >= MARK_CONTRAST,
                  `${name} ${mode}: ${dot} on ${surface}, ${has.toFixed(2)}`,
                );
              }
            }
          }
          if (state.custom.length > 0) continue;
          // Each keeps the hue the set gave it, and is no pale grey.
          for (const { dot, own: given, colour } of dots) {
            const [was, is] = [hueOf(given), hueOf(colour)];
            assert.ok(apart(was.hue, is.hue) <= 6, `${name} ${mode} ${dot}`);
            assert.ok(is.chroma >= 70, `${name} ${mode} ${dot}: ${colour}`);
          }
          const hues = dots.map(({ colour }) => hueOf(colour).hue);
          assert.ok(apart(hues[0], hues[1]) >= 90, `${name} ${mode}`);
          assert.ok(apart(hues[1], hues[2]) >= 90, `${name} ${mode}`);
          assert.ok(apart(hues[0], hues[2]) >= 20, `${name} ${mode}`);
        }
      }
    });
  }

  test('a dot is less pale than the text of its colour', () => {
    const { shown, sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    assert.deepEqual(
      [sheet['state-end'], sheet['state-private'], sheet['state-network']],
      ['#ff999b', '#00d492', '#ffd230'],
    );
    assert.equal(shown.danger, '#ffaaab');
    assert.ok(hueOf(sheet['state-end']).chroma > hueOf(shown.danger).chroma);
  });
});

describe('the glass’s colours, as they are drawn', () => {
  test('the launcher’s own dark set has them in its CSS, colour for colour', () => {
    const sheet = glassCss(own.dark, 'dark');
    const ours = css.slice(css.indexOf('/* Over the glass.'));
    for (const media of [GLASS_MEDIA, MORE_CONTRAST_MEDIA]) {
      const inCss = declared(ours, media);
      assert.ok(Object.keys(inCss).length > 0, media);
      assert.deepEqual(inCss, declared(sheet, media), media);
    }
    const glass = onGlass(own.dark, 'dark');
    const inCss = declared(ours, GLASS_MEDIA);
    for (const token of SCHEME_TOKENS) {
      if (glass[token] !== own.dark[token]) {
        assert.equal(inCss[token], glass[token], token);
      } else {
        assert.equal(inCss[token], undefined, token);
      }
    }
  });

  test('a set’s follow its own in the page’s stylesheet', () => {
    assert.match(
      page,
      /schemeCss\(scheme\.colours, scheme\.mode\) \+\s*glassCss\(scheme\.colours, scheme\.mode\)/,
    );
    const { set, shown, sheet } = drawn(
      { ...DEFAULT_SCHEME_STATE, chosen: 'midnight' },
      'light',
      false,
    );
    assert.equal(sheet.soft, shown.soft);
    assert.notEqual(shown.soft, set.soft);
    // A colour that is as it was isn't written again.
    assert.equal(sheet.ink, undefined);
    assert.equal(sheet.tint, undefined);
  });

  test('a fill made from a colour that is also text keeps the set’s own', () => {
    const sheet = declared(glassCss(own.dark, 'dark'), GLASS_MEDIA);
    assert.equal(sheet['danger-fill'], own.dark.danger);
    assert.equal(sheet['calc-unit-fill'], own.dark['calc-unit']);
    assert.notEqual(sheet.danger, own.dark.danger);
    // The CSS makes each such fill from those, never from the text's.
    const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@utility'));
    assert.match(
      theme,
      /--color-launcher-danger-fill: var\(--color-launcher-danger\);/,
    );
    assert.match(
      theme,
      /--color-launcher-calc-unit-fill: var\(--color-launcher-calc-unit\);/,
    );
    for (const fill of ['asks', 'meter', 'heat-1', 'heat-4', 'heat-5']) {
      const value = new RegExp(`--color-launcher-${fill}:([^;]+);`).exec(theme);
      assert.match(value?.[1] ?? '', /-fill\)/, fill);
    }
  });

  test('such a fill is a set’s own even where its text is as it was', () => {
    // The launcher's CSS has its own set's fills there, which a set that
    // didn't write its own would be drawn with.
    const strong = {
      ...own.dark,
      tint: '#000000f2',
      danger: '#ffd0d0',
      'calc-unit': '#d0ffd0',
    };
    assert.equal(onGlass(strong, 'dark').danger, strong.danger);
    const sheet = declared(glassCss(strong, 'dark'), GLASS_MEDIA);
    assert.equal(sheet.danger, undefined);
    assert.equal(sheet['danger-fill'], '#ffd0d0');
    assert.equal(sheet['calc-unit-fill'], '#d0ffd0');
    assert.equal(sheet['state-end'], '#ffd0d0');
  });

  test('and with Increase Contrast too, where the launcher’s CSS has its own', () => {
    // A set nothing of which needs to be stronger under Increase Contrast
    // still writes its fills and dots there: the launcher's CSS sets its
    // own dark set's under that query, and they would be drawn instead.
    const strong = {
      ...own.dark,
      tint: '#000000f2',
      danger: '#ffd0d0',
      done: '#d0d0ff',
      'calc-unit': '#d0ffd0',
    };
    const more = moreContrast(strong);
    assert.deepEqual(onGlass(more, 'dark'), more);
    const ours = declared(
      css.slice(css.indexOf('/* Over the glass.')),
      MORE_CONTRAST_MEDIA,
    );
    const sheet = declared(glassCss(strong, 'dark'), MORE_CONTRAST_MEDIA);
    // Every fill and dot the launcher's CSS names there, the set names too.
    for (const token of Object.keys(ours)) {
      if (SCHEME_TOKENS.includes(token as SchemeToken)) continue;
      assert.notEqual(sheet[token], undefined, token);
    }
    assert.equal(sheet['danger-fill'], '#ffd0d0');
    assert.equal(sheet['calc-unit-fill'], '#d0ffd0');
    assert.equal(sheet['state-end'], '#ffd0d0');
    assert.equal(sheet['state-private'], '#d0d0ff');
    // No text of it is written again: it is as Increase Contrast has it.
    for (const token of SCHEME_TOKENS) {
      assert.equal(sheet[token], undefined, token);
    }
  });

  test('a colour written with its full alpha is no other colour', () => {
    const written = { ...own.dark, tint: '#000000ff', ink: '#ffffffff' };
    const glass = onGlass(written, 'dark');
    assert.equal(glass.tint, '#000000ff');
    assert.equal(glass.ink, '#ffffffff');
    assert.doesNotMatch(glassCss(written, 'dark'), /launcher-(tint|ink):/);
  });

  test('colours that aren’t a set’s never become a stylesheet', () => {
    for (const soft of ['red', '#fff;}html{display:none', '', 7, undefined]) {
      assert.throws(() =>
        glassCss({ ...own.dark, soft } as unknown as SchemeColours, 'dark'),
      );
    }
    assert.throws(() =>
      glassCss(
        { ...own.dark, extra: '#ffffff' } as unknown as SchemeColours,
        'dark',
      ),
    );
    // Whatever a set holds, only its tokens and colours are written.
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const sheet = glassCss(drawn(state, mode, false).set, mode);
        assert.match(
          sheet,
          /^(@media \(prefers-contrast: (no-preference|more)\)\{html:root\{(--color-launcher-[a-z-]+:#[0-9a-f]{6}([0-9a-f]{2})?;)+\}\})+$/,
        );
      }
    }
  });

  test('are the same at every size: a size changes lengths alone', () => {
    for (const size of ['small', 'large']) {
      const sized = block(`:root[data-launcher-size='${size}']`);
      assert.match(sized, /\{\s*--launcher-scale: var\(--launcher-scale-/);
      assert.equal(sized.match(/--/g)?.length, 2);
    }
  });
});
