// A colour scheme: what it holds, whether it is well formed, whether its
// text can be read, and how it goes out to a file or a link and comes back.
// The core decides each of these; they are held here as the core the app
// is built with has them, since the launcher's CSS and Settings' editor
// rely on them: Offlane's own dark set is the CSS, token for token.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  contrast,
  contrastProblems,
  hexOf,
  MAX_SCHEME_NAME,
  MAX_SCHEME_TEXT,
  moreContrast,
  readableScheme,
  rgbaOf,
  SCHEME_TOKENS,
  type SchemeBody,
  schemeBodyOf,
  schemeColoursOf,
  schemeCss,
  schemeFileName,
  schemeFileText,
  schemeFromFileText,
  schemeFromLink,
  schemeLink,
  schemeLinkPayload,
  schemeProblems,
  TEXT_CONTRAST,
  withAlpha,
} from 'offlane-core/shared/launcher/scheme';
import {
  BUILT_IN_SCHEMES,
  DEFAULT_SCHEME_ID,
  isBuiltInScheme,
} from 'offlane-core/shared/launcher/schemeBuiltIns';

const css = readFileSync(
  path.resolve(__dirname, '../../../renderer/launcher/launcher.css'),
  'utf8',
);

/** The launcher's own scheme, and a copy of it to spoil. */
const [own] = BUILT_IN_SCHEMES;
const body = (): SchemeBody =>
  JSON.parse(
    JSON.stringify({ name: 'Mine', light: own.light, dark: own.dark }),
  ) as SchemeBody;

/** A colour as the launcher's CSS writes one, as a scheme writes it; null
 *  for one the CSS takes from elsewhere. */
function cssColour(value: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  const parts = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(value);
  if (!parts) return null;
  const [, r, g, b, a = '1'] = parts;
  return hexOf({ r: Number(r), g: Number(g), b: Number(b), a: Number(a) });
}

/** Each colour token a block of the launcher's CSS sets, by name. A row's
 *  picture, its tile and the white glyph on it, is left out: it is the same
 *  in every scheme, as an app's icon is, so no scheme sets it. */
const colourTokens = (block: string) =>
  new Map(
    [...block.matchAll(/--color-launcher-([a-z-]+):\s*([^;]+);/g)]
      .filter(([, name]) => name !== 'glyph' && !name.startsWith('tile-'))
      .map(([, name, value]) => [name, value.trim()]),
  );

describe('a scheme’s tokens', () => {
  const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@utility'));

  test('are the launcher’s colour tokens, every one and no other', () => {
    // A token made from another, as the hover tint is from the selected
    // row's fill, follows the scheme through that one and isn't a scheme's.
    const own = [...colourTokens(theme)]
      .filter(([, value]) => !value.includes('var(--color-launcher-'))
      .map(([name]) => name);
    assert.deepEqual(own.sort(), [...SCHEME_TOKENS].sort());
  });

  test('make the hover tint from the selected row’s fill, at half', () => {
    const hover = colourTokens(theme).get('hover');
    assert.equal(
      hover?.replace(/\s+/g, ' '),
      'color-mix( in srgb, var(--color-launcher-active) 50%, transparent )',
    );
    // Not written again anywhere, so nothing freezes it at one scheme.
    assert.equal(css.match(/--color-launcher-hover:/g)?.length, 1);
  });

  test('the launcher’s own dark set is its CSS, colour for colour', () => {
    let literal = 0;
    for (const [name, value] of colourTokens(theme)) {
      const colour = cssColour(value);
      if (colour === null) continue;
      literal += 1;
      assert.equal(own.dark[name as keyof typeof own.dark], colour, name);
    }
    // The whites and greys are written out there; the rest are Tailwind's.
    assert.equal(literal, 12);
  });

  test('Increase Contrast strengthens what the CSS strengthens, as far', () => {
    const more = css.slice(
      css.indexOf('@media (prefers-contrast: more)'),
      css.indexOf('@media (prefers-reduced-motion'),
    );
    const stronger = moreContrast(own.dark);
    const strengthened = colourTokens(more);
    for (const token of SCHEME_TOKENS) {
      const value = strengthened.get(token);
      assert.equal(
        stronger[token],
        value === undefined ? own.dark[token] : cssColour(value),
        token,
      );
    }
    // Never weaker than it was.
    const solid = { ...own.dark, soft: '#ffffff' };
    assert.equal(moreContrast(solid).soft, '#ffffff');
  });

  test('there are six schemes of Offlane’s own, each readable in both sets', () => {
    assert.equal(BUILT_IN_SCHEMES.length, 6);
    assert.equal(own.id, DEFAULT_SCHEME_ID);
    assert.equal(new Set(BUILT_IN_SCHEMES.map(({ id }) => id)).size, 6);
    assert.equal(new Set(BUILT_IN_SCHEMES.map(({ name }) => name)).size, 6);
    for (const scheme of BUILT_IN_SCHEMES) {
      assert.ok(isBuiltInScheme(scheme.id));
      assert.deepEqual(schemeBodyOf(scheme), {
        name: scheme.name,
        light: scheme.light,
        dark: scheme.dark,
      });
      assert.deepEqual(schemeProblems(scheme), [], scheme.name);
    }
    assert.ok(!isBuiltInScheme('custom-1'));
  });
});

describe('a scheme as given', () => {
  test('is its name and both sets, with colours in lower case', () => {
    const given = body();
    given.name = '  Mine  ';
    given.dark.ink = '#FFFFFF';
    const read = schemeBodyOf({ ...given, id: 'x', more: 1 });
    assert.equal(read.name, 'Mine');
    assert.equal(read.dark.ink, '#ffffff');
    assert.deepEqual(Object.keys(read), ['name', 'light', 'dark']);
  });

  test('is refused without a name, or with one too long or on two lines', () => {
    for (const name of [undefined, 7, '', '   ']) {
      assert.throws(() => schemeBodyOf({ ...body(), name }), /needs a name/);
    }
    for (const name of ['x'.repeat(MAX_SCHEME_NAME + 1), 'a\nb', 'a b']) {
      assert.throws(() => schemeBodyOf({ ...body(), name }), /at most 40/);
    }
    assert.equal(
      schemeBodyOf({ ...body(), name: 'x'.repeat(MAX_SCHEME_NAME) }).name
        .length,
      MAX_SCHEME_NAME,
    );
  });

  test('is refused when it isn’t a scheme at all', () => {
    for (const raw of [null, undefined, 'scheme', 4, [], [body()]]) {
      assert.throws(() => schemeBodyOf(raw), /isn’t a colour scheme/);
    }
    assert.throws(
      () => schemeBodyOf({ name: 'Mine', dark: own.dark }),
      /no light colours/,
    );
    assert.throws(
      () => schemeBodyOf({ name: 'Mine', light: own.light, dark: [] }),
      /no dark colours/,
    );
  });

  test('is refused with a colour missing, extra or not a colour', () => {
    const missing = body();
    delete (missing.dark as Partial<typeof missing.dark>).ink;
    assert.throws(() => schemeBodyOf(missing), /Dark: .*missing “ink”/);

    const extra = body();
    (extra.light as Record<string, string>)['background-image'] = '#ffffff';
    assert.throws(() => schemeBodyOf(extra), /Light: .*doesn’t have/);

    for (const colour of [
      'red',
      '#fff',
      '#12345',
      '#1234567',
      'rgb(0 0 0)',
      '#gggggg',
      '#ffffff;}',
      'url(x)',
      'var(--x)',
      '',
      7,
      null,
    ]) {
      const bad = body();
      (bad.dark as Record<string, unknown>).soft = colour;
      assert.throws(() => schemeBodyOf(bad), /Dark: /, String(colour));
    }
  });

  test('a set inherited from elsewhere counts for nothing', () => {
    const inherited = Object.create(own.dark) as unknown;
    assert.throws(() => schemeColoursOf(inherited, 'dark'), /missing/);
  });
});

describe('contrast', () => {
  test('is WCAG’s, from 1 to 21', () => {
    const black = rgbaOf('#000000');
    const white = rgbaOf('#ffffff');
    assert.equal(contrast(white, black), 21);
    assert.equal(contrast(black, black), 1);
    // The grey that just passes on white, and the one that just doesn't.
    assert.ok(contrast(rgbaOf('#767676'), white) >= TEXT_CONTRAST);
    assert.ok(contrast(rgbaOf('#777777'), white) < TEXT_CONTRAST);
  });

  test('see-through text is judged as it is drawn, on its ground', () => {
    const white = rgbaOf('#ffffff');
    const ground = rgbaOf('#000000');
    assert.ok(contrast(rgbaOf('#ffffff80'), ground) < contrast(white, ground));
    assert.equal(contrast(rgbaOf('#ffffff00'), ground), 1);
    assert.equal(withAlpha('#ffffff', 0.5), '#ffffff80');
    assert.equal(withAlpha('#ffffff80', 1), '#ffffff');
  });

  test('a scheme whose text falls below 4.5:1 is refused, saying which', () => {
    const dim = body();
    dim.dark.soft = '#ffffff40';
    const problems = schemeProblems(dim);
    assert.ok(problems.length > 0);
    for (const problem of problems) {
      assert.equal(problem.mode, 'dark');
      assert.equal(problem.token, 'soft');
      assert.equal(problem.least, TEXT_CONTRAST);
      assert.ok(problem.ratio < TEXT_CONTRAST);
    }
    assert.throws(
      () => readableScheme(dim),
      /^Error: Dark: Subtitles on the panel have a contrast of \d\.\d:1\. They need at least 4\.5:1\.$/,
    );
    // The same scheme, well formed, is still read where contrast isn't
    // asked about.
    assert.equal(schemeBodyOf(dim).dark.soft, '#ffffff40');
  });

  test('a contrast just short of 4.5 is never said to be 4.5', () => {
    // Opaque grounds, so the numbers are the colours' own.
    const set = { ...own.light, tint: '#ffffff', ink: '#777777' };
    const [problem] = contrastProblems(set, 'light');
    assert.equal(problem.token, 'ink');
    assert.ok(problem.ratio > 4.45 && problem.ratio < 4.5);
    assert.match(problem.message, /contrast of 4\.4:1/);
  });

  test('text is judged on every ground it is drawn on', () => {
    // Readable on the panel, lost on a selected row made nearly as light.
    const set = { ...own.dark, active: '#ffffffd0' };
    const problems = contrastProblems(set, 'dark');
    assert.ok(problems.some((one) => /selected row/.test(one.message)));
    assert.ok(problems.every((one) => !/on the panel/.test(one.message)));
    // And in the actions menu.
    const menu = contrastProblems({ ...own.dark, menu: '#f0f0f0' }, 'dark');
    assert.ok(menu.some((one) => /actions menu/.test(one.message)));
  });

  test('each set is judged on its own', () => {
    const dim = body();
    dim.light.error = '#ffd0d0';
    const problems = schemeProblems(dim);
    assert.deepEqual([...new Set(problems.map((one) => one.mode))], ['light']);
    assert.throws(() => readableScheme(dim), /^Error: Light: Errors/);
  });

  test('a placeholder may be fainter than text, but not than 3:1', () => {
    assert.deepEqual(contrastProblems(own.dark, 'dark'), []);
    const faint = contrastProblems({ ...own.dark, faint: '#ffffff30' }, 'dark');
    assert.equal(faint.length, 1);
    assert.equal(faint[0].least, 3);
  });
});

describe('a scheme as CSS', () => {
  test('sets every colour token, and Increase Contrast’s', () => {
    const text = schemeCss(own.light, 'light');
    for (const token of SCHEME_TOKENS) {
      assert.ok(
        text.includes(`--color-launcher-${token}:${own.light[token]};`),
        token,
      );
    }
    assert.match(
      text,
      /^html:root\{[^{}]+\}@media \(prefers-contrast: more\)\{html:root\{[^{}]+\}\}$/,
    );
  });

  test('is never made from what isn’t a whole set of colours', () => {
    const bad = { ...own.dark, ink: '#fff;} body{display:none' };
    assert.throws(() => schemeCss(bad, 'dark'));
    assert.throws(() => schemeCss({} as typeof own.dark, 'dark'));
  });
});

describe('a scheme’s file', () => {
  test('holds the scheme, and gives it back', () => {
    const text = schemeFileText({ ...body(), name: 'Mine' });
    assert.deepEqual(schemeFromFileText(text), body());
    assert.ok(text.endsWith('}\n'));
    // No id goes out: it is given afresh where the scheme comes in.
    assert.ok(!('id' in (JSON.parse(schemeFileText(own)) as object)));
  });

  test('is named for its scheme, as far as a file’s name can be', () => {
    assert.equal(schemeFileName('Sand'), 'Sand.json');
    assert.equal(schemeFileName('../../etc/passwd'), 'etcpasswd.json');
    assert.equal(schemeFileName('a/b:c'), 'abc.json');
    assert.equal(schemeFileName('///'), 'Colour Scheme.json');
    assert.equal(schemeFileName('Été 2'), 'Été 2.json');
  });

  test('is refused when it isn’t one', () => {
    const whole = JSON.parse(schemeFileText(body())) as Record<string, unknown>;
    const file = (change: Record<string, unknown>) =>
      JSON.stringify({ ...whole, ...change });
    for (const text of [
      '',
      'not json',
      '[]',
      'null',
      '{}',
      JSON.stringify(body()),
      file({ kind: 'something-else' }),
    ]) {
      assert.throws(() => schemeFromFileText(text), /isn’t a colour scheme/);
    }
    assert.throws(
      () => schemeFromFileText(file({ version: 2 })),
      /needs a newer Offlane/,
    );
    assert.throws(() => schemeFromFileText(file({ name: '' })), /needs a name/);
    assert.throws(
      () => schemeFromFileText(file({ dark: { ...own.dark, ink: 'white' } })),
      /Dark: “ink” isn’t a colour/,
    );
    for (const big of ['x'.repeat(MAX_SCHEME_TEXT + 1), 7, null, undefined]) {
      assert.throws(() => schemeFromFileText(big), /too large/);
    }
  });

  test('is refused when its text couldn’t be read', () => {
    const dim = body();
    dim.dark.ink = '#333333';
    assert.throws(
      () => schemeFromFileText(schemeFileText(dim)),
      /Dark: Names .* need at least 4\.5:1/,
    );
  });
});

describe('a scheme’s link', () => {
  test('holds the scheme, and gives it back', () => {
    for (const scheme of BUILT_IN_SCHEMES) {
      const link = schemeLink(scheme);
      assert.match(link, /^offlane:\/\/scheme\/[A-Za-z0-9_-]+$/);
      assert.ok(link.length < 4096);
      assert.deepEqual(schemeFromLink(link), schemeBodyOf(scheme));
    }
    const named = { ...body(), name: 'Été – 夏' };
    assert.equal(schemeFromLink(schemeLink(named)).name, 'Été – 夏');
  });

  test('is told from any other text by what it is made of', () => {
    const link = schemeLink(own);
    assert.equal(
      schemeLinkPayload(link),
      link.slice('offlane://scheme/'.length),
    );
    assert.ok(schemeLinkPayload(link.replace('offlane', 'OFFLANE')));
    for (const raw of [
      'offlane://scheme/',
      'offlane://scheme',
      'offlane://scheme/a b',
      'offlane://scheme/abc/def',
      'offlane://scheme/abc?x=1',
      'offlane://scheme/abc=',
      'offlane://schemes/abc',
      'https://scheme/abc',
      `offlane://scheme/${'a'.repeat(MAX_SCHEME_TEXT * 2)}`,
      7,
      null,
    ]) {
      assert.equal(schemeLinkPayload(raw), null, String(raw).slice(0, 40));
    }
  });

  test('is refused when what it packs is no readable scheme', () => {
    const pack = (text: string) =>
      `offlane://scheme/${Buffer.from(text).toString('base64url')}`;
    assert.throws(() => schemeFromLink('offlane://history'), /This link isn’t/);
    assert.throws(() => schemeFromLink(pack('not json')), /This link isn’t/);
    assert.throws(() => schemeFromLink(pack('{}')), /This link isn’t/);
    // Bytes that aren't text.
    assert.throws(
      () => schemeFromLink('offlane://scheme/_w'),
      /This link isn’t/,
    );
    const dim = body();
    dim.light.soft = '#f0f0f0';
    assert.throws(
      () => schemeFromLink(schemeLink(dim)),
      /Light: Subtitles .* need at least 4\.5:1/,
    );
    assert.throws(
      () =>
        schemeFromLink(
          pack(schemeFileText(body()).replace('"version": 1', '"version": 9')),
        ),
      /needs a newer Offlane/,
    );
  });
});
