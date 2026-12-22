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

/** What is read, where, and how well it has to be: all text at 4.5:1,
 *  a placeholder among it; the lines that say what has the keys at 3:1. */
export const READ_ON_GLASS: readonly {
  token: SchemeToken;
  on: readonly Ground[];
  least: number;
}[] = [
  { token: 'ink', on: GROUNDS, least: TEXT_CONTRAST },
  { token: 'soft', on: GROUNDS, least: TEXT_CONTRAST },
  { token: 'faint', on: ['panel', 'field'], least: TEXT_CONTRAST },
  { token: 'focus', on: ['panel'], least: MARK_CONTRAST },
  { token: 'focus-edge', on: ['panel'], least: MARK_CONTRAST },
  { token: 'focus-strong', on: ['panel'], least: MARK_CONTRAST },
  { token: 'error', on: ['panel'], least: TEXT_CONTRAST },
  { token: 'error-soft', on: ['panel'], least: TEXT_CONTRAST },
  { token: 'danger', on: ['panel', 'menu'], least: TEXT_CONTRAST },
  { token: 'done', on: ['panel'], least: TEXT_CONTRAST },
  { token: 'insert', on: ['panel'], least: TEXT_CONTRAST },
  { token: 'insert-hover', on: ['panel'], least: TEXT_CONTRAST },
  { token: 'calc-unit', on: ['panel', 'active'], least: TEXT_CONTRAST },
  { token: 'calc-operator', on: ['panel', 'active'], least: TEXT_CONTRAST },
];

/** A grid's dots, which say by their hue what a tile is: each is made from
 *  a colour that is also text, and is its own token in the launcher's CSS
 *  (--color-launcher-state-…). A dot needs what a mark needs, 3:1, which
 *  leaves it far more of its hue than text's 4.5:1 would. */
export const DOTS: readonly (readonly [string, SchemeToken])[] = [
  ['state-end', 'danger'],
  ['state-private', 'done'],
  ['state-network', 'calc-operator'],
];

/** Where a dot is drawn: on a tile, selected or not. */
const DOT_GROUNDS: readonly Ground[] = ['panel', 'active'];

/** The fills text is written on, which a set that can't be read on them
 *  has made fainter. */
const FILLS = ['active', 'bar', 'field'] as const;

/** Whether `text` has at least this contrast on each of these grounds of
 *  a set, over the lightest and the darkest glass. */
export function readOnGlass(
  text: string,
  colours: SchemeColours,
  on: readonly Ground[],
  mode: SchemeMode,
  least: number,
  glasses: readonly string[] = GLASS[mode],
): boolean {
  return on.every((ground) =>
    glasses.every(
      (glass) =>
        contrast(rgbaOf(text), groundOf(colours, ground, glass)) >= least,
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
      reads(ink, ['panel'], TEXT_CONTRAST) &&
      readOnGlass(ink, drawn, ['panel'], mode, TEXT_CONTRAST, NO_GLASS)
    );
  });
  // A fill the ink itself can't be read on is made fainter until it can.
  for (const fill of FILLS) {
    drawn[fill] = first(weaker(colours[fill]), (tried) => {
      drawn[fill] = tried;
      return reads(ink, [fill, 'hover'], TEXT_CONTRAST);
    });
  }
  // Then what is read, each on every ground it is written on.
  for (const { token, on, least } of READ_ON_GLASS) {
    drawn[token] = first(stronger(colours[token], ink), (tried) =>
      reads(tried, on, least),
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

/** A grid's dots for a set, by their token's name: the set's own colour
 *  for each, made only as strong as a mark must be on the set as it is
 *  drawn (`drawn`, from onGlass). */
export function dotsOnGlass(
  colours: SchemeColours,
  drawn: SchemeColours,
  mode: SchemeMode,
): Record<string, string> {
  const ink = solid(colours.ink);
  return Object.fromEntries(
    DOTS.map(([dot, token]) => [
      dot,
      first(stronger(colours[token], ink), (tried) =>
        readOnGlass(tried, drawn, DOT_GROUNDS, mode, MARK_CONTRAST),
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
 *  that are stronger there, the fills that keep the set's own, and the
 *  dots. `always` writes the fills and dots even where no text changed. */
function declarations(
  set: SchemeColours,
  mode: SchemeMode,
  always: boolean,
): string {
  const drawn = onGlass(set, mode);
  const changed = SCHEME_TOKENS.filter(
    (token) => drawn[token] !== set[token],
  ).map((token) => `--color-launcher-${token}:${drawn[token]};`);
  const dots = dotsOnGlass(set, drawn, mode);
  const moved = DOTS.some(([dot, token]) => dots[dot] !== drawn[token]);
  if (changed.length === 0 && !moved && !always) return '';
  return [
    ...changed,
    ...FILL_OF.map(
      ([token, fill]) => `--color-launcher-${fill}:${set[token]};`,
    ),
    ...DOTS.map(([dot]) => `--color-launcher-${dot}:${dots[dot]};`),
  ].join('');
}

/**
 * The CSS that draws a set as it is over the glass, to follow the set's
 * own (see schemeCss). Without Increase Contrast: the colours that are
 * stronger there, the fills that keep the set's own, and the dots; always
 * written, as the launcher's CSS has its own set's there, which would
 * otherwise be drawn under every other set. With Increase Contrast the
 * set's stronger tint and text stay as they are; only what still couldn't
 * be read is written. The colours are checked again here, as the text
 * becomes a stylesheet.
 */
export function glassCss(colours: SchemeColours, mode: SchemeMode): string {
  const checked = schemeColoursOf(colours, mode);
  const more = declarations(moreContrast(checked), mode, false);
  return (
    `@media ${GLASS_MEDIA}{html:root{${declarations(checked, mode, true)}}}` +
    (more === '' ? '' : `@media ${MORE_CONTRAST_MEDIA}{html:root{${more}}}`)
  );
}
