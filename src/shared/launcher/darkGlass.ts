// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's glass, and what is read on it. The panel's material is
// macOS's HUD, which blurs what lies behind it, under the tint of the set
// in use; the tint is the set's own, so what lies behind is seen through
// it. How light the panel then is depends on the window behind it: a dark
// set over a white window comes out mid grey, a light set over a black one
// too. So the tint is left alone and the text is made as strong as it needs
// to be on the worst of what can lie behind: each set is drawn by its own
// colours, strengthened here as far as that takes and no further.
//
// Pure: no Electron, Node or React here.
import {
  contrast,
  hexOf,
  MARK_CONTRAST,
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

/** A window behind the panel at its lightest and its darkest, taken as
 *  let through whole: the material never makes white lighter or black
 *  darker, so whatever it does, the glass lies between these. */
export const WHITE_WINDOW = '#ffffff';
export const BLACK_WINDOW = '#000000';

/** What the dark glass was measured to let through under the tint: with
 *  light windows behind it (the panel came out #5c5c5b under the
 *  launcher's own tint, #0c0c0c at 0.6) and with dark ones (#3c3c3a). */
export const MEASURED_GLASS = { light: '#d4d4d4', dark: '#848484' } as const;

/**
 * What lies under the tint where text is written straight on the panel:
 * the worst of any window, and the measures between. The capture cards and
 * the notes of a clear window have no material at all, so a white window
 * under their tint is exactly what it is here.
 */
export const PANEL_GLASS: readonly string[] = [
  WHITE_WINDOW,
  MEASURED_GLASS.light,
  MEASURED_GLASS.dark,
  BLACK_WINDOW,
];

/**
 * The glass that text on a fill, and text in a colour that says something,
 * is held to at 4.5:1. A fill (the selected row, the footer's bar, a field)
 * lightens a dark panel, so under a dark set there is no room for one over
 * a white window let through whole: at a tint of 0.6 the panel is #6d6d6d
 * there, on which white itself has 5.2:1, and a fill faint enough to keep
 * 4.5:1 can't be seen. A colour that says something (red for what went
 * wrong, green for what is done) would have to be all but white there, and
 * say nothing. Both are therefore held to the lightest glass measured under
 * a dark set, and over a white window let through whole to what large text
 * needs, 3:1. A light set, which has no measure, is held to any window.
 */
export const KNOWN_GLASS: Record<SchemeMode, readonly string[]> = {
  dark: [MEASURED_GLASS.light, MEASURED_GLASS.dark, BLACK_WINDOW],
  light: PANEL_GLASS,
};

/** What text is written on, over the panel's tint. */
export const GROUNDS = [
  'panel',
  'active',
  'hover',
  'bar',
  'field',
  'menu',
  'menu-pill',
] as const;
export type Ground = (typeof GROUNDS)[number];

/** How much of the ⌘K panel's colour a form's pill is drawn with. */
const MENU_PILL = 0.9;

/** `colour` with its alpha multiplied by `share`. */
const fainter = (colour: Rgba, share: number): Rgba => ({
  ...colour,
  a: colour.a * share,
});

/** The colour text is written on, for this ground of a set, with `glass`
 *  under the tint. */
export function groundOf(
  colours: SchemeColours,
  ground: Ground,
  glass: string,
): Rgba {
  const panel = over(rgbaOf(colours.tint), rgbaOf(glass));
  switch (ground) {
    case 'panel':
      return panel;
    case 'active':
      return over(rgbaOf(colours.active), panel);
    case 'hover':
      // The selected row's fill at half its strength, as the CSS makes it.
      return over(fainter(rgbaOf(colours.active), 0.5), panel);
    case 'bar':
      return over(rgbaOf(colours.bar), panel);
    case 'field':
      return over(rgbaOf(colours.field), panel);
    case 'menu':
      return over(rgbaOf(colours.menu), panel);
    case 'menu-pill':
      return over(fainter(rgbaOf(colours.menu), MENU_PILL), panel);
  }
}

/** What is read, where, and how well it has to be: text at 4.5:1; what
 *  only marks a place (a placeholder, the search icon) and the lines that
 *  say what has the keys, at 3:1. `says` marks a colour that says
 *  something by its hue. */
export const READ_ON_GLASS: readonly {
  token: SchemeToken;
  on: readonly Ground[];
  least: number;
  says?: true;
}[] = [
  { token: 'ink', on: GROUNDS, least: TEXT_CONTRAST },
  { token: 'soft', on: GROUNDS, least: TEXT_CONTRAST },
  { token: 'faint', on: ['panel'], least: MARK_CONTRAST },
  { token: 'focus', on: ['panel'], least: MARK_CONTRAST },
  { token: 'focus-edge', on: ['panel'], least: MARK_CONTRAST },
  { token: 'focus-strong', on: ['panel'], least: MARK_CONTRAST },
  { token: 'error', on: ['panel'], least: TEXT_CONTRAST, says: true },
  { token: 'error-soft', on: ['panel'], least: TEXT_CONTRAST, says: true },
  { token: 'danger', on: ['panel', 'menu'], least: TEXT_CONTRAST, says: true },
  { token: 'done', on: ['panel'], least: TEXT_CONTRAST, says: true },
  { token: 'insert', on: ['panel'], least: TEXT_CONTRAST, says: true },
  { token: 'insert-hover', on: ['panel'], least: TEXT_CONTRAST, says: true },
  {
    token: 'calc-unit',
    on: ['panel', 'active'],
    least: TEXT_CONTRAST,
    says: true,
  },
  {
    token: 'calc-operator',
    on: ['panel', 'active'],
    least: TEXT_CONTRAST,
    says: true,
  },
];

/** The fills text is written on, which a set that can't be read on them
 *  has made fainter. */
const FILLS = ['active', 'bar', 'field'] as const;

/**
 * The contrast something needs on `ground` with `glass` under the tint,
 * where `least` is what it needs at most. Text straight on the panel in
 * the set's own ink needs it over any window; on a fill, or in a colour
 * that says something, over the glass that is known, and what large text
 * needs over the rest.
 */
export function needOn(
  ground: Ground,
  glass: string,
  mode: SchemeMode,
  least: number,
  says = false,
): number {
  const held =
    (ground === 'panel' && !says) || KNOWN_GLASS[mode].includes(glass);
  return held ? least : Math.min(least, MARK_CONTRAST);
}

/** Whether `text` has the contrast it needs on each of these grounds of a
 *  set, over every glass. */
export function readOnGlass(
  text: string,
  colours: SchemeColours,
  on: readonly Ground[],
  mode: SchemeMode,
  least: number,
  says = false,
): boolean {
  return on.every((ground) =>
    PANEL_GLASS.every(
      (glass) =>
        contrast(rgbaOf(text), groundOf(colours, ground, glass)) >=
        needOn(ground, glass, mode, least, says),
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
 * strong as it must be to be read on the worst of what can lie behind.
 * A colour that can be read already is left exactly as it is.
 *
 * The tint is the set's own. Only a set whose ink, at its strongest, can't
 * be read on its panel over some window has it made stronger, as little as
 * makes the ink readable: none of the sets Offlane comes with is one.
 */
export function onGlass(
  colours: SchemeColours,
  mode: SchemeMode,
): SchemeColours {
  const drawn = { ...colours };
  const ink = solid(colours.ink);
  const reads = (
    text: string,
    on: readonly Ground[],
    least: number,
    says?: true,
  ) => readOnGlass(text, drawn, on, mode, least, says);

  // The panel first: everything else lies on it.
  drawn.tint = first(stronger(colours.tint, solid(colours.tint)), (tint) => {
    drawn.tint = tint;
    return reads(ink, ['panel'], TEXT_CONTRAST);
  });
  // A fill the ink itself can't be read on is made fainter until it can.
  for (const fill of FILLS) {
    drawn[fill] = first(weaker(colours[fill]), (tried) => {
      drawn[fill] = tried;
      return reads(ink, [fill, 'hover'], TEXT_CONTRAST);
    });
  }
  // Then what is read, each on every ground it is written on.
  for (const { token, on, least, says } of READ_ON_GLASS) {
    drawn[token] = first(stronger(colours[token], ink), (tried) =>
      reads(tried, on, least, says),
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

/** The fills the launcher's CSS makes from a colour that is also text (a
 *  cell asked for once, a list's bars, a heat map's blocks): each keeps the
 *  set's own colour, by a token of its own, while the text is stronger.
 *  Always written for a set: the launcher's CSS has its own set's there,
 *  which would otherwise be drawn under every other set. */
const FILL_OF: readonly (readonly [SchemeToken, string])[] = [
  ['danger', 'danger-fill'],
  ['calc-unit', 'calc-unit-fill'],
];

/** When the glass's colours are drawn: always, but under Increase
 *  Contrast, whose own stronger tint and text stay as they are. */
export const GLASS_MEDIA = '(prefers-contrast: no-preference)';

/**
 * The CSS that draws a set as it is over the glass, to follow the set's
 * own (see schemeCss): the colours that are stronger there, and the fills
 * that keep the set's own. The colours are checked again here, as
 * the text becomes a stylesheet.
 */
export function glassCss(colours: SchemeColours, mode: SchemeMode): string {
  const checked = schemeColoursOf(colours, mode);
  const drawn = onGlass(checked, mode);
  const changed = SCHEME_TOKENS.filter(
    (token) => drawn[token] !== checked[token],
  ).map((token) => `--color-launcher-${token}:${drawn[token]};`);
  const fills = FILL_OF.map(
    ([token, fill]) => `--color-launcher-${fill}:${checked[token]};`,
  );
  const declarations = [...changed, ...fills].join('');
  return `@media ${GLASS_MEDIA}{html:root{${declarations}}}`;
}
