// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher set to Dark while macOS is light: its glass is lighter then,
// so main says so, and the launcher's CSS draws the tint stronger by its
// own token, at which grey text on it can be read again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  contrast,
  over,
  rgbaOf,
  TEXT_CONTRAST,
  withAlpha,
} from 'offlane-core/shared/launcher/scheme';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  schemeInUse,
  type SchemeState,
} from 'offlane-core/shared/launcher/schemeList';
import { overLightDesk } from '../../../shared/launcher/darkGlass';

const css = readFileSync(
  path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
  'utf8',
);

/** The token's value, as launcher.css has it. */
const token = /^\s*--launcher-light-desk-tint:\s*([^;]+);/m.exec(css)?.[1];
const strength = Number(token);

const [own] = BUILT_IN_SCHEMES;

/** What the dark glass lets through with macOS light, under the tint:
 *  worked back from the panel measured at #5c5c5b under the launcher's
 *  own tint, rgb(12 12 12 / 0.6). */
const LIGHT_DESK = rgbaOf('#d4d4d4');
/** And with macOS dark, from the panel measured at #3c3c3a. */
const DARK_DESK = rgbaOf('#848484');

/** A set's tint as the CSS draws it over a light Mac: at least the
 *  token's strength. */
const drawnTint = (tint: string) =>
  withAlpha(tint, Math.max(rgbaOf(tint).a, strength));

/** Grey text's contrast on the panel, the selected row and the footer's
 *  bar, under this tint, over this desk. */
function greyText(
  colours: typeof own.dark,
  tint: string,
  desk: ReturnType<typeof rgbaOf>,
): number[] {
  const panel = over(rgbaOf(tint), desk);
  return [
    panel,
    over(rgbaOf(colours.active), panel),
    over(rgbaOf(colours.bar), panel),
  ].map((ground) => contrast(rgbaOf(colours.soft), ground));
}

describe('the light Mac’s tint, in the launcher’s CSS', () => {
  test('is a named launcher token, as strong as Increase Contrast’s', () => {
    assert.equal(token, '0.85');
    // The tint Increase Contrast gives the panel.
    assert.match(
      css,
      /prefers-contrast: more\)[\s\S]*?--color-launcher-tint: rgb\(12 12 12 \/ 0\.85\)/,
    );
  });

  test('draws the panel by it while main says so, and never a clear window', () => {
    assert.match(
      css,
      /:root\[data-launcher-light-desk\]:not\(\[data-launcher-clear\]\) \{\s*background-color: rgb\(\s*from var\(--color-launcher-tint\) r g b \/\s*max\(alpha, var\(--launcher-light-desk-tint\)\)\s*\);\s*\}/,
    );
  });

  test('the measures are what the model gives', () => {
    // The panel as measured, and grey text on it at 3.6:1.
    const light = over(rgbaOf(own.dark.tint), LIGHT_DESK);
    const dark = over(rgbaOf(own.dark.tint), DARK_DESK);
    assert.ok(Math.abs(light.r - 0x5c) < 1);
    assert.ok(Math.abs(dark.r - 0x3c) < 1);
    assert.equal(
      greyText(own.dark, own.dark.tint, LIGHT_DESK)[0].toFixed(1),
      '3.6',
    );
  });

  test('brings grey text to 4.5:1: the launcher’s own everywhere, every set on the panel', () => {
    const tint = drawnTint(own.dark.tint);
    for (const ratio of greyText(own.dark, tint, LIGHT_DESK)) {
      assert.ok(ratio >= TEXT_CONTRAST, `${ratio}:1`);
    }
    for (const scheme of BUILT_IN_SCHEMES) {
      const tint = drawnTint(scheme.dark.tint);
      const [panel] = greyText(scheme.dark, tint, LIGHT_DESK);
      assert.ok(panel >= TEXT_CONTRAST, `${scheme.name}: ${panel}:1`);
    }
  });

  test('leaves every dark set easier to read than on a dark Mac', () => {
    // The glass measured with macOS dark, under each set's own tint.
    for (const scheme of BUILT_IN_SCHEMES) {
      const light = greyText(
        scheme.dark,
        drawnTint(scheme.dark.tint),
        LIGHT_DESK,
      );
      const dark = greyText(scheme.dark, scheme.dark.tint, DARK_DESK);
      light.forEach((ratio, ground) =>
        assert.ok(ratio > dark[ground], `${scheme.name}, ground ${ground}`),
      );
    }
  });
});

describe('main says a set is over a light Mac', () => {
  test('where it is dark and macOS is light, the launcher’s own colours too', () => {
    assert.deepEqual(
      overLightDesk(schemeInUse(DEFAULT_SCHEME_STATE, false), false),
      { mode: 'dark', colours: null, lightDesk: true },
    );
    const midnight: SchemeState = {
      ...DEFAULT_SCHEME_STATE,
      chosen: 'midnight',
    };
    const inUse = schemeInUse(midnight, false);
    assert.deepEqual(overLightDesk(inUse, false), {
      ...inUse,
      lightDesk: true,
    });
  });

  test('never with macOS dark, nor for a light set', () => {
    const dark = schemeInUse(DEFAULT_SCHEME_STATE, true);
    assert.equal(overLightDesk(dark, true), dark);
    const light: SchemeState = { ...DEFAULT_SCHEME_STATE, appearance: 'light' };
    for (const systemDark of [false, true]) {
      const inUse = schemeInUse(light, systemDark);
      assert.equal(overLightDesk(inUse, systemDark), inUse);
    }
  });
});
