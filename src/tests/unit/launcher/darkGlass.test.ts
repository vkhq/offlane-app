// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's glass: the panel's tint is the set's own, whatever lies
// behind, so what lies behind is seen through it; and what is read on it is
// drawn as strong as the lightest and the darkest glass need, or, where a
// fill marks something, the fill gives way to the text. The
// arithmetic is done here again from the glass up (glass, tint, fill,
// text), apart from the code that works the colours out and from the
// stylesheet's own text, for every set, both appearances of macOS, every
// ground, and with Increase Contrast and Reduce Transparency on and off.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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
  NOT_READ,
  onGlass,
  READ_ON_GLASS,
} from '../../../shared/launcher/darkGlass';

const here = import.meta.dirname;
const read = (file: string) => readFileSync(path.join(here, file), 'utf8');
const css = read('../../../renderer/launcher/launcher.css');
const page = read('../../../renderer/launcher/scheme.ts');
const grid = read('../../../renderer/launcher/views/GridView.tsx');
const component = (file: string) => read(`../../../renderer/launcher/${file}`);

const [own] = BUILT_IN_SCHEMES;
const BUILT_IN = BUILT_IN_SCHEMES.length;

/** A window let through whole, as nothing behind the panel ever is under
 *  a dark set, and as a window is under a card that has no material. */
const WHITE = '#ffffff';
/** The brand colour, as the theme has it. */
const BRAND_COLOUR = '#e5432a';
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

/** What a stylesheet gives the fills that are worked out for the glass,
 *  by token; or, for a set as it was before any were, what each was drawn
 *  with then. */
type Sheet = Record<string, string>;
const asItWas = (set: SchemeColours, own: SchemeColours = set): Sheet => ({
  card: set.active,
  'card-failed': set.active,
  'row-missing': set.active,
  'danger-active': set.active,
  'danger-bar': set.bar,
  press: set.line,
  'danger-press': set.line,
  'name-pill': set.field,
  tag: set.bar,
  meter: withAlpha(own['calc-unit'], rgbaOf(own['calc-unit']).a * 0.16),
  asks: withAlpha(own.danger, rgbaOf(own.danger).a * 0.22),
  'heat-fill': own.danger,
  note: set.tint,
  'drop-note': BRAND_COLOUR,
  ticked: BRAND_COLOUR,
});

/** CSS's color-mix in sRGB of this share of one colour with the rest of
 *  another: each counts by what it covers. */
function colourMix(one: Rgba, other: Rgba, share: number): Rgba {
  const a = one.a * share + other.a * (1 - share);
  const part = (x: number, y: number) =>
    a === 0 ? 0 : (x * one.a * share + y * other.a * (1 - share)) / a;
  return {
    r: part(one.r, other.r),
    g: part(one.g, other.g),
    b: part(one.b, other.b),
    a,
  };
}

/** One fill of a surface, as the launcher's CSS draws it. */
function fillOf(set: SchemeColours, sheet: Sheet, fill: string): Rgba {
  if (fill === 'hover') {
    return rgbaOf(withAlpha(set.active, rgbaOf(set.active).a / 2));
  }
  if (fill === 'menu-pill') {
    return rgbaOf(withAlpha(set.menu, rgbaOf(set.menu).a * 0.9));
  }
  if (fill === 'menu-pulse') {
    // The footer's note at the height of its pulse, as its keyframes mix.
    return colourMix(rgbaOf(set.ink), rgbaOf(set.menu), 0.18);
  }
  const heat = /^heat-([1-5])$/.exec(fill);
  if (heat) {
    return colourMix(
      rgbaOf(sheet['heat-fill']),
      rgbaOf(set.bar),
      Number(heat[1]) / 5,
    );
  }
  if ((SCHEME_TOKENS as readonly string[]).includes(fill)) {
    return rgbaOf(set[fill as SchemeToken]);
  }
  assert.notEqual(sheet[fill], undefined, `no ${fill} in the stylesheet`);
  return rgbaOf(sheet[fill]);
}

/**
 * Every surface the launcher's page writes on, by the classes of its
 * components: the fills it is made of, from the panel up. The panel itself
 * is also the pill, the edge tray, the recording bar and a menu of
 * choices, each a window of the same page and tint. A surface that is
 * `bare` is in a window with no material, straight on what is behind.
 */
const SURFACES = {
  'the panel': [],
  'the selected row': ['active'],
  'a row under the pointer': ['hover'],
  'the footer’s bar': ['bar'],
  'a field or a card': ['field'],
  'the ⌘K menu': ['menu'],
  'a form’s pill': ['menu-pill'],
  'a form’s pill over a name': ['ink', 'menu-pill'],
  'the footer’s note as it pulses': ['menu-pulse'],
  'the menu’s selected row': ['menu', 'active'],
  'a confirmation': ['tint', 'menu'],
  'a confirmation’s button': ['tint', 'menu', 'bar'],
  'a tag in a field': ['field', 'tag'],
  'a field’s button under the pointer': ['field', 'press'],
  'a quicklink’s tile': ['icon-tile'],
  'a quicklink’s tile in a field': ['field', 'icon-tile'],
  'a quicklink’s tile on the selected row': ['active', 'icon-tile'],
  'a chosen file’s tick': ['ticked'],
  'the note of a drag over the launcher': ['drop-note'],
  'a grid’s card over the windows': ['bare', 'note'],
  'a grid’s card over a cell': ['bare', 'field', 'note'],
  'a grid’s card over the chosen cells': ['bare', 'active', 'note'],
  'a grid’s card over a chosen cell': ['bare', 'field', 'active', 'note'],
  'a run’s card': ['card'],
  'a failed run’s card': ['card-failed'],
  'the main button of a run’s card': ['card', 'bar'],
  'the main button of a failed run’s card': ['card-failed', 'bar'],
  'a button under the pointer': ['press'],
  'a chip’s half under the pointer': ['bar', 'press'],
  'a card’s button under the pointer': ['card', 'press'],
  'a failed card’s button under the pointer': ['card-failed', 'press'],
  'a confirmation’s button under the pointer': ['tint', 'menu', 'press'],
  'a row’s share': ['meter'],
  'the share of a row under the pointer': ['hover', 'meter'],
  'the selected row’s share': ['active', 'meter'],
  'a cell asked for once': ['asks'],
  'the share of a row asked for once': ['asks', 'meter'],
  'a heat map’s block, 1 of 5': ['heat-1'],
  'a heat map’s block, 2 of 5': ['heat-2'],
  'a heat map’s block, 3 of 5': ['heat-3'],
  'a heat map’s block, 4 of 5': ['heat-4'],
  'a heat map’s block, 5 of 5': ['heat-5'],
  'a name’s pill on a card': ['field', 'name-pill'],
  'a name’s pill on a card under the pointer': ['hover', 'name-pill'],
  'a name’s pill on the selected card': ['active', 'name-pill'],
  'a missing file’s selected row': ['row-missing'],
  'a selected row’s button under the pointer': ['active', 'press'],
  'a missing file’s button under the pointer': ['row-missing', 'press'],
  'a red row selected in the menu': ['menu', 'danger-active'],
  'a red button': ['tint', 'menu', 'danger-bar'],
  'a red button under the pointer': ['tint', 'menu', 'danger-press'],
  'a capture’s text on a window': ['bare', 'tint'],
  'a capture’s button under the pointer': ['bare', 'menu'],
  'a note over a picture': ['bare', 'note'],
  'a note in a capture’s card': ['bare', 'tint', 'note'],
} as const satisfies Record<string, readonly string[]>;
type Surface = keyof typeof SURFACES;

/** The surfaces made of a set's own fills, which names and grey text are
 *  both written on. */
const PLAIN_SURFACES: readonly Surface[] = [
  'the panel',
  'the selected row',
  'a row under the pointer',
  'the footer’s bar',
  'a field or a card',
  'the ⌘K menu',
  'a form’s pill',
  'a form’s pill over a name',
  'the menu’s selected row',
  'a confirmation',
];
const GRID_CARD: readonly Surface[] = [
  'a grid’s card over the windows',
  'a grid’s card over a cell',
  'a grid’s card over the chosen cells',
  'a grid’s card over a chosen cell',
];
/** How many pairs of a text's colour and a ground were found by reading
 *  every coloured text of src/renderer/launcher where it is drawn. */
const PAIRS = 117;
const HEAT_BLOCKS: readonly Surface[] = [
  'a heat map’s block, 1 of 5',
  'a heat map’s block, 2 of 5',
  'a heat map’s block, 3 of 5',
  'a heat map’s block, 4 of 5',
  'a heat map’s block, 5 of 5',
];

/**
 * Every pair of a text's colour and a surface the page draws, with its
 * target there: 4.5:1 for all text, 3:1 for an icon that says something
 * and the lines that say what has the keys. Found by reading where each
 * text-launcher-… class of src/renderer/launcher is drawn.
 */
const READ: readonly {
  token: SchemeToken;
  on: readonly Surface[];
  target: number;
}[] = [
  {
    token: 'ink',
    on: [
      ...PLAIN_SURFACES,
      ...GRID_CARD,
      'a confirmation’s button',
      'a tag in a field',
      'a field’s button under the pointer',
      'the note of a drag over the launcher',
      'a capture’s button under the pointer',
      'a note in a capture’s card',
      'a run’s card',
      'a failed run’s card',
      'the main button of a run’s card',
      'the main button of a failed run’s card',
      'a button under the pointer',
      'a chip’s half under the pointer',
      'a card’s button under the pointer',
      'a failed card’s button under the pointer',
      'a confirmation’s button under the pointer',
      'a row’s share',
      'the share of a row under the pointer',
      'the selected row’s share',
      'a cell asked for once',
      'the share of a row asked for once',
      ...HEAT_BLOCKS,
      'a capture’s text on a window',
      'a note over a picture',
    ],
    target: TEXT_CONTRAST,
  },
  {
    // A name's colour as a sign: a quicklink's icon, in a field's box and
    // in the menu it is chosen from, and a chosen file's tick.
    token: 'ink',
    on: [
      'a quicklink’s tile',
      'a quicklink’s tile in a field',
      'a quicklink’s tile on the selected row',
      'a chosen file’s tick',
    ],
    target: MARK_CONTRAST,
  },
  {
    // Grey text: a key's hint in a button under the pointer and on a red
    // row of the menu, and "Not Found" on a missing file's row, among it.
    token: 'soft',
    on: [
      ...PLAIN_SURFACES,
      ...GRID_CARD,
      'the footer’s note as it pulses',
      'a button under the pointer',
      'a red row selected in the menu',
      'a missing file’s selected row',
      'a run’s card',
      'a failed run’s card',
      'a row’s share',
      'the share of a row under the pointer',
      'the selected row’s share',
      'a cell asked for once',
      'the share of a row asked for once',
      ...HEAT_BLOCKS,
      'a name’s pill on a card',
      'a name’s pill on a card under the pointer',
      'a name’s pill on the selected card',
    ],
    target: TEXT_CONTRAST,
  },
  {
    // Grey icons: a tag's cross, a held file's own and its button.
    token: 'soft',
    on: [
      'a tag in a field',
      'a chip’s half under the pointer',
      'a selected row’s button under the pointer',
      'a missing file’s button under the pointer',
    ],
    target: MARK_CONTRAST,
  },
  {
    token: 'faint',
    on: [
      'the panel',
      'a field or a card',
      'the ⌘K menu',
      'a missing file’s selected row',
    ],
    target: TEXT_CONTRAST,
  },
  {
    // The placeholder's colour as the dot of a tile that is macOS's own.
    token: 'faint',
    on: [
      'the selected row',
      'a row under the pointer',
      'a cell asked for once',
    ],
    target: MARK_CONTRAST,
  },
  { token: 'focus', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'focus-edge', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'focus-strong', on: ['the panel'], target: MARK_CONTRAST },
  { token: 'error', on: ['the panel'], target: TEXT_CONTRAST },
  {
    // A sign: of a failed run on its card, of a note over a picture.
    token: 'error',
    on: [
      'a failed run’s card',
      'a note over a picture',
      'a note in a capture’s card',
    ],
    target: MARK_CONTRAST,
  },
  {
    token: 'error-soft',
    on: [
      'the panel',
      'a failed run’s card',
      'a cell asked for once',
      'the share of a row asked for once',
    ],
    target: TEXT_CONTRAST,
  },
  {
    token: 'danger',
    on: [
      'the panel',
      'the ⌘K menu',
      'a red row selected in the menu',
      'a confirmation',
      'a red button',
      'a red button under the pointer',
    ],
    target: TEXT_CONTRAST,
  },
  { token: 'done', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'done', on: ['a run’s card'], target: MARK_CONTRAST },
  { token: 'insert', on: ['the panel'], target: TEXT_CONTRAST },
  { token: 'insert-hover', on: ['the panel'], target: TEXT_CONTRAST },
  {
    token: 'calc-unit',
    on: ['the panel', 'a row under the pointer', 'the selected row'],
    target: TEXT_CONTRAST,
  },
  {
    // A sum's operators, on a row and on a calculation's card.
    token: 'calc-operator',
    on: [
      'the panel',
      'a row under the pointer',
      'the selected row',
      'a field or a card',
    ],
    target: TEXT_CONTRAST,
  },
  // The sign of a run that left something out, on its card.
  { token: 'calc-operator', on: ['a run’s card'], target: MARK_CONTRAST },
];

/** What can lie under a surface of a set: the glass, or for one in a
 *  window with no material, any window whole. */
const under = (surface: Surface, mode: SchemeMode): Record<string, string> =>
  (SURFACES[surface] as readonly string[])[0] === 'bare'
    ? { 'a white window, whole': WHITE, 'a black window, whole': BLACK }
    : GLASS[mode];

/** The contrast of a colour on a surface of a set, over this glass; with
 *  `solid`, on the tint's colour whole, as Reduce Transparency draws it.
 *  `sheet` has the fills worked out for the glass. */
const ratio = (
  set: SchemeColours,
  colour: string,
  surface: Surface,
  glass: string,
  solid = false,
  sheet: Sheet = asItWas(set),
): number => {
  const [first, ...rest] = SURFACES[surface] as readonly string[];
  const tint = rgbaOf(set.tint);
  const bare = first === 'bare';
  const ground = (bare ? rest : first === undefined ? [] : [first, ...rest])
    .map((fill) => fillOf(set, sheet, fill))
    .reduce(
      (below, fill) => over(fill, below),
      bare
        ? rgbaOf(glass)
        : over(solid ? { ...tint, a: 1 } : tint, rgbaOf(glass)),
    );
  return contrast(rgbaOf(colour), ground);
};

/** Fails for any text of `set` under its target where it is written, with
 *  no exception for any text, ground or glass. */
function assertRead(
  set: SchemeColours,
  mode: SchemeMode,
  what: string,
  solid = false,
  sheet: Sheet = asItWas(set),
): void {
  for (const { token, on, target } of READ) {
    for (const surface of on) {
      for (const [name, glass] of Object.entries(under(surface, mode))) {
        const has = ratio(set, set[token], surface, glass, solid, sheet);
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
            const { shown, sheet } = drawn(state, mode, systemDark, more);
            assertRead(shown, mode, name, solid, sheet);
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
        for (const token of ['line', 'menu'] as const) {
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
    const { set, shown, sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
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
      () => assertRead(fainter, 'dark', 'fainter', false, sheet),
      /soft on the footer’s bar over the lightest glass/,
    );
    const marks = { ...shown, faint: '#ffffffaf' };
    assert.throws(
      () => assertRead(marks, 'dark', 'fainter', false, sheet),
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

describe('a fill gives way where a text can’t be read on it, not the text', () => {
  /** The fills worked out for the glass, with the fill each was drawn
   *  with before. */
  const FILLS = [
    'card',
    'card-failed',
    'row-missing',
    'danger-active',
    'danger-bar',
    'press',
    'danger-press',
    'meter',
    'asks',
    'name-pill',
    'tag',
    'heat-fill',
    'note',
    'drop-note',
    'ticked',
  ] as const;

  /** How far a colour's strongest channel is from its weakest. */
  const chroma = (colour: string) => {
    const { r, g, b } = rgbaOf(colour);
    return Math.max(r, g, b) - Math.min(r, g, b);
  };

  /** The least any text has on the surfaces with this fill in them. */
  const leastOn = (
    set: SchemeColours,
    sheet: Sheet,
    mode: SchemeMode,
    fill: string,
  ) =>
    Math.min(
      ...READ.flatMap(({ token, on, target }) =>
        on
          .filter((surface) =>
            (SURFACES[surface] as readonly string[]).some(
              (part) =>
                part === fill ||
                (fill === 'heat-fill' && part.startsWith('heat-')),
            ),
          )
          .flatMap((surface) =>
            Object.values(under(surface, mode)).map(
              (glass) =>
                ratio(set, set[token], surface, glass, false, sheet) / target,
            ),
          ),
      ),
    );

  test('every pair that fell short before is read now, in the launcher’s own sets', () => {
    // As the page drew them: the texts as they are, each on the fill it
    // had. A failed run's detail on its card, a cell asked for once, a
    // missing file's name on its selected row, a button under the pointer
    // on a card and in a chip, grey text over a row's share, and names on
    // a heat map's strongest block.
    const before: readonly [SchemeToken, Surface, string][] = [
      ['error-soft', 'a failed run’s card', '3.41'],
      ['error-soft', 'a cell asked for once', '3.67'],
      ['faint', 'a missing file’s selected row', '3.93'],
      ['ink', 'a card’s button under the pointer', '3.91'],
      ['ink', 'a chip’s half under the pointer', '3.71'],
      ['soft', 'the selected row’s share', '3.90'],
      ['ink', 'a heat map’s block, 5 of 5', '2.89'],
      ['soft', 'a heat map’s block, 5 of 5', '2.40'],
    ];
    const { set, shown, sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    for (const [token, surface, was] of before) {
      const at = (fills: Sheet) =>
        ratio(shown, shown[token], surface, LIGHTEST_DARK_GLASS, false, fills);
      assert.equal(at(asItWas(shown, set)).toFixed(2), was, surface);
      assert.ok(at(sheet) >= TEXT_CONTRAST, surface);
    }
    // And with Increase Contrast: red on a selected row of the menu and
    // on a confirmation's button, and a failed run's sign on its card.
    const more = drawn(DEFAULT_SCHEME_STATE, 'dark', false, true);
    const strong = moreContrast(set);
    const least = (token: SchemeToken, surface: Surface, fills: Sheet) =>
      Math.min(
        ...Object.values(GLASS.dark).map((glass) =>
          ratio(more.shown, more.shown[token], surface, glass, false, fills),
        ),
      );
    for (const [token, surface, was, target] of [
      ['danger', 'a red row selected in the menu', '2.32', TEXT_CONTRAST],
      ['danger', 'a red button', '2.10', TEXT_CONTRAST],
      ['error', 'a failed run’s card', '2.59', MARK_CONTRAST],
    ] as const) {
      assert.equal(
        least(token, surface, asItWas(more.shown, strong)).toFixed(2),
        was,
        surface,
      );
      assert.ok(least(token, surface, more.sheet) >= target, surface);
    }
  });

  test('no text is changed for it: red stays red, a placeholder softer than grey', () => {
    // The launcher's own dark set's text is what it was before any fill
    // gave way.
    const { shown } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    assert.deepEqual(
      [shown.soft, shown.faint, shown.error, shown['error-soft'], shown.danger],
      ['#ffffffd2', '#ffffffb0', '#ffaaab', '#ffaaaa', '#ffaaab'],
    );
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { shown: is } = drawn(state, mode, false, more);
          for (const token of ['error', 'error-soft', 'danger'] as const) {
            const { r, g, b } = rgbaOf(is[token]);
            assert.ok(r > g && r > b, `${name} ${mode} ${token}`);
            assert.ok(chroma(is[token]) >= 60, `${name} ${mode}: ${is[token]}`);
          }
          const [soft, faint] = [rgbaOf(is.soft).a, rgbaOf(is.faint).a];
          assert.ok(faint < soft - 0.02, `${name} ${mode}: ${faint}, ${soft}`);
        }
      }
    }
  });

  test('a fill everything can be read on is exactly as it was', () => {
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { set, shown, sheet } = drawn(state, mode, false, more);
          const were = asItWas(shown, more ? moreContrast(set) : set);
          for (const fill of FILLS) {
            // With every other fill as it is drawn, and this one as it was.
            const kept = { ...sheet, [fill]: were[fill] };
            if (fill === 'press') kept['danger-press'] = sheet['danger-press'];
            const reads = leastOn(shown, kept, mode, fill) >= 1;
            const same =
              hexOf(rgbaOf(sheet[fill])) === hexOf(rgbaOf(were[fill]));
            if (fill === 'danger-press') {
              // A red button's is the other buttons', wherever that reads.
              const asTheOthers = { ...sheet, [fill]: sheet.press };
              assert.equal(
                sheet[fill] === sheet.press,
                leastOn(shown, asTheOthers, mode, fill) >= 1,
                `${name} ${mode} ${fill}`,
              );
              continue;
            }
            assert.equal(same, reads, `${name} ${mode} ${more} ${fill}`);
          }
        }
      }
    }
  });

  test('the launcher’s own dark set keeps the ordinary look, and gives way no further than it must', () => {
    const { set, sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    // A run's card, a red row and button, a tag and a button in the menu
    // are as they were: the selected row's fill, and the bar's.
    assert.equal(sheet.card, set.active);
    assert.equal(sheet['danger-active'], set.active);
    assert.equal(sheet['danger-bar'], set.bar);
    assert.equal(sheet.tag, set.bar);
    assert.equal(sheet['name-pill'], '#ffffff08');
    assert.equal(sheet['danger-active-edge'], '#00000000');
    // A failed run's card has no fill, only its line: its red text is
    // drawn for the panel, with nothing to spare.
    assert.equal(sheet['card-failed'], '#ffffff00');
    // A missing file's row keeps what its name can be read on, and an
    // edge in the name's colour.
    assert.equal(sheet['row-missing'], '#ffffff0a');
    assert.equal(sheet['row-missing-edge'], '#ffffffb0');
    // A button under the pointer: about half the line it was.
    assert.equal(set.line, '#ffffff33');
    assert.equal(sheet.press, '#ffffff1b');
    assert.equal(sheet['danger-press'], sheet.press);
    // The coloured fills keep their strength and their hue, darker.
    assert.deepEqual(
      [sheet.meter, sheet.asks, sheet['heat-fill'], sheet.note],
      ['#4e8aa529', '#3f1e1f38', '#a84446', '#0c0c0ca1'],
    );
    // The tick of a chosen file keeps the brand colour; the note of a drag
    // is the brand colour a little darker, as its small text needs.
    assert.equal(sheet.ticked, BRAND_COLOUR);
    assert.equal(sheet['drop-note'], '#d63f28');
    const heat = rgbaOf(sheet['heat-fill']);
    assert.ok(heat.r > heat.g + 80 && heat.r > heat.b + 80);
    // One step back towards what each was, and something can't be read.
    const { shown } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    for (const [fill, less] of [
      ['card-failed', '#ffffff01'],
      ['row-missing', '#ffffff0b'],
      ['press', '#ffffff1c'],
      ['note', '#0c0c0ca0'],
    ] as const) {
      assert.throws(
        () =>
          assertRead(shown, 'dark', fill, false, { ...sheet, [fill]: less }),
        fill,
      );
    }
  });

  test('a selected row whose fill gave way is marked by an edge that can be seen', () => {
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { set, shown, sheet } = drawn(state, mode, false, more);
          const were = asItWas(shown, more ? moreContrast(set) : set);
          for (const [fill, token, surface] of [
            ['row-missing', 'faint', 'the panel'],
            ['danger-active', 'danger', 'the ⌘K menu'],
          ] as const) {
            const edge = sheet[`${fill}-edge`];
            if (hexOf(rgbaOf(sheet[fill])) === hexOf(rgbaOf(were[fill]))) {
              assert.equal(edge, '#00000000', `${name} ${mode} ${fill}`);
              continue;
            }
            assert.equal(edge, shown[token], `${name} ${mode} ${fill}`);
            for (const glass of Object.values(GLASS[mode])) {
              assert.ok(
                ratio(shown, edge, surface, glass) >= MARK_CONTRAST,
                `${name} ${mode} ${fill}`,
              );
            }
          }
        }
      }
    }
    // With Increase Contrast the launcher's own red row is such a one.
    const { sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false, true);
    assert.equal(sheet['danger-active-edge'], '#ff6467');
    assert.equal(sheet['row-missing-edge'], '#00000000');
  });

  test('each is a token of its own in the CSS, the fill it was until a set says more', () => {
    const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@utility'));
    for (const [fill, from] of [
      ['card', 'active'],
      ['card-failed', 'active'],
      ['row-missing', 'active'],
      ['danger-active', 'active'],
      ['danger-bar', 'bar'],
      ['press', 'line'],
      ['danger-press', 'press'],
      ['name-pill', 'field'],
      ['tag', 'bar'],
      ['heat-fill', 'danger-fill'],
      ['note', 'tint'],
      ['drop-note', 'tile-brand'],
      ['ticked', 'tile-brand'],
    ]) {
      assert.ok(
        theme.includes(
          `--color-launcher-${fill}: var(--color-launcher-${from});`,
        ),
        fill,
      );
    }
    // An edge is nothing until it is needed.
    for (const edge of ['row-missing-edge', 'danger-active-edge']) {
      const value = new RegExp(`--color-launcher-${edge}:([^;]+);`).exec(theme);
      assert.match(value?.[1] ?? '', /0%,\s*transparent/, edge);
    }
    // A heat map's steps are mixed from its strongest block's fill.
    for (const step of [1, 2, 3, 4]) {
      const value = new RegExp(`--color-launcher-heat-${step}:([^;]+);`).exec(
        theme,
      );
      assert.match(
        (value?.[1] ?? '').replace(/\s+/g, ' '),
        new RegExp(
          `in srgb, var\\(--color-launcher-heat-fill\\) ${step * 20}%, var\\(--color-launcher-bar\\)`,
        ),
      );
    }
    assert.match(
      theme,
      /--color-launcher-heat-5: var\(--color-launcher-heat-fill\);/,
    );
    // Every scheme writes every one, with and without Increase Contrast.
    for (const { state } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { sheet } = drawn(state, mode, false, more);
          for (const fill of [
            ...FILLS,
            'row-missing-edge',
            'danger-active-edge',
          ]) {
            assert.match(
              sheet[fill] ?? '',
              /^#[0-9a-f]{6}([0-9a-f]{2})?$/,
              fill,
            );
          }
        }
      }
    }
  });

  test('the page draws each surface with its fill', () => {
    const drawnBy: readonly (readonly [string, RegExp])[] = [
      [
        'JobCards.tsx',
        /state === 'failed' \? 'bg-launcher-card-failed' : 'bg-launcher-card'/,
      ],
      ['Walkthrough.tsx', /border border-launcher-line bg-launcher-card /],
      [
        'views/EdgeTrayView.tsx',
        /row\.missing\s*\? 'bg-launcher-row-missing ring-1 ring-launcher-row-missing-edge ring-inset'\s*: 'bg-launcher-active'/,
      ],
      [
        'ActionPanel.tsx',
        /action\.destructive\s*\? 'bg-launcher-danger-active ring-1 ring-launcher-danger-active-edge ring-inset'\s*: 'bg-launcher-active'/,
      ],
      [
        'ConfirmDialog.tsx',
        /bg-launcher-danger-bar text-launcher-danger hover:bg-launcher-danger-press focus-visible:bg-launcher-danger-press/,
      ],
      ['ResultList.tsx', /bg-launcher-name-pill [^'"`]*text-launcher-soft/],
      ['views/form/TagsField.tsx', /bg-launcher-tag /],
      ['views/captureParts.tsx', /bg-launcher-note [^'"`]*text-launcher-ink/],
    ];
    for (const [file, how] of drawnBy) assert.match(component(file), how, file);
    // A cell asked for once is marked by a red edge, whatever its fill.
    assert.equal(
      grid.match(/'bg-launcher-asks ring-1 ring-launcher-danger ring-inset'/g)
        ?.length,
      3,
    );
  });

  test('no component draws a ground that isn’t one of these', () => {
    // What a surface can be filled with, and so what READ's surfaces are
    // made of.
    const grounds = new Set([
      'active',
      'hover',
      'bar',
      'field',
      'menu',
      'menu/90',
      'tint',
      'icon-tile',
      'asks',
      'meter',
      'card',
      'card-failed',
      'row-missing',
      'danger-active',
      'danger-bar',
      'press',
      'danger-press',
      'name-pill',
      'tag',
      'note',
      'drop-note',
      'ticked',
      'heat-0',
      'heat-1',
      'heat-2',
      'heat-3',
      'heat-4',
      'heat-5',
    ]);
    // The fills nothing is written on, each only where it is one: a line
    // or a track, a dial's knob and its line in the brand colour, a
    // chain's dot, a tile's dot, and a row's picture, which is the same in
    // every set. Any other bg- class at all fails, a launcher's token or
    // not: a ground that isn't a launcher's token can't be worked out.
    const marks: readonly (readonly [RegExp, RegExp])[] = [
      [
        /^bg-launcher-line$/,
        /^(JobCards|Pill|ResultList|views\/OverlayView)\.tsx$/,
      ],
      [/^bg-launcher-ink$/, /^ResultList\.tsx$/],
      [/^bg-brand$/, /^ResultList\.tsx$/],
      [/^bg-launcher-faint$/, /^views\/GridView\.tsx$/],
      [/^bg-launcher-state-[a-z]+$/, /^views\/GridView\.tsx$/],
      [/^bg-launcher-tile-[a-z]+$/, /^RowIcon\.tsx$/],
      [/^bg-transparent$/, /./],
    ];
    const colours = new Set<string>(READ.map(({ token }) => token));
    // Sizes, a row's picture, and the amber sign, which is a calculation's
    // operators' colour by another name.
    const notColours =
      /^(answer|body|calc-card(-[a-z]+)?|caption|dial|heading|large|small|tile(-[a-z]+)?|title|cell-glyph|glyph|warning)$/;
    const files = readdirSync(path.join(here, '../../../renderer/launcher'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => /\.tsx?$/.test(file));
    assert.ok(files.length > 30);
    for (const file of files) {
      const source = component(file);
      for (const [, name] of source.matchAll(
        /(?<![\w-])((?:bg|fill)-[a-z[][\w./[\]#%()-]*)/g,
      )) {
        const fill = /^(?:bg|fill)-launcher-(.+)$/.exec(name)?.[1];
        assert.ok(
          (fill !== undefined && grounds.has(fill)) ||
            marks.some(([mark, where]) => mark.test(name) && where.test(file)),
          `${file}: ${name}`,
        );
      }
      for (const [, text] of source.matchAll(/text-launcher-([a-z0-9-]+)/g)) {
        assert.ok(
          colours.has(text as SchemeToken) || notColours.test(text),
          `${file}: ${text}`,
        );
      }
      // A line is never the ground of a button or a chip again.
      assert.doesNotMatch(
        source,
        /(hover|focus-visible):bg-launcher-line/,
        file,
      );
      assert.doesNotMatch(source, /bg-launcher-line text-launcher-ink/, file);
      // Nothing is written on a mark: no class list has one with a text's
      // colour beside it.
      for (const [list] of source.matchAll(/(["'`])(?:(?!\1)[^\n])*\1/g)) {
        if (/\bbg-(brand|launcher-(ink|faint|state-[a-z]+))\b/.test(list)) {
          assert.doesNotMatch(list, /\btext-launcher-/, `${file}: ${list}`);
        }
      }
    }
    // The brand colour is a ground nowhere: only a dial's line, twice.
    const brand = files.flatMap((file) =>
      [...component(file).matchAll(/[^\n]*\bbg-brand\b[^\n]*/g)].map(
        ([line]) => line,
      ),
    );
    assert.equal(brand.length, 2);
    // Every surface READ names is written on by something.
    const read = new Set(READ.flatMap(({ on }) => on));
    for (const surface of Object.keys(SURFACES)) {
      assert.ok(read.has(surface as Surface), surface);
    }
    // And every fill a surface is made of is one a component can draw.
    for (const fills of Object.values(
      SURFACES,
    ) as readonly (readonly string[])[]) {
      for (const fill of fills) {
        assert.ok(
          grounds.has(fill) ||
            ['bare', 'menu-pill', 'menu-pulse', 'ink'].includes(fill),
          fill,
        );
      }
    }
  });

  test('the code holds every pair listed here, each on the same ground', () => {
    // A surface here is a ground there, fill for fill, with a window that
    // has no material first where it is in one.
    const key = (token: string, ground: readonly string[], least: number) =>
      `${token} on ${ground.join(' > ') || 'the panel'} at ${least}`;
    const here = new Set(
      READ.flatMap(({ token, on, target }) =>
        on.map((surface) =>
          key(
            token,
            (SURFACES[surface] as readonly string[]).map((fill) =>
              fill === 'bare' ? 'window' : fill,
            ),
            target,
          ),
        ),
      ),
    );
    const there = new Set(
      READ_ON_GLASS.flatMap(({ token, on, least }) =>
        on.map((ground) => key(token, ground, least)),
      ),
    );
    assert.deepEqual([...here].sort(), [...there].sort());
    // No pair is listed twice in the code, and none is forgotten: as many
    // as were found by reading each component.
    assert.equal(
      READ_ON_GLASS.reduce((count, { on }) => count + on.length, 0),
      there.size,
    );
    assert.equal(there.size, PAIRS);
  });

  test('each surface is in the window it is drawn in', () => {
    // The page marks the windows with no material: an outline or a grid
    // over a display, and a capture's cards. A capture's pin is filled by
    // its picture. Every other view is on the material, under the tint.
    assert.match(
      component('index.tsx'),
      /hash === '#overlay-clear' \|\| hash === '#capture-cards'/,
    );
    assert.match(
      read('../../../main/launcher/screen/overlayWindow.ts'),
      /#\$\{material \? 'overlay' : 'overlay-clear'\}/,
    );
    const bare = Object.entries(SURFACES)
      .filter(([, fills]) => (fills as readonly string[])[0] === 'bare')
      .map(([name]) => name);
    assert.deepEqual(bare, [
      'a grid’s card over the windows',
      'a grid’s card over a cell',
      'a grid’s card over the chosen cells',
      'a grid’s card over a chosen cell',
      'a capture’s text on a window',
      'a capture’s button under the pointer',
      'a note over a picture',
      'a note in a capture’s card',
    ]);
    // A grid's card is its own fill, laid on the windows and on the
    // grid's cells; it is the page's tint nowhere.
    const overlay = component('views/OverlayView.tsx');
    assert.match(overlay, /squircle bg-launcher-note px-4 py-3/);
    assert.doesNotMatch(overlay, /bg-launcher-tint/);
  });

  test('a grid’s card can be read over a white window, which it couldn’t', () => {
    const { shown, sheet } = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    const was = { ...sheet, note: shown.tint };
    const at = (fills: Sheet) =>
      ratio(
        shown,
        shown.soft,
        'a grid’s card over the windows',
        WHITE,
        false,
        fills,
      );
    assert.equal(at(was).toFixed(2), '4.11');
    assert.ok(at(sheet) >= TEXT_CONTRAST);
    for (const { state, name } of EVERY_SCHEME.slice(0, BUILT_IN)) {
      const dark = drawn(state, 'dark', false);
      assert.ok(
        ratio(
          dark.shown,
          dark.shown.soft,
          'a grid’s card over the windows',
          WHITE,
          false,
          {
            ...dark.sheet,
            note: dark.shown.tint,
          },
        ) < TEXT_CONTRAST,
        name,
      );
      assert.notEqual(dark.sheet.note, dark.shown.tint, name);
      // Less see-through, the same colour.
      assert.equal(dark.sheet.note.slice(0, 7), dark.shown.tint.slice(0, 7));
    }
  });

  test('files dragged over the tray are marked by an edge, with no fill under its rows', () => {
    const tray = component('views/EdgeTrayView.tsx');
    assert.match(
      tray,
      /dropping \? 'ring-2 ring-launcher-focus-strong ring-inset' : ''/,
    );
    assert.doesNotMatch(tray, /dropping \? 'bg-/);
    // So a row there is on the grounds it is on at any time; and "Not
    // Found" is text, held as text on a missing file's row.
    assert.match(
      tray,
      /text-launcher-small text-launcher-soft[^>]*>\s*Not Found/,
    );
    assert.ok(
      READ.some(
        ({ token, on, target }) =>
          token === 'soft' &&
          target === TEXT_CONTRAST &&
          on.includes('a missing file’s selected row'),
      ),
    );
  });

  test('a key’s hint in a button under the pointer is read as text', () => {
    assert.match(
      component('FileAccess.tsx'),
      /hover:bg-launcher-press[\s\S]*text-launcher-caption text-launcher-soft/,
    );
    // In the light sets it fell short on the line a button was filled
    // with, and on the fill that took its place.
    const { set, shown, sheet } = drawn(DEFAULT_SCHEME_STATE, 'light', false);
    const at = (press: string) =>
      Math.min(
        ...Object.values(GLASS.light).map((glass) =>
          ratio(shown, shown.soft, 'a button under the pointer', glass, false, {
            ...sheet,
            press,
          }),
        ),
      );
    assert.ok(at(set.line) < TEXT_CONTRAST);
    assert.ok(at(sheet.press) >= TEXT_CONTRAST);
  });

  test('a quicklink’s icon is read on its tile where the tile is drawn', () => {
    // The tile lies in a field's box, and on the rows of the menu it is
    // chosen from, the selected one among them: never on the panel alone.
    assert.match(
      component('views/form/parts.tsx'),
      /bg-launcher-icon-tile">\s*<Icon size=\{12\} className="text-launcher-ink"/,
    );
    assert.match(
      component('views/FormView.tsx'),
      /boxClass\(invalid\)\} flex h-launcher-field[\s\S]{0,600}\{trailing\}/,
    );
    assert.match(
      component('views/form/Menu.tsx'),
      /index === active \? 'bg-launcher-active' : ''[\s\S]{0,80}\{option\.icon\}/,
    );
    const TILES: readonly Surface[] = [
      'a quicklink’s tile',
      'a quicklink’s tile in a field',
      'a quicklink’s tile on the selected row',
    ];
    const least = (shown: SchemeColours, mode: SchemeMode, tile: string) =>
      Math.min(
        ...TILES.flatMap((surface) =>
          Object.values(GLASS[mode]).map((glass) =>
            ratio({ ...shown, 'icon-tile': tile }, shown.ink, surface, glass),
          ),
        ),
      );
    // A tile fitted to the panel alone fell short in a field and on the
    // selected row: Sand's dark set, as it was drawn.
    const sand = EVERY_SCHEME.find(({ name }) => name === 'Sand');
    assert.ok(sand);
    const was = drawn(sand.state, 'dark', false);
    assert.equal(least(was.shown, 'dark', '#c98a2bd8').toFixed(2), '2.91');
    assert.equal(was.shown['icon-tile'], '#c98a2bce');
    let gaveWay = 0;
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { set, shown } = drawn(state, mode, false, more);
          const tile = shown['icon-tile'];
          assert.ok(least(shown, mode, tile) >= MARK_CONTRAST, name);
          if (tile === set['icon-tile']) continue;
          gaveWay += 1;
          // Its own colour, only more see-through, and no more than it
          // must be: one step back falls short somewhere.
          assert.equal(tile.slice(0, 7), set['icon-tile'].slice(0, 7), name);
          const back = withAlpha(tile, rgbaOf(tile).a + 1 / 255);
          assert.ok(least(shown, mode, back) < MARK_CONTRAST, name);
          // The fills under it are not what gave way for it: a tile that
          // nothing is seen through would have taken them away whole.
          const base = more ? moreContrast(set) : set;
          assert.equal(shown.active, base.active, name);
          assert.equal(shown.field, base.field, name);
        }
      }
    }
    assert.ok(gaveWay > 0);
  });

  test('the note of a drag is the brand colour moved the least its text needs', () => {
    assert.match(
      component('LauncherApp.tsx'),
      /bg-launcher-drop-note px-4 text-launcher-small font-medium text-launcher-ink/,
    );
    assert.match(
      component('ResultList.tsx'),
      /bg-launcher-ticked">\s*<Check size=\{14\} className="text-launcher-ink"/,
    );
    assert.match(
      read('../../../renderer/theme.css'),
      /--color-brand: #e5432a;/,
    );
    for (const { state, name } of EVERY_SCHEME) {
      for (const mode of SCHEME_MODES) {
        for (const more of [false, true]) {
          const { shown, sheet } = drawn(state, mode, false, more);
          const note = sheet['drop-note'];
          const on = (fill: string) =>
            contrast(rgbaOf(shown.ink), over(rgbaOf(fill), rgbaOf(WHITE)));
          assert.equal(rgbaOf(note).a, 1, name);
          assert.ok(on(note) >= TEXT_CONTRAST, `${name} ${mode}: ${on(note)}`);
          // Still the brand's red, and no further from it than it must be.
          const { r, g, b } = rgbaOf(note);
          assert.ok(r > g + 100 && r > b + 100, `${name} ${mode}: ${note}`);
          if (on(BRAND_COLOUR) >= TEXT_CONTRAST) {
            assert.equal(note, BRAND_COLOUR, name);
          } else {
            assert.ok(on(note) < TEXT_CONTRAST + 0.25, `${name} ${mode}`);
          }
          // A tick is a sign, which the brand colour already carries.
          if (on(BRAND_COLOUR) >= MARK_CONTRAST) {
            assert.equal(sheet.ticked, BRAND_COLOUR, name);
          }
        }
      }
    }
    // The launcher's own sets: white on it was 4.06:1, the light ink 4.14.
    const dark = drawn(DEFAULT_SCHEME_STATE, 'dark', false);
    const light = drawn(DEFAULT_SCHEME_STATE, 'light', false);
    assert.equal(
      contrast(rgbaOf(dark.shown.ink), rgbaOf(BRAND_COLOUR)).toFixed(2),
      '4.06',
    );
    assert.equal(
      contrast(rgbaOf(light.shown.ink), rgbaOf(BRAND_COLOUR)).toFixed(2),
      '4.14',
    );
    assert.deepEqual(
      [dark.sheet['drop-note'], light.sheet['drop-note']],
      ['#d63f28', '#e7533c'],
    );
  });

  test('what is drawn under the targets on purpose is named, with why', () => {
    assert.equal(NOT_READ.length, 6);
    for (const [what, why] of NOT_READ) {
      assert.ok(what.length > 0 && why.length > 0);
    }
    // Each is where it is said to be, and nowhere else: a share of the
    // whole drawn away, only on these.
    const dimmed = (file: string) =>
      [...component(file).matchAll(/(?<![\w:-])opacity-(?!0\b|100\b)\d+/g)]
        .length;
    const files = readdirSync(path.join(here, '../../../renderer/launcher'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => /\.tsx?$/.test(file));
    const counts = Object.fromEntries(
      files.map((file) => [file, dimmed(file)]).filter(([, n]) => n !== 0),
    );
    assert.deepEqual(counts, { 'LauncherApp.tsx': 3, 'ResultList.tsx': 1 });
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
            for (const surface of [
              'the panel',
              'the selected row',
              'a row under the pointer',
              'a field or a card',
              'a cell asked for once',
            ] as const) {
              for (const glass of Object.values(GLASS[mode])) {
                const has = ratio(shown, colour, surface, glass, false, sheet);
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
