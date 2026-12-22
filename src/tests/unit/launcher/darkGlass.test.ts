// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's glass: the panel's tint is the set's own, whatever lies
// behind, so what lies behind is seen through it; and what is read on it is
// drawn as strong as the worst of what lies behind needs. The arithmetic
// is done here again from the glass up (window, tint, fill, text), apart
// from the code that works the colours out, for every set, both
// appearances of macOS, every ground and each accessibility setting.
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
  BLACK_WINDOW,
  GLASS_MEDIA,
  glassCss,
  MEASURED_GLASS,
  onGlass,
  WHITE_WINDOW,
} from '../../../shared/launcher/darkGlass';

const here = import.meta.dirname;
const css = readFileSync(
  path.join(here, '../../../renderer/launcher/launcher.css'),
  'utf8',
);
const page = readFileSync(
  path.join(here, '../../../renderer/launcher/scheme.ts'),
  'utf8',
);

const [own] = BUILT_IN_SCHEMES;

/** What can lie under the tint: a white and a black window let through
 *  whole, and the dark glass as it was measured on a light and a dark Mac. */
const GLASS = {
  'a white window': WHITE_WINDOW,
  'the glass measured on a light Mac': MEASURED_GLASS.light,
  'the glass measured on a dark Mac': MEASURED_GLASS.dark,
  'a black window': BLACK_WINDOW,
} as const;
type Glass = keyof typeof GLASS;
const EVERY_GLASS = Object.keys(GLASS) as Glass[];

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
const FILLS = EVERY_SURFACE.filter((surface) => surface !== 'the panel');

/** The colours that say something by their hue. */
const SAYS: readonly SchemeToken[] = [
  'error',
  'error-soft',
  'danger',
  'done',
  'insert',
  'insert-hover',
  'calc-unit',
  'calc-operator',
];

/** What is read, on which surfaces, and the target it has there. */
const READ: readonly {
  token: SchemeToken;
  on: readonly Surface[];
  target: number;
}[] = [
  { token: 'ink', on: EVERY_SURFACE, target: TEXT_CONTRAST },
  { token: 'soft', on: EVERY_SURFACE, target: TEXT_CONTRAST },
  { token: 'faint', on: ['the panel'], target: MARK_CONTRAST },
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

/** The panel of a set over this glass: the tint laid over it, or the
 *  tint's colour whole where macOS draws no blur. */
const panelOf = (set: SchemeColours, glass: Glass, solid = false): Rgba =>
  over(
    solid ? { ...rgbaOf(set.tint), a: 1 } : rgbaOf(set.tint),
    rgbaOf(GLASS[glass]),
  );

/** The contrast of one of a set's colours on a surface, over this glass. */
const ratio = (
  set: SchemeColours,
  token: SchemeToken,
  surface: Surface,
  glass: Glass,
  solid = false,
): number =>
  contrast(
    rgbaOf(set[token]),
    SURFACES[surface](set, panelOf(set, glass, solid)),
  );

/**
 * Whether the target holds in full here. Names and grey text straight on
 * the panel hold it over any window. Under a dark set, text on a fill and
 * text in a colour that says something hold it over the glass as measured
 * and darker; over a white window let through whole, which no measure has
 * shown, they hold what large text needs.
 */
const inFull = (
  mode: SchemeMode,
  token: SchemeToken,
  surface: Surface,
  glass: Glass,
): boolean =>
  mode === 'light' ||
  glass !== 'a white window' ||
  (surface === 'the panel' && !SAYS.includes(token));

/** Fails for anything of `set` that can't be read where it is written. */
function assertRead(
  set: SchemeColours,
  mode: SchemeMode,
  what: string,
  given: { solid?: boolean; only?: readonly SchemeToken[] } = {},
): void {
  for (const { token, on, target } of READ) {
    if (given.only && !given.only.includes(token)) continue;
    for (const surface of on) {
      for (const glass of EVERY_GLASS) {
        const least =
          given.solid || inFull(mode, token, surface, glass)
            ? target
            : Math.min(target, MARK_CONTRAST);
        const has = ratio(set, token, surface, glass, given.solid);
        assert.ok(
          has >= least,
          `${what}: ${token} on ${surface} over ${glass} has ` +
            `${has.toFixed(2)}:1 and needs ${least}:1`,
        );
      }
    }
  }
}

/** The set a launcher is drawn by, for a scheme, the appearance it is set
 *  to and the one macOS is in: as main works it out, then over the glass. */
function drawn(
  state: SchemeState,
  mode: SchemeMode,
  systemDark: boolean,
): { set: SchemeColours; glass: SchemeColours } {
  const inUse = schemeInUse({ ...state, appearance: mode }, systemDark, mode);
  assert.equal(inUse.mode, mode);
  // The launcher's own dark colours are its CSS's, which has this set.
  const set = inUse.colours ?? own.dark;
  return { set, glass: onGlass(set, mode) };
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
    for (const { state, name } of EVERY_SCHEME.slice(0, 6)) {
      for (const mode of SCHEME_MODES) {
        for (const systemDark of [false, true]) {
          const { set, glass } = drawn(state, mode, systemDark);
          assert.equal(glass.tint, set.tint, `${name}, ${mode}`);
          assert.doesNotMatch(glassCss(set, mode), /launcher-tint/);
        }
      }
    }
    // And is the same set whatever macOS is in.
    for (const mode of SCHEME_MODES) {
      assert.deepEqual(
        drawn(DEFAULT_SCHEME_STATE, mode, false),
        drawn(DEFAULT_SCHEME_STATE, mode, true),
      );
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

describe('what the glass was, before', () => {
  test('the measures are what the model gives', () => {
    const light = panelOf(own.dark, 'the glass measured on a light Mac');
    const dark = panelOf(own.dark, 'the glass measured on a dark Mac');
    assert.ok(Math.abs(light.r - 0x5c) < 1);
    assert.ok(Math.abs(dark.r - 0x3c) < 1);
    // A white window let through whole, at the launcher's own tint.
    assert.equal(hexOf(panelOf(own.dark, 'a white window')), '#6d6d6d');
  });

  test('grey text on the set’s own tint couldn’t be read over light windows', () => {
    const at = (glass: Glass) =>
      ratio(own.dark, 'soft', 'the panel', glass).toFixed(1);
    assert.equal(at('the glass measured on a light Mac'), '3.6');
    assert.equal(at('a white window'), '3.0');
    assert.equal(at('the glass measured on a dark Mac'), '5.1');
    assert.throws(() => assertRead(own.dark, 'dark', 'the set as it is'));
  });
});

describe('every set can be read over the glass', () => {
  for (const { name, state } of EVERY_SCHEME) {
    for (const mode of SCHEME_MODES) {
      for (const systemDark of [false, true]) {
        const macos = systemDark ? 'Dark' : 'Light';
        test(`${name}, its ${mode} set, with macOS ${macos}`, () => {
          const { glass } = drawn(state, mode, systemDark);
          assertRead(glass, mode, name);
        });
      }
    }
  }

  test('a person’s own sets are ones the core takes', () => {
    for (const body of CUSTOM) assert.deepEqual(schemeProblems(body), []);
  });

  test('a colour that can be read already is left exactly as it is', () => {
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set, glass } = drawn(state, mode, true);
        // Worked out again from what it gave, nothing changes.
        assert.deepEqual(onGlass(glass, mode), glass);
        // Only what is read, and a fill it is read on, is ever changed.
        for (const token of ['line', 'menu', 'icon-tile'] as const) {
          assert.equal(glass[token], set[token]);
        }
      }
    }
    const plain = customState(2);
    for (const mode of SCHEME_MODES) {
      const { set, glass } = drawn(plain, mode, false);
      for (const token of ['tint', 'ink', 'soft', 'faint'] as const) {
        assert.equal(glass[token], set[token], `${mode} ${token}`);
      }
    }
  });

  test('text is made stronger, never weaker, and no stronger than it must be', () => {
    const { set, glass } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    assert.equal(glass.soft, '#ffffffef');
    assert.equal(glass.faint, '#ffffff9b');
    assert.equal(glass.ink, set.ink);
    assert.deepEqual(
      [glass.active, glass.bar, glass.field],
      [set.active, set.bar, set.field],
    );
    // One step fainter, and grey text falls short on the footer's bar.
    const fainter = { ...glass, soft: '#ffffffee' };
    assert.throws(() => assertRead(fainter, 'dark', 'fainter'), /soft on/);
    const marks = { ...glass, faint: '#ffffff9a' };
    assert.throws(() => assertRead(marks, 'dark', 'fainter'), /faint on/);
  });

  test('a tint is made stronger only where the set’s ink can’t be read on it', () => {
    // A tint that covers a quarter of the glass: over a white window even
    // the ink has nothing to be read on.
    const thin = customState(0);
    for (const mode of SCHEME_MODES) {
      const { set, glass } = drawn(thin, mode, false);
      const [before, after] = [rgbaOf(set.tint), rgbaOf(glass.tint)];
      assert.ok(after.a > before.a, mode);
      assert.deepEqual({ ...after, a: 0 }, { ...before, a: 0 });
      // As little as lets the ink be read: a step less, and it can't.
      const less = { ...glass, tint: withAlpha(glass.tint, after.a - 1 / 255) };
      assert.throws(
        () => assertRead(less, mode, 'a step less', { only: ['ink'] }),
        /ink on the panel/,
      );
      // And still glass: something is seen through it.
      assert.ok(after.a < 0.75, `${mode}: ${after.a}`);
    }
  });

  test('a fill the ink can’t be read on is made fainter, not the tint stronger', () => {
    const { set, glass } = drawn(customState(1), 'dark', false);
    assert.equal(glass.tint, set.tint);
    for (const fill of ['active', 'bar', 'field'] as const) {
      const [before, after] = [rgbaOf(set[fill]), rgbaOf(glass[fill])];
      assert.ok(after.a < before.a, fill);
      assert.ok(after.a > 0, fill);
    }
  });
});

describe('a white window let through whole, under a dark set', () => {
  test('leaves no room for a fill, which is why fills are held to the measure', () => {
    // On the panel there, white itself has little to spare.
    const ink = ratio(own.dark, 'ink', 'the panel', 'a white window');
    assert.equal(ink.toFixed(1), '5.2');
    // The selected row's fill at which names would still have 4.5:1 there
    // is under a sixteenth, where the row can hardly be told from the
    // panel: 1.14:1, against the 1.36:1 it has on a dark Mac.
    const row = (alpha: number) =>
      ratio(
        { ...own.dark, active: withAlpha('#ffffff', alpha) },
        'ink',
        'the selected row',
        'a white window',
      );
    assert.ok(row(0.06) >= TEXT_CONTRAST);
    assert.ok(row(0.07) < TEXT_CONTRAST);
  });

  test('every set Offlane comes with keeps at least 3.6:1 on its fills there', () => {
    for (const { state, name } of EVERY_SCHEME.slice(0, 6)) {
      const { glass } = drawn(state, 'dark', false);
      for (const token of ['ink', 'soft'] as const) {
        for (const surface of FILLS) {
          const has = ratio(glass, token, surface, 'a white window');
          assert.ok(has >= 3.6, `${name}: ${token} on ${surface}, ${has}`);
        }
      }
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

  test('the glass’s colours are drawn only without it', () => {
    assert.equal(GLASS_MEDIA, '(prefers-contrast: no-preference)');
    const ours = block(`@media ${GLASS_MEDIA}`);
    assert.equal(css.split(`@media ${GLASS_MEDIA}`).length, 2);
    assert.ok(Object.keys(tokens(ours)).length > 0);
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set } = drawn(state, mode, false);
        const sheet = glassCss(set, mode);
        assert.ok(sheet.startsWith(`@media ${GLASS_MEDIA}{html:root{`));
        assert.ok(sheet.endsWith('}}'));
        assert.equal(sheet.match(/@media/g)?.length, 1);
        assert.equal(sheet.match(/[{}]/g)?.length, 4);
      }
    }
  });

  test('names and grey text can be read under it, over any window', () => {
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set } = drawn(state, mode, false);
        const more = moreContrast(set);
        assert.ok(rgbaOf(more.tint).a >= 0.85);
        for (const token of ['ink', 'soft'] as const) {
          for (const surface of ['the panel', 'the ⌘K menu'] as const) {
            for (const glass of EVERY_GLASS) {
              const has = ratio(more, token, surface, glass);
              assert.ok(
                has >= TEXT_CONTRAST,
                `${name} ${mode}: ${token} on ${surface} over ${glass}, ${has}`,
              );
            }
          }
        }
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

  test('every set can be read on it, in full, with and without Increase Contrast', () => {
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        const { set, glass } = drawn(state, mode, false);
        assertRead(glass, mode, name, { solid: true });
        // The built-in sets' own text, stronger under Increase Contrast.
        if (state.custom.length > 0) continue;
        assertRead(moreContrast(set), mode, `${name}, more contrast`, {
          solid: true,
          only: ['ink', 'soft', 'faint', 'focus'],
        });
      }
    }
  });
});

describe('the glass’s colours, as they are drawn', () => {
  /** What a stylesheet's one block declares. */
  const declared = (sheet: string) =>
    Object.fromEntries(
      [...sheet.matchAll(/--color-launcher-([a-z-]+):\s*([^;]+);/g)].map(
        ([, name, value]) => [name, value.trim()],
      ),
    );

  test('the launcher’s own dark set has them in its CSS, colour for colour', () => {
    const inCss = declared(block(`@media ${GLASS_MEDIA}`));
    assert.deepEqual(inCss, declared(glassCss(own.dark, 'dark')));
    const glass = onGlass(own.dark, 'dark');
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
    const { set, glass } = drawn(
      { ...DEFAULT_SCHEME_STATE, chosen: 'midnight' },
      'light',
      false,
    );
    const sheet = declared(glassCss(set, 'light'));
    assert.equal(sheet.soft, glass.soft);
    assert.notEqual(glass.soft, set.soft);
    // A colour that is as it was isn't written again.
    assert.equal(sheet.ink, undefined);
    assert.equal(sheet.tint, undefined);
  });

  test('a fill made from a colour that is also text keeps the set’s own', () => {
    const sheet = declared(glassCss(own.dark, 'dark'));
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
    assert.equal(
      theme.match(/var\(--color-launcher-(danger|calc-unit)\)/g)?.length,
      2,
    );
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
    const sheet = declared(glassCss(strong, 'dark'));
    assert.equal(sheet.danger, undefined);
    assert.equal(sheet['danger-fill'], '#ffd0d0');
    assert.equal(sheet['calc-unit-fill'], '#d0ffd0');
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
  });

  test('are the same at every size: a size changes lengths alone', () => {
    for (const size of ['small', 'large']) {
      const sized = block(`:root[data-launcher-size='${size}']`);
      assert.match(sized, /\{\s*--launcher-scale: var\(--launcher-scale-/);
      assert.equal(sized.match(/--/g)?.length, 2);
    }
  });
});
