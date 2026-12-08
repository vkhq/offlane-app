// The colour schemes as main has them from the core: what it takes of the
// core's answers, what the launcher is drawn by, and how the schemes the
// app kept itself are moved into the core.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { rgbaOf, type SchemeBody } from 'offlane-core/shared/launcher/scheme';
import {
  BUILT_IN_SCHEMES,
  DEFAULT_SCHEME_ID,
} from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  MAX_CUSTOM_SCHEMES,
  modeOf,
  schemeInUse,
  type SchemeState,
  schemesView,
  type SchemesView,
  withAdded,
  withAppearance,
  withChosen,
} from 'offlane-core/shared/launcher/schemeList';
import {
  FIRST_VIEW,
  sameScheme,
  schemeSavedOf,
  schemesToMove,
  schemesViewOf,
  stateOfView,
  switchAfterMove,
} from '../../../shared/launcher/schemeList';

const [own, midnight, forest] = BUILT_IN_SCHEMES;
const mine = (name = 'Mine'): SchemeBody => ({
  name,
  light: midnight.light,
  dark: midnight.dark,
});
const withMine = () => withAdded(DEFAULT_SCHEME_STATE, mine(), 'custom-1');

/** A state of the app's old file, with these schemes of the person's. */
const kept = (
  names: string[],
  chosen = DEFAULT_SCHEME_ID,
  appearance: SchemeState['appearance'] = 'dark',
): SchemeState => ({
  chosen,
  appearance,
  custom: names.map((name, at) => ({ id: `custom-old${at}`, ...mine(name) })),
});

/** The core's list with these schemes of the person's. */
const core = (
  names: string[],
  chosen = DEFAULT_SCHEME_ID,
  appearance: SchemeState['appearance'] = 'dark',
): SchemesView =>
  schemesView({
    chosen,
    appearance,
    custom: names.map((name, at) => ({ id: `custom-new${at}`, ...mine(name) })),
  });

describe('what main takes of the core’s answers', () => {
  test('a list is taken as it is, and only what a list holds', () => {
    const view = schemesView(withChosen(withMine(), 'custom-1'));
    assert.deepEqual(schemesViewOf(view), view);
    const extra = {
      ...view,
      more: 1,
      schemes: view.schemes.map((one) => ({ ...one, more: 1 })),
    };
    assert.deepEqual(schemesViewOf(extra), view);
    assert.deepEqual(
      schemesViewOf(FIRST_VIEW),
      schemesView(DEFAULT_SCHEME_STATE),
    );
  });

  test('anything else is taken as nothing', () => {
    const view = schemesView(withMine());
    const [first, ...rest] = view.schemes;
    const spoilt: unknown[] = [
      null,
      'x',
      [],
      { ...view, schemes: 'x' },
      { ...view, appearance: 'sepia' },
      { ...view, chosen: 'custom-9' },
      { ...view, chosen: 7 },
      // A scheme twice, one called Offlane's own that isn't, or the other
      // way round, or one whose colours aren't colours.
      { ...view, schemes: [first, first, ...rest] },
      { ...view, schemes: [{ ...first, builtIn: false }, ...rest] },
      {
        ...view,
        schemes: [
          ...view.schemes.slice(0, -1),
          { ...view.schemes.at(-1), builtIn: true },
        ],
      },
      {
        ...view,
        schemes: [{ ...first, dark: { ...first.dark, ink: 'red' } }, ...rest],
      },
      { ...view, schemes: [{ ...first, id: '../x' }, ...rest] },
    ];
    for (const raw of spoilt) assert.equal(schemesViewOf(raw), null);
    const many = schemesView({
      ...DEFAULT_SCHEME_STATE,
      custom: Array.from({ length: MAX_CUSTOM_SCHEMES }, (_, at) => ({
        id: `custom-${at}`,
        ...mine(),
      })),
    });
    assert.ok(schemesViewOf(many));
    const tooMany = {
      ...many,
      schemes: [...many.schemes, { ...many.schemes.at(-1), id: 'custom-x' }],
    };
    assert.equal(schemesViewOf(tooMany), null);
  });

  test('a scheme saved is the list and an id in it', () => {
    const view = schemesView(withMine());
    assert.deepEqual(schemeSavedOf({ view, id: 'custom-1' }), {
      view,
      id: 'custom-1',
    });
    assert.equal(schemeSavedOf({ view, id: 'custom-2' }), null);
    assert.equal(schemeSavedOf({ view }), null);
    assert.equal(schemeSavedOf({ view: {}, id: 'custom-1' }), null);
    assert.equal(schemeSavedOf(view), null);
  });

  test('a list stands for the state it was made from', () => {
    const state = withAppearance(withChosen(withMine(), 'custom-1'), 'system');
    assert.deepEqual(stateOfView(schemesView(state)), state);
  });
});

describe('moving the app’s own schemes into the core', () => {
  test('a scheme is the same by its name and every colour', () => {
    assert.ok(sameScheme(mine(), mine()));
    assert.ok(
      sameScheme(mine(), {
        ...mine(),
        dark: { ...midnight.dark, ink: midnight.dark.ink.toUpperCase() },
      }),
    );
    assert.ok(!sameScheme(mine(), mine('Other')));
    assert.ok(
      !sameScheme(mine(), {
        ...mine(),
        light: { ...midnight.light, ink: '#000001' },
      }),
    );
  });

  test('each is given to the core, in the order it was kept', () => {
    assert.deepEqual(schemesToMove(kept(['One', 'Two']), core([])), [
      mine('One'),
      mine('Two'),
    ]);
    assert.deepEqual(schemesToMove(kept([]), core(['One'])), []);
  });

  test('one the core has already isn’t given again, nor one twice', () => {
    // As after a move cut short and tried again.
    assert.deepEqual(
      schemesToMove(kept(['One', 'Two', 'One']), core(['One'])),
      [mine('Two')],
    );
  });

  test('no more are given than the core has room for', () => {
    const full = core(
      Array.from({ length: MAX_CUSTOM_SCHEMES - 1 }, (_, at) => `Had ${at}`),
    );
    assert.deepEqual(schemesToMove(kept(['One', 'Two']), full), [mine('One')]);
    const fuller = core(
      Array.from({ length: MAX_CUSTOM_SCHEMES }, (_, at) => `Had ${at}`),
    );
    assert.deepEqual(schemesToMove(kept(['One']), fuller), []);
  });

  test('the scheme that was in use is put in use under its new id', () => {
    const old = kept(['One', 'Two'], 'custom-old1', 'system');
    const after = core(['One', 'Two']);
    assert.deepEqual(switchAfterMove(old, core([]), after), {
      id: 'custom-new1',
      appearance: 'system',
    });
  });

  test('one of Offlane’s own that was in use is put in use as it is', () => {
    assert.deepEqual(switchAfterMove(kept([], forest.id), core([]), core([])), {
      id: forest.id,
    });
    assert.deepEqual(
      switchAfterMove(kept([], DEFAULT_SCHEME_ID, 'light'), core([]), core([])),
      { appearance: 'light' },
    );
    assert.equal(switchAfterMove(kept(['One']), core([]), core(['One'])), null);
  });

  test('a choice the person made in the core since is left as it is', () => {
    const old = kept(['One'], 'custom-old0', 'light');
    assert.equal(
      switchAfterMove(old, core([], midnight.id), core(['One'], midnight.id)),
      null,
    );
    assert.equal(
      switchAfterMove(
        old,
        core([], DEFAULT_SCHEME_ID, 'system'),
        core(['One']),
      ),
      null,
    );
  });

  test('a scheme in use the core didn’t take leaves what is in use', () => {
    const old = kept(['One'], 'custom-old0');
    assert.equal(switchAfterMove(old, core([]), core([])), null);
    // One the old file named but didn't hold.
    assert.equal(
      switchAfterMove(kept([], 'custom-gone'), core([]), core([])),
      null,
    );
  });
});

describe('what the launcher is drawn by', () => {
  test('the set follows the appearance, and macOS only when asked to', () => {
    assert.equal(modeOf('dark', false), 'dark');
    assert.equal(modeOf('light', true), 'light');
    assert.equal(modeOf('system', true), 'dark');
    assert.equal(modeOf('system', false), 'light');
  });

  test('Offlane’s own dark set is left to the launcher’s CSS', () => {
    assert.equal(schemeInUse(DEFAULT_SCHEME_STATE, false).colours, null);
    const light = withAppearance(DEFAULT_SCHEME_STATE, 'light');
    assert.deepEqual(schemeInUse(light, true), {
      mode: 'light',
      colours: own.light,
    });
    const system = withAppearance(DEFAULT_SCHEME_STATE, 'system');
    assert.equal(schemeInUse(system, true).colours, null);
    assert.equal(schemeInUse(system, false).colours, own.light);
  });

  test('any other scheme is drawn by its set for the mode', () => {
    const state = withChosen(withMine(), 'custom-1');
    assert.deepEqual(schemeInUse(state, false), {
      mode: 'dark',
      colours: midnight.dark,
    });
    assert.deepEqual(schemeInUse(withAppearance(state, 'light'), false), {
      mode: 'light',
      colours: midnight.light,
    });
  });

  test('over glass of the other appearance, the tint is nearly solid', () => {
    const light = withAppearance(DEFAULT_SCHEME_STATE, 'light');
    const drawn = schemeInUse(light, false, 'dark');
    assert.equal(drawn.mode, 'light');
    assert.ok(drawn.colours);
    assert.ok(rgbaOf(drawn.colours.tint).a > 0.9);
    assert.deepEqual({ ...drawn.colours, tint: own.light.tint }, own.light);
    // Offlane's own dark set, over light glass, is drawn too: the CSS's
    // tint would let the light through.
    const dark = schemeInUse(DEFAULT_SCHEME_STATE, false, 'light');
    assert.ok(dark.colours);
    assert.ok(rgbaOf(dark.colours.tint).a > 0.9);
    // Matching glass changes nothing.
    assert.equal(schemeInUse(light, false, 'light').colours, own.light);
  });
});
