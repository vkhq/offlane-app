// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's glass, and what is read on it. The panel's material is
// macOS's HUD, which blurs what lies behind it, under the tint of the set
// in use; the tint is the set's own, so what lies behind is seen through
// it. How light the panel then is depends on the window behind it: a dark
// set over a white window comes out mid grey, a light set over a black one
// too. So the tint is left alone and the text is made as strong as it needs
// to be on the worst of what can lie behind: each set is drawn by its own
// colours, strengthened here as far as that takes and no further. Where a
// text lies on a fill that marks something (a failed run's card, a cell
// asked for once) and can't be read there, the fill gives way instead, so
// that red stays red and a placeholder stays softer than grey text.
//
// Pure: no Electron, Node or React here.
import {
  contrast,
  hexOf,
  MARK_CONTRAST,
  moreContrast,
  over,
  type Rgba,
  rgbaOf,
  SCHEME_TOKENS,
  type SchemeColours,
  schemeColoursOf,
  type SchemeMode,
  type SchemeToken,
  TEXT_CONTRAST,
} from 'offlane-core/shared/launcher/scheme';

/** A window let through whole, with nothing of the material over it: what
 *  lies under the tint of a clear window's cards and notes, which have no
 *  material, and the most any glass could let through. */
export const WHITE_WINDOW = '#ffffff';
export const BLACK_WINDOW = '#000000';

/**
 * What the dark glass lets through, as measured on a Mac (a dark set,
 * macOS Light, the page's tint #0c0c0c at 0.85, the screen captured and
 * converted to sRGB). Over a borderless pure white window the empty panel
 * was #232323 at five spots and the selected row #393939, which is the
 * panel under the row's fill (35 + 0.1 × 220 = 57), so these are the
 * colours as composited; under the tint that is (35 − 10.2) / 0.15 ≈ 165,
 * #a5a5a5, true to about ±7. Over a pure black window the panel was
 * #0e0e0e and the row #272727: about #191919 under the tint. So the
 * material darkens a white window a good deal; it is never let through
 * whole.
 */
export const MEASURED_GLASS = { white: '#a5a5a5', black: '#191919' } as const;

/** The lightest glass a dark set is drawn for: the measure over a white
 *  window, with its error and a margin over that. */
export const LIGHTEST_DARK_GLASS = '#b4b4b4';

/**
 * What can lie under the tint of a set, at its lightest and its darkest;
 * everything read is held to both. Under a dark set the lightest is the
 * glass above; its darkest is taken as black let through whole, darker
 * than the measure, which only helps a dark set. The light glass under a
 * light set has not been measured, so there both a white and a black
 * window are taken as let through whole: the worst it could be.
 */
export const GLASS: Record<SchemeMode, readonly string[]> = {
  dark: [LIGHTEST_DARK_GLASS, BLACK_WINDOW],
  light: [WHITE_WINDOW, BLACK_WINDOW],
};

/** What can lie under a tint with no material: any window, whole. */
const NO_GLASS: readonly string[] = [WHITE_WINDOW, BLACK_WINDOW];

/** The brand colour, as the theme has it (--color-brand): the ground of
 *  the note a drag over the launcher shows, and of a chosen file's tick. */
export const BRAND = '#e5432a';

/** A fill of the set's own, as the launcher's CSS draws it. `menu-pulse`
 *  is the footer's note at the height of its pulse; `ink` is a name lying
 *  under a pill that floats over a form, the lightest (or darkest) thing
 *  that can show through it. */
const SET_FILLS = [
  'active',
  'hover',
  'bar',
  'field',
  'menu',
  'menu-pill',
  'menu-pulse',
  'tint',
  'icon-tile',
  'ink',
] as const;
type SetFill = (typeof SET_FILLS)[number];

/**
 * A fill that is worked out here for the glass, each a token of its own in
 * the launcher's CSS (--color-launcher-…). Each starts as the fill it was
 * drawn with before, and stays that wherever all that is written on it can
 * be read; where something can't, the fill is changed, not the text, as
 * little as lets it be read.
 */
const GLASS_FILLS = [
  // A run's card, and a failed run's.
  'card',
  'card-failed',
  // The selected row of a held file that is missing.
  'row-missing',
  // Under red text: a selected row, a button, and that button under the
  // pointer or with the keys.
  'danger-active',
  'danger-bar',
  // A button under the pointer or with the keys.
  'press',
  'danger-press',
  // A share drawn behind a row, and a cell asked for once.
  'meter',
  'asks',
  // The pill a calculation's card names its amount in, and a tag in a
  // field.
  'name-pill',
  'tag',
  // The strongest block of a heat map; the steps to it are mixed in CSS.
  'heat-fill',
  // A note laid over a picture, and the card of the grid that covers a
  // display: each in a window with no material.
  'note',
  // On the brand colour: the note shown while a file is dragged over the
  // launcher, and the tick of a file chosen with others.
  'drop-note',
  'ticked',
] as const;
export type GlassFill = (typeof GLASS_FILLS)[number];

/** A heat map's steps between the footer's bar and its strongest block. */
const HEAT = ['heat-1', 'heat-2', 'heat-3', 'heat-4', 'heat-5'] as const;
type Heat = (typeof HEAT)[number];

/** What a ground is made of, from the bottom up: fills laid over the
 *  panel, or with `window` first over a window with no material. */
export type Layer = SetFill | GlassFill | Heat | 'window';
export type Ground = readonly Layer[];

/** The fills worked out for the glass, by name. */
export type GlassFills = Record<GlassFill, string>;

/** How much of the ⌘K panel's colour a form's pill is drawn with. */
const MENU_PILL = 0.9;
/** How much of the ink the footer's note is mixed with as it pulses. */
const NOTE_PULSE = 0.18;
/** How much of its colour a cell asked for once is filled with, and a
 *  share behind a row, as the launcher's CSS mixes them. */
const ASKS_SHARE = 0.22;
const METER_SHARE = 0.16;

/** `colour` with its alpha multiplied by `share`. */
const fainter = (colour: Rgba, share: number): Rgba => ({
  ...colour,
  a: colour.a * share,
});

/** `share` of one colour mixed with the rest of another, as CSS's
 *  color-mix does in sRGB: by what each covers. */
function mixed(one: Rgba, other: Rgba, share: number): Rgba {
  const a = one.a * share + other.a * (1 - share);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (x: number, y: number) =>
    (x * one.a * share + y * other.a * (1 - share)) / a;
  return {
    r: mix(one.r, other.r),
    g: mix(one.g, other.g),
    b: mix(one.b, other.b),
    a,
  };
}

/** The fills before anything is worked out: each as it was drawn, the
 *  coloured ones made from the set's `own` colours, as its text may be
 *  stronger by now. */
function fillsAsTheyWere(
  colours: SchemeColours,
  own: SchemeColours = colours,
): GlassFills {
  return {
    card: colours.active,
    'card-failed': colours.active,
    'row-missing': colours.active,
    'danger-active': colours.active,
    'danger-bar': colours.bar,
    press: colours.line,
    'danger-press': colours.line,
    meter: hexOf(fainter(rgbaOf(own['calc-unit']), METER_SHARE)),
    asks: hexOf(fainter(rgbaOf(own.danger), ASKS_SHARE)),
    'name-pill': colours.field,
    tag: colours.bar,
    'heat-fill': own.danger,
    note: colours.tint,
    'drop-note': BRAND,
    ticked: BRAND,
  };
}

/** The colour of one layer of a ground. */
function layerOf(
  colours: SchemeColours,
  fills: GlassFills,
  layer: Layer,
): Rgba {
  switch (layer) {
    case 'window':
      throw new Error('a window is under a ground, not a layer of it');
    case 'hover':
      // The selected row's fill at half its strength, as the CSS makes it.
      return fainter(rgbaOf(colours.active), 0.5);
    case 'menu-pill':
      return fainter(rgbaOf(colours.menu), MENU_PILL);
    case 'menu-pulse':
      return mixed(rgbaOf(colours.ink), rgbaOf(colours.menu), NOTE_PULSE);
    case 'active':
    case 'bar':
    case 'field':
    case 'menu':
    case 'tint':
    case 'icon-tile':
    case 'ink':
      return rgbaOf(colours[layer]);
    case 'heat-1':
    case 'heat-2':
    case 'heat-3':
    case 'heat-4':
    case 'heat-5':
      return mixed(
        rgbaOf(fills['heat-fill']),
        rgbaOf(colours.bar),
        (HEAT.indexOf(layer) + 1) / HEAT.length,
      );
    default:
      return rgbaOf(fills[layer]);
  }
}

/** The colour text is written on, for this ground of a set, with `glass`
 *  under the tint: or, for a ground on a window, with the window under
 *  its first fill and no tint. */
export function groundOf(
  colours: SchemeColours,
  ground: Ground,
  glass: string,
  fills: GlassFills = fillsAsTheyWere(colours),
): Rgba {
  const bare = ground[0] === 'window';
  const under = bare
    ? rgbaOf(glass)
    : over(rgbaOf(colours.tint), rgbaOf(glass));
  return (bare ? ground.slice(1) : ground).reduce(
    (below, layer) => over(layerOf(colours, fills, layer), below),
    under,
  );
}

const TEXT = TEXT_CONTRAST;
const MARK = MARK_CONTRAST;

/** The grounds made of the set's own fills alone, which names and grey
 *  text are both written on: the panel, a row selected or under the
 *  pointer, a chip or a button, a field, the ⌘K menu and the footer's
 *  pills; a form's pill, over the panel and over a name under it; a row
 *  in the menu; a confirmation, which lies on the panel's veil. */
const PLAIN: readonly Ground[] = [
  [],
  ['active'],
  ['hover'],
  ['bar'],
  ['field'],
  ['menu'],
  ['menu-pill'],
  ['ink', 'menu-pill'],
  ['menu', 'active'],
  ['tint', 'menu'],
];

/** The grounds of the card of a grid that covers a display, whose window
 *  has no material: on the person's windows, on a cell of the grid, and
 *  on the cells chosen, whose fill lies over the cells' and between them. */
const GRID_CARD: readonly Ground[] = [
  ['window', 'note'],
  ['window', 'field', 'note'],
  ['window', 'active', 'note'],
  ['window', 'field', 'active', 'note'],
];

/** The grounds with a fill worked out here in them, which names are
 *  written on. */
const FITTED: readonly Ground[] = [
  ['card'],
  ['card-failed'],
  ['card', 'bar'],
  ['card-failed', 'bar'],
  ['press'],
  ['bar', 'press'],
  ['card', 'press'],
  ['card-failed', 'press'],
  ['tint', 'menu', 'press'],
  ['field', 'press'],
  ['meter'],
  ['hover', 'meter'],
  ['active', 'meter'],
  ['asks'],
  ['asks', 'meter'],
  ...HEAT.map((step) => [step]),
  ['field', 'tag'],
  ...GRID_CARD,
  ['window', 'tint', 'note'],
  ['drop-note'],
];

/**
 * Everything the launcher's page reads, where, and how well it has to be:
 * all text at 4.5:1, a placeholder among it; an icon that says something,
 * and the lines that say what has the keys, at 3:1. Every pair of a text's
 * colour and a ground the page draws is here; a ground is the fills under
 * the text, from the panel up.
 */
export const READ_ON_GLASS: readonly {
  token: SchemeToken;
  on: readonly Ground[];
  least: number;
}[] = [
  // Names: everywhere. A confirmation's button; a field's button under
  // the pointer; and a capture's buttons, which lie on a picture or on the
  // person's windows, under the pointer too.
  {
    token: 'ink',
    on: [
      ...PLAIN,
      ['tint', 'menu', 'bar'],
      ['window', 'tint'],
      ['window', 'menu'],
      ...FITTED,
    ],
    least: TEXT,
  },
  // A name's colour as a sign: a quicklink's icon on its tile, which lies
  // in a field's box and on a row of the menu it is chosen from, selected
  // or not; and the tick of a file chosen with others.
  {
    token: 'ink',
    on: [
      ['icon-tile'],
      ['field', 'icon-tile'],
      ['active', 'icon-tile'],
      ['ticked'],
    ],
    least: MARK,
  },
  // Grey text: a name's pill lies on a calculation's card, selected,
  // under the pointer or neither; the footer's note pulses as it is said;
  // a key's hint is written in a button, under the pointer too, and on a
  // red row of the menu; "Not Found" on a missing file's row.
  {
    token: 'soft',
    on: [
      ...PLAIN,
      ['menu-pulse'],
      ['press'],
      ['menu', 'danger-active'],
      ['row-missing'],
      ...GRID_CARD,
      ['active', 'name-pill'],
      ['field', 'name-pill'],
      ['hover', 'name-pill'],
      ['card'],
      ['card-failed'],
      ['meter'],
      ['hover', 'meter'],
      ['active', 'meter'],
      ['asks'],
      ['asks', 'meter'],
      ...HEAT.map((step) => [step]),
    ],
    least: TEXT,
  },
  // Grey icons: a tag's cross; a held file's in its chip under the
  // pointer, and on its row, with the button that takes it out.
  {
    token: 'soft',
    on: [
      ['field', 'tag'],
      ['bar', 'press'],
      ['active', 'press'],
      ['row-missing', 'press'],
    ],
    least: MARK,
  },
  // A placeholder, in the search field, a field and the menu's filter; a
  // missing file's name, on its row selected or not.
  {
    token: 'faint',
    on: [[], ['field'], ['menu'], ['row-missing']],
    least: TEXT,
  },
  // The placeholder's colour as a dot: of a tile that is macOS's own,
  // selected, under the pointer, neither, or asked for once.
  {
    token: 'faint',
    on: [['active'], ['hover'], ['asks']],
    least: MARK,
  },
  { token: 'focus', on: [[]], least: MARK },
  { token: 'focus-edge', on: [[]], least: MARK },
  { token: 'focus-strong', on: [[]], least: MARK },
  { token: 'error', on: [[]], least: TEXT },
  // A failed run's sign on its card, and a note's over a picture.
  {
    token: 'error',
    on: [['card-failed'], ['window', 'note'], ['window', 'tint', 'note']],
    least: MARK,
  },
  // What went wrong: on the panel, a failed run's card, a cell asked for.
  {
    token: 'error-soft',
    on: [[], ['card-failed'], ['asks'], ['asks', 'meter']],
    least: TEXT,
  },
  // What can't be undone: in the menu, selected or not, and on a button.
  {
    token: 'danger',
    on: [
      [],
      ['menu'],
      ['menu', 'danger-active'],
      ['tint', 'menu'],
      ['tint', 'menu', 'danger-bar'],
      ['tint', 'menu', 'danger-press'],
    ],
    least: TEXT,
  },
  { token: 'done', on: [[]], least: TEXT },
  // A run's tick on its card, and a walkthrough's.
  { token: 'done', on: [['card']], least: MARK },
  { token: 'insert', on: [[]], least: TEXT },
  { token: 'insert-hover', on: [[]], least: TEXT },
  { token: 'calc-unit', on: [[], ['hover'], ['active']], least: TEXT },
  // A sum's operators, on a row and on a calculation's card.
  {
    token: 'calc-operator',
    on: [[], ['hover'], ['active'], ['field']],
    least: TEXT,
  },
  // The sign of a run that left something out, on its card.
  { token: 'calc-operator', on: [['card']], least: MARK },
];

/**
 * What the page draws under its targets on purpose, and so isn't held
 * here: each is named, with why.
 */
export const NOT_READ: readonly (readonly [string, string])[] = [
  ['a dimmed row', 'It can’t be chosen now, and is drawn at 40% to say so.'],
  [
    'the list while a file is dragged over the launcher, or the core is away',
    'Nothing in it can be chosen then; it is drawn at 40% or 50% to say so.',
  ],
  [
    'the search field’s magnifier',
    'A decoration at 40% of the ink: the field is known by its placeholder.',
  ],
  [
    'the end of the list, where rows fade out above the footer',
    'A row there is leaving the view, and is read once scrolled to.',
  ],
  [
    'a row’s picture: the white glyph on its coloured tile',
    'The same in every set, as an app’s icon is; no set draws it.',
  ],
  [
    'a dial’s line in the brand colour',
    'A line, not text: the stop chosen is said by its knob and its label.',
  ],
];

/** Whether a ground is made of the set's own fills alone. */
const plain = (ground: Ground): boolean =>
  ground.every((layer) => (SET_FILLS as readonly string[]).includes(layer));

/** A grid's dots, which say by their hue what a tile is: each is made from
 *  a colour that is also text, and is its own token in the launcher's CSS
 *  (--color-launcher-state-…). A dot needs what a mark needs, 3:1, which
 *  leaves it far more of its hue than text's 4.5:1 would. */
export const DOTS: readonly (readonly [string, SchemeToken])[] = [
  ['state-end', 'danger'],
  ['state-private', 'done'],
  ['state-network', 'calc-operator'],
];

/** Where a dot is drawn: on a tile, selected, under the pointer, neither,
 *  or asked for once. */
const DOT_GROUNDS: readonly Ground[] = [
  [],
  ['active'],
  ['hover'],
  ['field'],
  ['asks'],
];

/** A dot on a cell asked for once is read there by its text's colour at
 *  the least, which the cell's fill is held to. */
const DOTS_READ: typeof READ_ON_GLASS = DOTS.map(([, token]) => ({
  token,
  on: [['asks']],
  least: MARK_CONTRAST,
}));

/** The fills text is written on, which a set that can't be read on them
 *  has made fainter. */
const FILLS = ['active', 'bar', 'field', 'icon-tile'] as const;

/** A window with no material, whichever the set: any window, whole. */
const glassUnder = (ground: Ground, glasses: readonly string[]) =>
  ground[0] === 'window' ? NO_GLASS : glasses;

/** Whether `text` has at least this contrast on each of these grounds of
 *  a set, over the lightest and the darkest glass. */
export function readOnGlass(
  text: string,
  colours: SchemeColours,
  on: readonly Ground[],
  mode: SchemeMode,
  least: number,
  glasses: readonly string[] = GLASS[mode],
  fills: GlassFills = fillsAsTheyWere(colours),
): boolean {
  return on.every((ground) =>
    glassUnder(ground, glasses).every(
      (glass) =>
        contrast(rgbaOf(text), groundOf(colours, ground, glass, fills)) >=
        least,
    ),
  );
}

/** Whether two colours are one, however each is written. */
const sameColour = (a: string, b: string): boolean =>
  hexOf(rgbaOf(a)) === hexOf(rgbaOf(b));

/** `colour` with nothing seen through it. */
const solid = (colour: string): string => hexOf({ ...rgbaOf(colour), a: 1 });

/** `colour`, opaque, moved this many hundredths of the way to `ink`. */
function towards(colour: string, ink: string, hundredths: number): string {
  const from = rgbaOf(colour);
  const to = rgbaOf(ink);
  const mix = (a: number, b: number) => a + ((b - a) * hundredths) / 100;
  return hexOf({
    r: mix(from.r, to.r),
    g: mix(from.g, to.g),
    b: mix(from.b, to.b),
    a: 1,
  });
}

/** Every strength `colour` can be drawn at, from its own up: first less
 *  and less see-through, then nearer and nearer the set's ink, which is
 *  the strongest there is. */
function* stronger(colour: string, ink: string): Generator<string> {
  const parts = rgbaOf(colour);
  for (let alpha = Math.round(parts.a * 255); alpha < 255; alpha += 1) {
    yield hexOf({ ...parts, a: alpha / 255 });
  }
  for (let step = 0; step <= 100; step += 1) yield towards(colour, ink, step);
}

/** Every strength `colour` can be drawn at, from its own down to none. */
function* weaker(colour: string): Generator<string> {
  const parts = rgbaOf(colour);
  for (let alpha = Math.round(parts.a * 255); alpha >= 0; alpha -= 1) {
    yield hexOf({ ...parts, a: alpha / 255 });
  }
}

/** The first of `tries` that `passes`, or the last of them. */
function first(tries: Iterable<string>, passes: (tried: string) => boolean) {
  let last = '';
  for (const tried of tries) {
    last = tried;
    if (passes(tried)) break;
  }
  return last;
}

/**
 * A set as it is drawn over the glass: its own colours, each made only as
 * strong as it must be to be read on the lightest and the darkest glass.
 * A colour that can be read already is left exactly as it is.
 *
 * The tint is the set's own. Only a set whose ink, at its strongest, can't
 * be read on its tint has it made stronger, as little as makes the ink
 * readable: over the glass, and over a window with no glass at all, as a
 * capture's card lies on one. None of the sets Offlane comes with is one.
 */
export function onGlass(
  colours: SchemeColours,
  mode: SchemeMode,
): SchemeColours {
  const drawn = { ...colours };
  const ink = solid(colours.ink);
  const reads = (text: string, on: readonly Ground[], least: number) =>
    readOnGlass(text, drawn, on, mode, least);

  // The panel first: everything else lies on it.
  drawn.tint = first(stronger(colours.tint, solid(colours.tint)), (tint) => {
    drawn.tint = tint;
    return (
      reads(ink, [[]], TEXT_CONTRAST) &&
      readOnGlass(ink, drawn, [[]], mode, TEXT_CONTRAST, NO_GLASS)
    );
  });
  // A fill the ink itself can't be read on is made fainter until it can,
  // on every ground of the set's own fills that it is the top of. A fill
  // under another is not what the ink is written on there: a quicklink's
  // tile on the selected row is the tile's to answer for, and making the
  // row's fill fainter under a tile nothing is seen through would only
  // take the row's fill away.
  for (const fill of FILLS) {
    const held = READ_ON_GLASS.filter(({ token }) => token === 'ink').map(
      ({ on, least }) => ({
        least,
        grounds: on.filter((ground) => {
          const top = ground.at(-1);
          return (
            plain(ground) &&
            (top === fill || (fill === 'active' && top === 'hover'))
          );
        }),
      }),
    );
    drawn[fill] = first(weaker(colours[fill]), (tried) => {
      drawn[fill] = tried;
      return held.every(({ grounds, least }) => reads(ink, grounds, least));
    });
  }
  // Then what is read, each on every ground of the set's own fills it is
  // written on. On the other grounds it is the fill that gives way, not
  // the text (see fillsOnGlass).
  for (const { token, on, least } of READ_ON_GLASS) {
    const grounds = on.filter(plain);
    drawn[token] = first(stronger(drawn[token], ink), (tried) =>
      reads(tried, grounds, least),
    );
  }
  // A colour that came out as it went in is the set's own, as it was
  // written: "#rrggbbff" is no other colour than "#rrggbb".
  for (const token of SCHEME_TOKENS) {
    if (sameColour(drawn[token], colours[token])) {
      drawn[token] = colours[token];
    }
  }
  return drawn;
}

/** A fill's own colour, kept at its strength and moved nearer and nearer
 *  the tint's: darker under a dark set and lighter under a light one, so
 *  never towards the text. */
function* sunk(colour: string, tint: string): Generator<string> {
  yield colour;
  const { a } = rgbaOf(colour);
  for (let step = 1; step <= 100; step += 1) {
    yield hexOf({ ...rgbaOf(towards(colour, tint, step)), a });
  }
}

/** Nothing drawn: the edge of a fill that is as it was. */
const NO_EDGE = '#00000000';

/** How each fill gives way where something can't be read on it, in the
 *  order they are worked out: a fill that lies on another comes after it.
 *  A plain fill is made fainter, down to none; a coloured one is moved
 *  towards the tint's colour; a note's is made less see-through. */
const GIVES_WAY: readonly (readonly [
  GlassFill,
  (was: string, tint: string, fills: GlassFills) => Iterable<string>,
])[] = [
  ['card', weaker],
  ['card-failed', weaker],
  ['danger-active', weaker],
  ['danger-bar', weaker],
  ['press', weaker],
  // After the button that lies on it, which is fitted to the other rows.
  ['row-missing', weaker],
  // A red button's is the other buttons' wherever that can be read on.
  ['danger-press', (_was, _tint, fills) => weaker(fills.press)],
  ['meter', sunk],
  // A cell asked for once may have a share over it: where being the
  // tint's colour is not enough under that, it covers more of the panel.
  [
    'asks',
    function* (was, tint) {
      let last = was;
      for (last of sunk(was, tint)) yield last;
      // From the next strength on: the first is the one just tried.
      const more = stronger(last, tint);
      more.next();
      yield* more;
    },
  ],
  ['name-pill', weaker],
  ['tag', weaker],
  ['heat-fill', sunk],
  ['note', (was, tint) => stronger(was, tint)],
  ['drop-note', sunk],
  ['ticked', sunk],
];

/** The layers a fill is drawn as: itself, or a heat map's steps. */
const layersOf = (fill: GlassFill): readonly Layer[] =>
  fill === 'heat-fill' ? HEAT : [fill];

/** Whether a layer is one of the fills worked out here. */
const fitted = (layer: Layer): GlassFill | null =>
  (HEAT as readonly string[]).includes(layer)
    ? 'heat-fill'
    : (GLASS_FILLS as readonly string[]).includes(layer)
      ? (layer as GlassFill)
      : null;

/**
 * The fills worked out for a set over the glass, and the edges that mark
 * two of them, by their tokens' names. `own` is the set as it was given
 * and `drawn` as it is drawn (from onGlass). A fill everything can be read
 * on stays exactly as it was. Where a selected row's fill had to give way
 * it may be too faint to be seen, so the row is given an edge as well: a
 * missing file's in the colour of its name, a red row's in red.
 */
export function fillsOnGlass(
  own: SchemeColours,
  drawn: SchemeColours,
  mode: SchemeMode,
): { fills: GlassFills; edges: Record<string, string> } {
  const were = fillsAsTheyWere(drawn, own);
  const fills = { ...were };
  const tint = solid(drawn.tint);
  const done = new Set<GlassFill>();
  for (const [fill, tries] of GIVES_WAY) {
    done.add(fill);
    const mine = layersOf(fill);
    // Every ground this fill is part of, whose other fills are settled.
    const read = [...READ_ON_GLASS, ...DOTS_READ].flatMap(
      ({ token, on, least }) =>
        on
          .filter(
            (ground) =>
              ground.some((layer) => mine.includes(layer)) &&
              ground.every((layer) => {
                const other = fitted(layer);
                return other === null || done.has(other);
              }),
          )
          .map((ground) => ({ token, ground, least })),
    );
    fills[fill] = first(tries(were[fill], tint, fills), (tried) => {
      fills[fill] = tried;
      return read.every(({ token, ground, least }) =>
        readOnGlass(
          drawn[token],
          drawn,
          [ground],
          mode,
          least,
          undefined,
          fills,
        ),
      );
    });
    if (sameColour(fills[fill], were[fill])) fills[fill] = were[fill];
  }
  const edge = (fill: GlassFill, colour: string) =>
    fills[fill] === were[fill] ? NO_EDGE : colour;
  return {
    fills,
    edges: {
      'row-missing-edge': edge('row-missing', drawn.faint),
      'danger-active-edge': edge('danger-active', drawn.danger),
    },
  };
}

/** A grid's dots for a set, by their token's name: the set's own colour
 *  for each, made only as strong as a mark must be on the set as it is
 *  drawn (`drawn`, from onGlass) with its fills (from fillsOnGlass). */
export function dotsOnGlass(
  colours: SchemeColours,
  drawn: SchemeColours,
  mode: SchemeMode,
  fills: GlassFills = fillsOnGlass(colours, drawn, mode).fills,
): Record<string, string> {
  const ink = solid(colours.ink);
  return Object.fromEntries(
    DOTS.map(([dot, token]) => [
      dot,
      first(stronger(colours[token], ink), (tried) =>
        readOnGlass(
          tried,
          drawn,
          DOT_GROUNDS,
          mode,
          MARK_CONTRAST,
          undefined,
          fills,
        ),
      ),
    ]),
  );
}

/** The fills the launcher's CSS makes from a colour that is also text (a
 *  cell asked for once, a list's bars, a heat map's blocks): each keeps the
 *  set's own colour, by a token of its own, while the text is stronger. */
const FILL_OF: readonly (readonly [SchemeToken, string])[] = [
  ['danger', 'danger-fill'],
  ['calc-unit', 'calc-unit-fill'],
];

/** When the glass's colours are drawn: without Increase Contrast, and
 *  with it. */
export const GLASS_MEDIA = '(prefers-contrast: no-preference)';
export const MORE_CONTRAST_MEDIA = '(prefers-contrast: more)';

/** The declarations that draw `set` as it is over the glass: the colours
 *  that are stronger there, the fills worked out for it and their edges,
 *  the fills that keep the set's own, and the dots. The fills and dots are
 *  written even where no text changed. */
function declarations(set: SchemeColours, mode: SchemeMode): string {
  const drawn = onGlass(set, mode);
  const changed = SCHEME_TOKENS.filter(
    (token) => drawn[token] !== set[token],
  ).map((token) => `--color-launcher-${token}:${drawn[token]};`);
  const { fills, edges } = fillsOnGlass(set, drawn, mode);
  const dots = dotsOnGlass(set, drawn, mode, fills);
  return [
    ...changed,
    ...Object.entries({ ...fills, ...edges }).map(
      ([name, colour]) => `--color-launcher-${name}:${colour};`,
    ),
    ...FILL_OF.map(
      ([token, fill]) => `--color-launcher-${fill}:${set[token]};`,
    ),
    ...DOTS.map(([dot]) => `--color-launcher-${dot}:${dots[dot]};`),
  ].join('');
}

/**
 * The CSS that draws a set as it is over the glass, to follow the set's
 * own (see schemeCss). Without Increase Contrast: the colours that are
 * stronger there, the fills worked out for it with their edges, the fills
 * that keep the set's own, and the dots; always
 * written, as the launcher's CSS has its own set's there, which would
 * otherwise be drawn under every other set. With Increase Contrast the
 * set's stronger tint and text stay as they are; only what still couldn't
 * be read is written, and the fills and dots again, always, as the
 * launcher's CSS has its own set's there too. The colours are checked
 * again here, as the text becomes a stylesheet.
 */
export function glassCss(colours: SchemeColours, mode: SchemeMode): string {
  const checked = schemeColoursOf(colours, mode);
  const media = (query: string, set: SchemeColours) =>
    `@media ${query}{html:root{${declarations(set, mode)}}}`;
  return (
    media(GLASS_MEDIA, checked) +
    media(MORE_CONTRAST_MEDIA, moreContrast(checked))
  );
}
