// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher set to Dark while macOS is light: its glass is lighter then,
// so its tint is made stronger, and grey text on it can be read again.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  contrast,
  over,
  rgbaOf,
  TEXT_CONTRAST,
} from 'offlane-core/shared/launcher/scheme';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  schemeInUse,
  type SchemeState,
} from 'offlane-core/shared/launcher/schemeList';
import {
  LIGHT_DESK_TINT,
  overLightDesk,
} from '../../../shared/launcher/darkGlass';

const [own, midnight] = BUILT_IN_SCHEMES;

/** What the dark glass lets through with macOS light, under the tint:
 *  worked back from the panel measured at #5c5c5b under the launcher's
 *  own tint, rgb(12 12 12 / 0.6). */
const LIGHT_DESK = rgbaOf('#d4d4d4');
/** And with macOS dark, from the panel measured at #3c3c3a. */
const DARK_DESK = rgbaOf('#848484');

const drawn = (state: SchemeState, systemDark: boolean) =>
  overLightDesk(schemeInUse(state, systemDark), state, systemDark);

/** Grey text's contrast on the panel, the selected row and the footer's
 *  bar, over this desk. */
function greyText(
  colours: typeof own.dark,
  desk: ReturnType<typeof rgbaOf>,
): number[] {
  const panel = over(rgbaOf(colours.tint), desk);
  return [
    panel,
    over(rgbaOf(colours.active), panel),
    over(rgbaOf(colours.bar), panel),
  ].map((ground) => contrast(rgbaOf(colours.soft), ground));
}

describe('a launcher set to Dark while macOS is light', () => {
  test('the measures are what the model gives', () => {
    // The panel as measured, and grey text on it at 3.6:1.
    const light = over(rgbaOf(own.dark.tint), LIGHT_DESK);
    const dark = over(rgbaOf(own.dark.tint), DARK_DESK);
    assert.ok(Math.abs(light.r - 0x5c) < 1);
    assert.ok(Math.abs(dark.r - 0x3c) < 1);
    assert.equal(greyText(own.dark, LIGHT_DESK)[0].toFixed(1), '3.6');
  });

  test('has its own colours drawn with a stronger tint', () => {
    const inUse = drawn(DEFAULT_SCHEME_STATE, false);
    assert.equal(inUse.mode, 'dark');
    assert.deepEqual(inUse.colours, {
      ...own.dark,
      tint: '#0c0c0cd9',
    });
    assert.equal(rgbaOf(inUse.colours!.tint).a.toFixed(2), '0.85');
  });

  test('grey text reaches 4.5:1 on the panel, the selected row and the bar', () => {
    const { colours } = drawn(DEFAULT_SCHEME_STATE, false);
    for (const ratio of greyText(colours!, LIGHT_DESK)) {
      assert.ok(ratio >= TEXT_CONTRAST, `${ratio.toFixed(2)}:1`);
    }
  });

  test('a chosen scheme’s dark set has its tint made stronger too', () => {
    const state: SchemeState = { ...DEFAULT_SCHEME_STATE, chosen: 'midnight' };
    const { colours } = drawn(state, false);
    assert.deepEqual(colours, {
      ...midnight.dark,
      tint: '#0a1022d9',
    });
  });

  test('a tint already as strong is left as it is', () => {
    const strong = {
      ...midnight,
      id: 'custom-strong',
      name: 'Strong',
      dark: { ...midnight.dark, tint: '#000000f0' },
    };
    const state: SchemeState = {
      ...DEFAULT_SCHEME_STATE,
      chosen: strong.id,
      custom: [strong],
    };
    const inUse = schemeInUse(state, false);
    assert.equal(overLightDesk(inUse, state, false), inUse);
  });
});

describe('everywhere else', () => {
  test('macOS dark: the launcher’s own colours, as its CSS has them', () => {
    assert.deepEqual(drawn(DEFAULT_SCHEME_STATE, true), {
      mode: 'dark',
      colours: null,
    });
  });

  test('a light set is left as it is, whatever macOS is', () => {
    const light: SchemeState = { ...DEFAULT_SCHEME_STATE, appearance: 'light' };
    for (const systemDark of [false, true]) {
      const inUse = schemeInUse(light, systemDark);
      assert.equal(overLightDesk(inUse, light, systemDark), inUse);
    }
  });

  test('a dark set on light glass keeps the core’s nearly solid tint', () => {
    // The glass was made light, and the set changed to Dark since.
    const inUse = schemeInUse(DEFAULT_SCHEME_STATE, false, 'light');
    assert.ok(rgbaOf(inUse.colours!.tint).a > LIGHT_DESK_TINT);
    assert.equal(overLightDesk(inUse, DEFAULT_SCHEME_STATE, false), inUse);
  });
});
