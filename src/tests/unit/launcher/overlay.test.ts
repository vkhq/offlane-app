// SPDX-License-Identifier: GPL-3.0-or-later
// The overlay: what one may hold, where it goes, and which windows show
// while the service asks for them, with fake windows and a fake clock; and
// the grid, which takes the keys and drags and passes them on; the lock,
// over every display, pressed only on its Unlock button; the snap
// preview, as the core asks for it at each edge and corner; and the
// characters a typed name finds, in a list under the caret.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { type GridInput, cellAt } from 'offlane-core/shared/windows/grid';
import { LOCK_UNLOCK_ID as CORE_UNLOCK_ID } from 'offlane-core/shared/launcher/overlay';
import {
  MAX_CYCLER_WINDOWS,
  cyclerView,
} from 'offlane-core/shared/tweaks/windowCycler';
import { cyclerShotKey } from 'offlane-core/shared/windows/windowList';
import {
  SNAP_OVERLAY_ID,
  snapFrame,
  snapZoneAt,
} from 'offlane-core/shared/tweaks/edgeSnap';
import type { Display } from 'offlane-core/shared/windows/layout';
import {
  WIPE_LOCK_MS,
  wipeLockOverlay,
} from 'offlane-core/shared/launcher/wipeLock';
import {
  NAMES_LIST,
  NAMES_OVERLAY_ID,
  type NamesOpen,
  inFrame,
  namesOverlay,
  namesPlace,
  namesRowOf,
} from 'offlane-core/shared/launcher/characters/typing';

import {
  Overlays,
  type OverlayWindow,
} from '../../../main/launcher/screen/overlay';
import {
  HUD_HEIGHT,
  HUD_WIDTH,
  LIST_PAD,
  LIST_ROW,
  LIST_ROWS,
  LIST_WIDTH,
  LOCK_UNLOCK_ID,
  PICK_PAD,
  PICK_ROW,
  MAX_ITEMS,
  MAX_OVERLAYS,
  STRIP_ACROSS,
  STRIP_CELL_HEIGHT,
  STRIP_CELL_WIDTH,
  STRIP_PAD,
  STRIP_ROWS,
  type OverlayKind,
  type OverlayRect,
  type OverlayView,
  overlayAnchor,
  gridCoverLabel,
  gridKeyOf,
  isPickList,
  listRowLabel,
  lockLeft,
  lockLeftLabel,
  overlayBounds,
  overlayIdOf,
  overlayInput,
  overlayKind,
  overlayOf,
  overlayPress,
  overlaySize,
} from '../../../shared/launcher/overlay';

const hud = (given: Partial<OverlayView> = {}): OverlayView => ({
  type: 'overlay',
  id: 'sound',
  place: { at: 'bottom' },
  content: { kind: 'hud', title: 'Microphones Muted' },
  clickThrough: true,
  ...given,
});

const list = (count = 3, given: Partial<OverlayView> = {}): OverlayView => ({
  type: 'overlay',
  id: 'windows',
  place: { at: 'centre' },
  content: {
    kind: 'list',
    items: Array.from({ length: count }, (_, i) => ({
      id: `w${i}`,
      title: `Window ${i}`,
    })),
    selectedId: 'w0',
  },
  clickThrough: false,
  ...given,
});

const outline = (frame: OverlayRect): OverlayView => ({
  type: 'overlay',
  id: 'snap',
  place: { frame },
  content: { kind: 'frame' },
  clickThrough: true,
});

/** A grid over a display beside the main one, two cells covered. */
const grid = (given: Partial<OverlayView> = {}): OverlayView => ({
  type: 'overlay',
  id: 'window-grid',
  place: { frame: { x: 1440, y: 25, width: 1200, height: 800 } },
  content: {
    kind: 'grid',
    columns: 6,
    rows: 4,
    selected: { column: 1, row: 2, columns: 2, rows: 1 },
    title: 'Drag across the cells.',
  },
  clickThrough: false,
  ...given,
});

/** The keyboard locked until a time, as the core asks for it. */
const lock = (given: Partial<OverlayView> = {}): OverlayView => ({
  type: 'overlay',
  id: 'wipe-down-lock',
  place: { at: 'centre' },
  content: {
    kind: 'lock',
    title: 'Keyboard Locked',
    detail:
      'Wipe it clean. It unlocks by itself in 2 minutes, or click Unlock.',
    until: 1_800_000_120_000,
  },
  clickThrough: false,
  ...given,
});

/** Two displays, whole: the one with the pointer, and one beside it. */
const displays: OverlayRect[] = [
  { x: 0, y: 0, width: 1440, height: 900 },
  { x: 1440, y: 0, width: 1920, height: 1080 },
];

/** A display's work area: below the menu bar, above the Dock. */
const area: OverlayRect = { x: 0, y: 25, width: 1440, height: 800 };
const pointer = { x: 700, y: 400 };

describe('an overlay the service asks for', () => {
  test('is taken as it is when every part is right', () => {
    assert.deepEqual(overlayOf(hud()), hud());
    assert.deepEqual(overlayOf(list()), list());
    const snap = outline({ x: 10, y: 30, width: 700, height: 780 });
    assert.deepEqual(overlayOf(snap), snap);
    assert.deepEqual(
      overlayOf(
        hud({
          content: {
            kind: 'hud',
            title: 'Hold to Quit',
            detail: 'Keep holding ⌘Q',
            tone: 'warning',
            progress: 40,
          },
          ms: 1500,
        }),
      ),
      hud({
        content: {
          kind: 'hud',
          title: 'Hold to Quit',
          detail: 'Keep holding ⌘Q',
          tone: 'warning',
          progress: 40,
        },
        ms: 1500,
      }),
    );
  });

  test('keeps nothing that isn’t an overlay’s', () => {
    const taken = overlayOf({
      ...hud(),
      path: '/Users/a/secret.txt',
      content: { kind: 'hud', title: 'Done', html: '<b>x</b>' },
      place: { at: 'top', frame: undefined, extra: 1 },
    });
    assert.deepEqual(taken, {
      type: 'overlay',
      id: 'sound',
      place: { at: 'top' },
      content: { kind: 'hud', title: 'Done' },
      clickThrough: true,
    });
  });

  test('is refused when it isn’t one', () => {
    const refused: unknown[] = [
      null,
      'overlay',
      [],
      { ...hud(), type: 'list' },
      { ...hud(), id: '' },
      { ...hud(), id: 'x'.repeat(65) },
      { ...hud(), id: 7 },
      { ...hud(), clickThrough: 'yes' },
      { ...hud(), clickThrough: undefined },
      { ...hud(), place: { at: 'left' } },
      { ...hud(), place: null },
      { ...hud(), content: { kind: 'web', url: 'https://example.com' } },
      { ...hud(), content: { kind: 'hud', title: '' } },
      { ...hud(), content: { kind: 'hud', title: 'x'.repeat(201) } },
      { ...hud(), content: { kind: 'hud', title: 'A', detail: 4 } },
      { ...hud(), content: { kind: 'hud', title: 'A', tone: 'loud' } },
      { ...hud(), content: { kind: 'hud', title: 'A', progress: Number.NaN } },
      { ...hud(), ms: '1000' },
      { ...hud(), ms: Number.POSITIVE_INFINITY },
    ];
    for (const data of refused) {
      assert.equal(overlayOf(data), null, JSON.stringify(data));
    }
  });

  test('has a frame only of numbers, within bounds', () => {
    const frame = { x: 0, y: 0, width: 100, height: 100 };
    for (const bad of [
      { ...frame, x: '0' },
      { ...frame, y: Number.NaN },
      { ...frame, width: 0 },
      { ...frame, height: -5 },
      { ...frame, width: 20_000 },
      { ...frame, x: 1e9 },
      { x: 0, y: 0, width: 100 },
    ]) {
      assert.equal(overlayOf({ ...hud(), place: { frame: bad } }), null);
    }
    // Parts of a point are rounded to whole ones.
    assert.deepEqual(
      overlayOf(outline({ x: 0.4, y: 10.6, width: 99.5, height: 50.2 }))?.place,
      { frame: { x: 0, y: 11, width: 100, height: 50 } },
    );
  });

  test('is an outline only of a frame', () => {
    assert.equal(
      overlayOf({ ...hud(), content: { kind: 'frame' }, place: { at: 'top' } }),
      null,
    );
  });

  test('lists rows with ids of their own, and selects one it lists', () => {
    const rows = (items: unknown, selectedId?: unknown) =>
      overlayOf({ ...list(), content: { kind: 'list', items, selectedId } });
    assert.equal(rows([]), null);
    assert.equal(rows('rows'), null);
    assert.equal(
      rows([
        { id: 'a', title: 'A' },
        { id: 'a', title: 'B' },
      ]),
      null,
    );
    assert.equal(rows([{ id: 'a' }]), null);
    assert.equal(rows([{ id: 'a', title: 'A', detail: {} }]), null);
    assert.equal(rows([{ id: 'a', title: 'A' }], 'b'), null);
    assert.equal(
      rows(
        Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({
          id: `i${i}`,
          title: 'A',
        })),
      ),
      null,
    );
    assert.deepEqual(
      rows([{ id: 'a', title: 'A', detail: 'Safari', path: '/x' }])?.content,
      { kind: 'list', items: [{ id: 'a', title: 'A', detail: 'Safari' }] },
    );
  });

  test('has its progress and its time kept within bounds', () => {
    const progress = (value: number) => {
      const taken = overlayOf(
        hud({ content: { kind: 'hud', title: 'A', progress: value } }),
      );
      return taken?.content.kind === 'hud' ? taken.content.progress : null;
    };
    assert.equal(progress(-4), 0);
    assert.equal(progress(250), 100);
    assert.equal(overlayOf(hud({ ms: 1 }))?.ms, 300);
    assert.equal(overlayOf(hud({ ms: 1e9 }))?.ms, 60_000);
    assert.equal(overlayOf(hud())?.ms, undefined);
  });

  test('has an id only if it is a short string', () => {
    assert.equal(overlayIdOf('snap'), 'snap');
    assert.equal(overlayIdOf(''), null);
    assert.equal(overlayIdOf(3), null);
    assert.equal(overlayIdOf('x'.repeat(65)), null);
  });
});

describe('where an overlay goes', () => {
  test('a note is as large as the pill, a list as its rows', () => {
    assert.deepEqual(overlaySize(hud().content), {
      width: HUD_WIDTH,
      height: HUD_HEIGHT,
    });
    assert.deepEqual(overlaySize(list(3).content), {
      width: LIST_WIDTH,
      height: 2 * LIST_PAD + 3 * LIST_ROW,
    });
    // More rows than fit scroll, so it grows no further.
    assert.deepEqual(overlaySize(list(30).content), {
      width: LIST_WIDTH,
      height: 2 * LIST_PAD + LIST_ROWS * LIST_ROW,
    });
    assert.equal(overlaySize({ kind: 'frame' }), null);
  });

  test('the list’s row is the launcher’s row', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    assert.match(css, new RegExp(`--spacing-launcher-row: ${LIST_ROW}px;`));
  });

  test('at a named place it is in the middle, across, of the work area', () => {
    const across = area.x + (area.width - HUD_WIDTH) / 2;
    assert.deepEqual(
      overlayBounds(hud({ place: { at: 'top' } }), pointer, area),
      {
        x: across,
        y: area.y + 24,
        width: HUD_WIDTH,
        height: HUD_HEIGHT,
      },
    );
    assert.deepEqual(overlayBounds(hud(), pointer, area), {
      x: across,
      y: area.y + area.height - 96 - HUD_HEIGHT,
      width: HUD_WIDTH,
      height: HUD_HEIGHT,
    });
    assert.deepEqual(
      overlayBounds(hud({ place: { at: 'centre' } }), pointer, area),
      {
        x: across,
        y: area.y + (area.height - HUD_HEIGHT) / 2,
        width: HUD_WIDTH,
        height: HUD_HEIGHT,
      },
    );
  });

  test('at the pointer it stays whole inside the work area', () => {
    const corner = { x: 1439, y: 824 };
    const at = overlayBounds(hud({ place: { at: 'pointer' } }), corner, area);
    assert.ok(at.x + at.width <= area.x + area.width);
    assert.ok(at.y + at.height <= area.y + area.height);
    assert.ok(at.x >= area.x && at.y >= area.y);
  });

  test('an outline is its frame, even over the menu bar', () => {
    const frame = { x: -20, y: 0, width: 800, height: 900 };
    assert.deepEqual(overlayBounds(outline(frame), pointer, area), frame);
  });

  test('a note with a frame is in its middle, kept on the display', () => {
    const frame = { x: 100, y: 100, width: 600, height: 400 };
    assert.deepEqual(overlayBounds(hud({ place: { frame } }), pointer, area), {
      x: 100 + (600 - HUD_WIDTH) / 2,
      y: 100 + (400 - HUD_HEIGHT) / 2,
      width: HUD_WIDTH,
      height: HUD_HEIGHT,
    });
    const off = { x: 1400, y: 900, width: 300, height: 100 };
    const kept = overlayBounds(hud({ place: { frame: off } }), pointer, area);
    assert.equal(kept.x, area.x + area.width - HUD_WIDTH);
    assert.equal(kept.y, area.y + area.height - HUD_HEIGHT);
  });

  test('a display smaller than it still shows its top left', () => {
    const small = { x: 50, y: 60, width: 100, height: 40 };
    const at = overlayBounds(hud({ place: { at: 'centre' } }), pointer, small);
    assert.equal(at.x, 50);
    assert.equal(at.y, 60);
  });

  test('it goes on the display its frame is on, else the pointer’s', () => {
    assert.deepEqual(overlayAnchor({ at: 'centre' }, pointer), pointer);
    assert.deepEqual(
      overlayAnchor(
        { frame: { x: 2000, y: 100, width: 400, height: 200 } },
        pointer,
      ),
      { x: 2200, y: 200 },
    );
  });

  test('only a note and a list are drawn on the material', () => {
    assert.equal(overlayKind(hud()), 'material');
    assert.equal(overlayKind(list()), 'material');
    assert.equal(
      overlayKind(outline({ x: 0, y: 0, width: 9, height: 9 })),
      'clear',
    );
    assert.equal(overlayKind(grid()), 'grid');
  });

  test('a grid covers its frame, even over the menu bar', () => {
    const frame = { x: 0, y: 0, width: 1440, height: 900 };
    assert.equal(overlaySize(grid().content), null);
    assert.deepEqual(
      overlayBounds(grid({ place: { frame } }), pointer, area),
      frame,
    );
  });
});

describe('a press on an overlay', () => {
  test('is of a row it lists, or of none', () => {
    assert.equal(overlayPress(list(), 'w1'), 'w1');
    assert.equal(overlayPress(list(), null), null);
    assert.equal(overlayPress(hud({ clickThrough: false }), null), null);
  });

  test('is refused where clicks go through, or of a row not shown', () => {
    assert.equal(
      overlayPress(list(3, { clickThrough: true }), 'w1'),
      undefined,
    );
    assert.equal(overlayPress(hud(), null), undefined);
    assert.equal(overlayPress(list(), 'w9'), undefined);
    assert.equal(overlayPress(list(), 4), undefined);
    assert.equal(overlayPress(list(), { id: 'w1' }), undefined);
    assert.equal(overlayPress(list(), undefined), undefined);
    assert.equal(overlayPress(hud({ clickThrough: false }), 'w1'), undefined);
  });
});

describe('a grid the service asks for', () => {
  test('is taken as it is when every part is right', () => {
    assert.deepEqual(overlayOf(grid()), grid());
    // Every cell covered is still a grid.
    const whole = grid({
      content: {
        kind: 'grid',
        columns: 12,
        rows: 2,
        selected: { column: 0, row: 0, columns: 12, rows: 2 },
        title: 'All of It',
      },
    });
    assert.deepEqual(overlayOf(whole), whole);
  });

  test('keeps nothing that isn’t a grid’s', () => {
    const view = grid();
    const extra = {
      ...view,
      content: {
        ...view.content,
        path: '/Users/a',
        selected: { column: 1, row: 2, columns: 2, rows: 1, app: 'x' },
      },
    };
    assert.deepEqual(overlayOf(extra), view);
  });

  test('is refused anywhere but over a frame, that takes the pointer and stays', () => {
    assert.equal(overlayOf(grid({ place: { at: 'centre' } })), null);
    assert.equal(overlayOf(grid({ clickThrough: true })), null);
    assert.equal(overlayOf(grid({ ms: 2000 })), null);
  });

  test('is refused with too few or too many columns or rows', () => {
    const sized = (columns: unknown, rows: unknown) =>
      overlayOf({
        ...grid(),
        content: {
          kind: 'grid',
          columns,
          rows,
          selected: { column: 0, row: 0, columns: 1, rows: 1 },
          title: 'Grid',
        },
      });
    assert.notEqual(sized(2, 12), null);
    assert.equal(sized(1, 4), null);
    assert.equal(sized(6, 13), null);
    assert.equal(sized(6.5, 4), null);
    assert.equal(sized('6', 4), null);
  });

  test('is refused when what it covers isn’t all on it, or is nothing', () => {
    const covering = (selected: unknown) =>
      overlayOf({ ...grid(), content: { ...grid().content, selected } });
    assert.equal(
      covering({ column: 5, row: 3, columns: 1, rows: 1 }) !== null,
      true,
    );
    assert.equal(covering({ column: 6, row: 0, columns: 1, rows: 1 }), null);
    assert.equal(covering({ column: 5, row: 0, columns: 2, rows: 1 }), null);
    assert.equal(covering({ column: 0, row: 3, columns: 1, rows: 2 }), null);
    assert.equal(covering({ column: 0, row: 0, columns: 0, rows: 1 }), null);
    assert.equal(covering({ column: -1, row: 0, columns: 1, rows: 1 }), null);
    assert.equal(covering({ column: 0.5, row: 0, columns: 1, rows: 1 }), null);
    assert.equal(covering(null), null);
  });

  test('is refused without a line to show', () => {
    const titled = (title: unknown) =>
      overlayOf({ ...grid(), content: { ...grid().content, title } });
    assert.equal(titled(''), null);
    assert.equal(titled('x'.repeat(201)), null);
    assert.equal(titled(undefined), null);
  });

  test('is never pressed: what is done on it is input', () => {
    assert.equal(overlayPress(grid(), null), undefined);
    assert.equal(overlayPress(grid(), 'w1'), undefined);
  });
});

describe('what is done on a grid', () => {
  test('an arrow, ↵ and Esc are the keys it takes', () => {
    assert.deepEqual(gridKeyOf('ArrowLeft', false), {
      key: 'left',
      shift: false,
    });
    assert.deepEqual(gridKeyOf('ArrowRight', true), {
      key: 'right',
      shift: true,
    });
    assert.deepEqual(gridKeyOf('ArrowUp', false), { key: 'up', shift: false });
    assert.deepEqual(gridKeyOf('ArrowDown', true), {
      key: 'down',
      shift: true,
    });
    assert.deepEqual(gridKeyOf('Enter', false), { key: 'enter' });
    // ⇧ is no part of ↵ or Esc.
    assert.deepEqual(gridKeyOf('Escape', true), { key: 'escape' });
  });

  test('any other key is left be', () => {
    for (const key of ['a', 'Tab', ' ', 'Shift', 'toString', 'constructor']) {
      assert.equal(gridKeyOf(key, false), null);
    }
  });

  test('a key is passed on as it is', () => {
    assert.deepEqual(overlayInput(grid(), { key: 'left', shift: true }), {
      key: 'left',
      shift: true,
    });
    assert.deepEqual(overlayInput(grid(), { key: 'enter' }), { key: 'enter' });
    assert.deepEqual(overlayInput(grid(), { key: 'escape' }), {
      key: 'escape',
    });
  });

  test('a drag’s point is put on the screen by where the grid is', () => {
    assert.deepEqual(overlayInput(grid(), { drag: 'start', x: 10, y: 20.4 }), {
      drag: 'start',
      x: 1450,
      y: 45,
    });
    // Past the grid's edge, as a captured drag may go, it is still taken.
    assert.deepEqual(overlayInput(grid(), { drag: 'move', x: -30, y: 900 }), {
      drag: 'move',
      x: 1410,
      y: 925,
    });
  });

  test('the cell the page reaches is the one the service finds', () => {
    // The page works out cells on its own grid, from its top left, to
    // tell only a drag that reaches another; the service, on the screen.
    const view = grid();
    const frame = { x: 1440, y: 25, width: 1200, height: 800 };
    const size = { columns: 6, rows: 4 };
    for (const [x, y] of [
      [0, 0],
      [199, 199],
      [200, 200],
      [1199, 799],
      [650, 410],
    ]) {
      const onScreen = overlayInput(view, { drag: 'move', x, y });
      assert.ok(onScreen && 'drag' in onScreen);
      assert.deepEqual(
        cellAt({ ...frame, x: 0, y: 0 }, size, { x, y }),
        cellAt(frame, size, onScreen),
      );
    }
  });

  test('what isn’t input, or is on what isn’t a grid, is refused', () => {
    assert.equal(overlayInput(grid(), null), null);
    assert.equal(overlayInput(grid(), { key: 'space' }), null);
    assert.equal(overlayInput(grid(), { key: 'left' }), null);
    assert.equal(overlayInput(grid(), { key: 'enter', shift: true }), null);
    assert.equal(overlayInput(grid(), { drag: 'hold', x: 1, y: 1 }), null);
    assert.equal(
      overlayInput(grid(), { drag: 'end', x: Infinity, y: 1 }),
      null,
    );
    assert.equal(overlayInput(grid(), { drag: 'end', x: 1e9, y: 1 }), null);
    assert.equal(
      overlayInput(grid(), { drag: 'end', x: 1, y: 1, path: '/' }),
      null,
    );
    assert.equal(overlayInput(list(), { key: 'enter' }), null);
    assert.equal(overlayInput(hud(), { key: 'escape' }), null);
  });

  test('what it covers is said in words', () => {
    assert.equal(
      gridCoverLabel({
        kind: 'grid',
        columns: 6,
        rows: 4,
        selected: { column: 1, row: 2, columns: 3, rows: 1 },
        title: 'Grid',
      }),
      'Columns 2 to 4 of 6, Row 3 of 4',
    );
    assert.equal(
      gridCoverLabel({
        kind: 'grid',
        columns: 2,
        rows: 12,
        selected: { column: 0, row: 0, columns: 1, rows: 12 },
        title: 'Grid',
      }),
      'Column 1 of 2, Rows 1 to 12 of 12',
    );
  });
});

/** A window that keeps what it is asked to do. */
function fakeWindow(pageId: number, kind: OverlayKind, lostKeys: () => void) {
  const did: string[] = [];
  const state = {
    pageId,
    kind,
    /** Another window takes the keys from it. */
    lostKeys,
    did,
    bounds: null as OverlayRect | null,
    clickThrough: null as boolean | null,
    told: undefined as OverlayView | null | undefined,
    visible: false,
    destroyed: false,
  };
  const window: OverlayWindow = {
    pageId,
    setBounds: (bounds) => {
      state.bounds = bounds;
    },
    setClickThrough: (on) => {
      state.clickThrough = on;
    },
    send: (view) => {
      state.told = view;
      did.push(view ? `send:${view.id}` : 'send:null');
    },
    show: () => {
      state.visible = true;
      did.push('show');
    },
    hide: () => {
      state.visible = false;
      did.push('hide');
    },
    destroy: () => {
      state.destroyed = true;
      did.push('destroy');
    },
  };
  return { window, state };
}

/** The overlays, with fake windows, one display and a clock by hand. */
function fakeOverlays(screens: OverlayRect[] = displays) {
  const made: ReturnType<typeof fakeWindow>['state'][] = [];
  const pressed: [string, string | null][] = [];
  const inputs: [string, GridInput][] = [];
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  const asked: { x: number; y: number }[] = [];
  const overlays = new Overlays({
    make: (kind, lostKeys) => {
      const { window, state } = fakeWindow(made.length + 1, kind, lostKeys);
      made.push(state);
      return window;
    },
    pointer: () => pointer,
    workArea: (point) => {
      asked.push(point);
      return area;
    },
    displays: () => screens,
    pressed: (id, itemId) => void pressed.push([id, itemId]),
    input: (id, input) => void inputs.push([id, input]),
    later: (fn, ms) => {
      const timer = { fn, ms, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
  });
  /** Lets every timer still set go off. */
  const elapse = () => {
    for (const timer of timers.splice(0)) if (timer.live) timer.fn();
  };
  return { overlays, made, pressed, inputs, timers, asked, elapse };
}

describe('the overlays on screen', () => {
  test('one is put in place, told what to show, then shown', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    assert.equal(made.length, 1);
    const [window] = made;
    assert.equal(window.kind, 'material');
    assert.deepEqual(window.bounds, overlayBounds(hud(), pointer, area));
    assert.equal(window.clickThrough, true);
    assert.deepEqual(window.did, ['send:sound', 'show']);
    assert.deepEqual(overlays.ids(), ['sound']);
  });

  test('an outline has a clear window, on the display of its frame', () => {
    const { overlays, made, asked } = fakeOverlays();
    const frame = { x: 2000, y: 100, width: 400, height: 200 };
    overlays.show(outline(frame));
    assert.equal(made[0].kind, 'clear');
    assert.deepEqual(made[0].bounds, frame);
    assert.deepEqual(asked, [{ x: 2200, y: 200 }]);
  });

  test('one with the same id takes its place, in the same window', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    const next = hud({
      content: { kind: 'hud', title: 'Microphones On' },
      clickThrough: false,
      place: { at: 'top' },
    });
    overlays.show(next);
    assert.equal(made.length, 1);
    assert.deepEqual(made[0].told, next);
    assert.equal(made[0].clickThrough, false);
    assert.deepEqual(made[0].bounds, overlayBounds(next, pointer, area));
    assert.deepEqual(overlays.ids(), ['sound']);
  });

  test('one of another kind with the same id gets another window', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud({ id: 'snap' }));
    overlays.show(outline({ x: 0, y: 30, width: 720, height: 800 }));
    assert.equal(made.length, 2);
    assert.equal(made[0].visible, false);
    assert.equal(made[0].told, null);
    assert.equal(made[1].visible, true);
    assert.deepEqual(overlays.ids(), ['snap']);
  });

  test('told to go, it hides, shows nothing, and its window is kept', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    overlays.hide('sound');
    assert.deepEqual(made[0].did, ['send:sound', 'show', 'hide', 'send:null']);
    assert.equal(made[0].destroyed, false);
    assert.deepEqual(overlays.ids(), []);
    // The next of its kind shows in the window kept.
    overlays.show(hud({ id: 'output' }));
    assert.equal(made.length, 1);
    assert.equal(made[0].visible, true);
    assert.equal(made[0].told?.id, 'output');
  });

  test('only one window of a kind is kept', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud({ id: 'a' }));
    overlays.show(hud({ id: 'b' }));
    overlays.hide('a');
    overlays.hide('b');
    assert.equal(made[0].destroyed, false);
    assert.equal(made[1].destroyed, true);
  });

  test('told to go when it isn’t there, nothing happens', () => {
    const { overlays, made } = fakeOverlays();
    overlays.hide('nothing');
    assert.equal(made.length, 0);
  });

  test('it goes by itself when its time is up', () => {
    const { overlays, made, timers, elapse } = fakeOverlays();
    overlays.show(hud({ ms: 1500 }));
    assert.deepEqual(
      timers.map(({ ms }) => ms),
      [1500],
    );
    elapse();
    assert.equal(made[0].visible, false);
    assert.equal(made[0].told, null);
    assert.deepEqual(overlays.ids(), []);
  });

  test('shown again, it stays for the new time, not the old', () => {
    const { overlays, made, timers, elapse } = fakeOverlays();
    overlays.show(hud({ ms: 1500 }));
    const [first] = timers;
    overlays.show(hud({ ms: 4000 }));
    assert.equal(first.live, false);
    // Even a timer that went off late leaves the newer one alone.
    first.fn();
    assert.equal(made[0].visible, true);
    elapse();
    assert.equal(made[0].visible, false);
  });

  test('shown again with no time, it stays until told to go', () => {
    const { overlays, made, timers, elapse } = fakeOverlays();
    overlays.show(hud({ ms: 1500 }));
    overlays.show(hud());
    assert.equal(timers[0].live, false);
    elapse();
    assert.equal(made[0].visible, true);
  });

  test('told to go, its timer is stopped', () => {
    const { overlays, timers } = fakeOverlays();
    overlays.show(hud({ ms: 1500 }));
    overlays.hide('sound');
    assert.equal(timers[0].live, false);
  });

  test('one more than there may be takes the oldest’s place', () => {
    const { overlays, made } = fakeOverlays();
    for (let i = 0; i < MAX_OVERLAYS; i += 1)
      overlays.show(hud({ id: `h${i}` }));
    overlays.show(hud({ id: 'new' }));
    assert.equal(overlays.ids().length, MAX_OVERLAYS);
    assert.ok(!overlays.ids().includes('h0'));
    assert.ok(overlays.ids().includes('new'));
    // The oldest's window was let go of and taken again for the new one.
    assert.equal(made.length, MAX_OVERLAYS);
    assert.equal(made[0].told?.id, 'new');
  });

  test('all go at once, and none is left on screen', () => {
    const { overlays, made, timers } = fakeOverlays();
    overlays.show(hud({ ms: 1000 }));
    overlays.show(list());
    overlays.show(outline({ x: 0, y: 0, width: 10, height: 10 }));
    overlays.hideAll();
    assert.deepEqual(overlays.ids(), []);
    assert.ok(made.every(({ visible }) => !visible));
    assert.ok(made.every(({ told }) => told === null));
    assert.equal(timers[0].live, false);
  });

  test('turned off, every window is gone for good', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    overlays.show(list());
    overlays.show(outline({ x: 0, y: 0, width: 10, height: 10 }));
    overlays.hide('sound');
    overlays.destroy();
    assert.equal(made.length, 3);
    assert.ok(made.every(({ destroyed }) => destroyed));
    // And it starts afresh if the launcher is turned on again.
    overlays.show(hud());
    assert.equal(made.length, 4);
  });

  test('a press on a row is told with the overlay it came from', () => {
    const { overlays, made, pressed } = fakeOverlays();
    overlays.show(hud());
    overlays.show(list());
    assert.equal(overlays.pressedFrom(made[1].pageId, 'w2'), true);
    assert.equal(overlays.pressedFrom(made[1].pageId, null), true);
    assert.deepEqual(pressed, [
      ['windows', 'w2'],
      ['windows', null],
    ]);
  });

  test('a press is refused from a page that shows nothing to press', () => {
    const { overlays, made, pressed } = fakeOverlays();
    overlays.show(hud());
    overlays.show(list());
    // Clicks go through the note: its page can't have been pressed.
    assert.equal(overlays.pressedFrom(made[0].pageId, null), false);
    // A row the list doesn't show, and a page that is no overlay's.
    assert.equal(overlays.pressedFrom(made[1].pageId, 'w9'), false);
    assert.equal(overlays.pressedFrom(99, 'w1'), false);
    // An overlay that has gone: its window is kept, but shows nothing.
    overlays.hide('windows');
    assert.equal(overlays.pressedFrom(made[1].pageId, 'w1'), false);
    assert.deepEqual(pressed, []);
  });

  test('a grid has a window of its own kind, over its frame, that takes clicks', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(outline({ x: 0, y: 0, width: 10, height: 10 }));
    overlays.hide('snap');
    overlays.show(grid());
    // The clear window kept for an outline isn't the grid's.
    assert.equal(made.length, 2);
    assert.equal(made[1].kind, 'grid');
    assert.deepEqual(made[1].bounds, {
      x: 1440,
      y: 25,
      width: 1200,
      height: 800,
    });
    assert.equal(made[1].clickThrough, false);
    assert.deepEqual(made[1].did, ['send:window-grid', 'show']);
  });

  test('drawn again, a grid stays in its window', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(grid());
    const moved = grid({
      content: {
        ...(grid().content as Extract<
          OverlayView['content'],
          { kind: 'grid' }
        >),
        selected: { column: 2, row: 2, columns: 2, rows: 1 },
      },
    });
    overlays.show(moved);
    assert.equal(made.length, 1);
    assert.deepEqual(made[0].told, moved);
  });

  test('a key or a drag on a grid is told, its point on the screen', () => {
    const { overlays, made, inputs } = fakeOverlays();
    overlays.show(hud());
    overlays.show(grid());
    const page = made[1].pageId;
    assert.equal(overlays.inputFrom(page, { key: 'down', shift: true }), true);
    assert.equal(overlays.inputFrom(page, { drag: 'start', x: 5, y: 5 }), true);
    assert.equal(overlays.inputFrom(page, { key: 'enter' }), true);
    assert.deepEqual(inputs, [
      ['window-grid', { key: 'down', shift: true }],
      ['window-grid', { drag: 'start', x: 1445, y: 30 }],
      ['window-grid', { key: 'enter' }],
    ]);
  });

  test('input is refused from a page that shows no grid, or isn’t input', () => {
    const { overlays, made, inputs } = fakeOverlays();
    overlays.show(list());
    overlays.show(grid());
    // A list's page, a page that is no overlay's, and what isn't input.
    assert.equal(overlays.inputFrom(made[0].pageId, { key: 'enter' }), false);
    assert.equal(overlays.inputFrom(99, { key: 'enter' }), false);
    assert.equal(overlays.inputFrom(made[1].pageId, 'enter'), false);
    // A grid that has gone: its window is kept, but shows nothing.
    overlays.hide('window-grid');
    assert.equal(overlays.inputFrom(made[1].pageId, { key: 'enter' }), false);
    assert.deepEqual(inputs, []);
  });

  test('a grid that loses the keys to another window is left, as with Esc', () => {
    const { overlays, made, inputs } = fakeOverlays();
    overlays.show(grid());
    made[0].lostKeys();
    assert.deepEqual(inputs, [['window-grid', { key: 'escape' }]]);
  });

  test('losing the keys once it has gone tells nothing', () => {
    const { overlays, made, inputs } = fakeOverlays();
    overlays.show(grid());
    overlays.hide('window-grid');
    made[0].lostKeys();
    // Kept for the next grid, and shown again, it is that one's again.
    overlays.show(grid({ id: 'other-grid' }));
    assert.equal(made.length, 1);
    made[0].lostKeys();
    assert.deepEqual(inputs, [['other-grid', { key: 'escape' }]]);
  });

  test('a grid goes with the rest when all go', () => {
    const { overlays, made, inputs } = fakeOverlays();
    overlays.show(grid());
    overlays.hideAll();
    assert.equal(made[0].visible, false);
    assert.equal(made[0].told, null);
    assert.deepEqual(inputs, []);
  });
});

describe('a lock the service asks for', () => {
  test('is taken as it is when every part is right', () => {
    assert.deepEqual(overlayOf(lock()), lock());
    const plain = lock({
      content: { kind: 'lock', title: 'Keyboard Locked', until: 5.4 },
    });
    assert.deepEqual(overlayOf(plain), {
      ...plain,
      content: { kind: 'lock', title: 'Keyboard Locked', until: 5 },
    });
  });

  test('keeps nothing that isn’t a lock’s', () => {
    const taken = overlayOf({
      ...lock(),
      content: { ...lock().content, items: [], tone: 'done', extra: 1 },
    });
    assert.deepEqual(taken, lock());
  });

  test('is refused unless it is in the middle, takes the pointer and stays', () => {
    assert.equal(overlayOf(lock({ place: { at: 'top' } })), null);
    assert.equal(
      overlayOf(
        lock({ place: { frame: { x: 0, y: 0, width: 100, height: 100 } } }),
      ),
      null,
    );
    assert.equal(overlayOf(lock({ clickThrough: true })), null);
    assert.equal(overlayOf(lock({ ms: 5000 })), null);
  });

  test('is refused without a title, or a time it ends', () => {
    const content = (value: Record<string, unknown>) =>
      overlayOf({ ...lock(), content: { kind: 'lock', ...value } });
    assert.equal(content({ title: '', until: 1 }), null);
    assert.equal(content({ until: 1 }), null);
    assert.equal(content({ title: 'x'.repeat(201), until: 1 }), null);
    assert.equal(content({ title: 'Locked', detail: 4, until: 1 }), null);
    assert.equal(content({ title: 'Locked' }), null);
    assert.equal(content({ title: 'Locked', until: '1' }), null);
    assert.equal(content({ title: 'Locked', until: -1 }), null);
    assert.equal(content({ title: 'Locked', until: Number.NaN }), null);
    assert.equal(content({ title: 'Locked', until: Infinity }), null);
  });

  test('has a window of its own kind, as large as a display', () => {
    assert.equal(overlayKind(lock()), 'lock');
    assert.equal(overlaySize(lock().content), null);
  });

  test('is pressed only on its Unlock button', () => {
    assert.equal(overlayPress(lock(), LOCK_UNLOCK_ID), LOCK_UNLOCK_ID);
    assert.equal(overlayPress(lock(), null), undefined);
    assert.equal(overlayPress(lock(), 'w1'), undefined);
    assert.equal(overlayPress(lock(), { id: LOCK_UNLOCK_ID }), undefined);
    assert.equal(overlayPress(lock(), undefined), undefined);
  });

  test('is the one the core asks for, with the button it listens for', () => {
    const asked = wipeLockOverlay(1_800_000_000_000, WIPE_LOCK_MS);
    assert.deepEqual(overlayOf(asked), asked);
    assert.equal(LOCK_UNLOCK_ID, CORE_UNLOCK_ID);
    assert.equal(overlayPress(asked, CORE_UNLOCK_ID), CORE_UNLOCK_ID);
  });

  test('takes no input, as it never has the keys', () => {
    assert.equal(overlayInput(lock(), { key: 'escape' }), null);
  });
});

/** Window Cycler's strip, as the core asks for it: `count` windows, the
 *  second selected, with pictures of them. */
const strip = (count = 3): OverlayView =>
  cyclerView(
    Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      pid: 100,
      title: `Window ${i + 1}`,
      detail: 'Notes',
      image: cyclerShotKey(i + 1),
    })),
    Math.min(1, count - 1),
    true,
  );

describe('a strip of windows the service asks for', () => {
  const content = (given: Record<string, unknown>) =>
    overlayOf({ ...strip(), content: { ...strip().content, ...given } });

  test('is taken as the core asks for it', () => {
    const asked = strip();
    assert.deepEqual(overlayOf(asked), asked);
    // As many as the core ever shows, and its app icons in place of
    // pictures.
    const most = strip(MAX_CYCLER_WINDOWS);
    assert.deepEqual(overlayOf(most), most);
    assert.ok(content({ pictures: false }));
  });

  test('keeps only what a window is known by', () => {
    const taken = content({
      items: [{ id: 'window-1', title: 'A', extra: 'x' }],
      selectedId: 'window-1',
    });
    assert.deepEqual(taken?.content.kind === 'windows' && taken.content.items, [
      { id: 'window-1', title: 'A' },
    ]);
  });

  test('always has one of its windows selected', () => {
    assert.equal(content({ selectedId: undefined }), null);
    assert.equal(content({ selectedId: 'window-9' }), null);
    assert.equal(content({ selectedId: 7 }), null);
  });

  test('refuses what isn’t a strip', () => {
    const one = { id: 'window-1', title: 'A' };
    for (const given of [
      { pictures: undefined },
      { pictures: 'yes' },
      { items: [] },
      { items: 'window-1' },
      { items: [one, one], selectedId: 'window-1' },
      { items: [{ ...one, title: '' }], selectedId: 'window-1' },
      { items: [{ ...one, title: 'x'.repeat(201) }], selectedId: 'window-1' },
      { items: [{ ...one, detail: 3 }], selectedId: 'window-1' },
      { items: [{ ...one, image: '' }], selectedId: 'window-1' },
      { items: [{ ...one, image: 'a\nb' }], selectedId: 'window-1' },
      { items: [{ ...one, image: 'k'.repeat(301) }], selectedId: 'window-1' },
      { items: [{ ...one, image: { url: 'data:' } }], selectedId: 'window-1' },
      {
        items: Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({
          id: `w${i}`,
          title: 'A',
        })),
        selectedId: 'w0',
      },
    ]) {
      assert.equal(content(given), null, JSON.stringify(given));
    }
  });

  test('is drawn on the material, its cells in rows, scrolling past three', () => {
    assert.equal(overlayKind(strip()), 'material');
    assert.deepEqual(overlaySize(strip(3).content), {
      width: 2 * STRIP_PAD + 3 * STRIP_CELL_WIDTH,
      height: 2 * STRIP_PAD + STRIP_CELL_HEIGHT,
    });
    assert.deepEqual(overlaySize(strip(STRIP_ACROSS + 1).content), {
      width: 2 * STRIP_PAD + STRIP_ACROSS * STRIP_CELL_WIDTH,
      height: 2 * STRIP_PAD + 2 * STRIP_CELL_HEIGHT,
    });
    assert.deepEqual(overlaySize(strip(MAX_CYCLER_WINDOWS).content), {
      width: 2 * STRIP_PAD + STRIP_ACROSS * STRIP_CELL_WIDTH,
      height: 2 * STRIP_PAD + STRIP_ROWS * STRIP_CELL_HEIGHT,
    });
  });

  test('is whole inside the work area, in its middle', () => {
    const bounds = overlayBounds(strip(MAX_CYCLER_WINDOWS), pointer, area);
    assert.ok(bounds.x >= area.x && bounds.y >= area.y);
    assert.ok(bounds.x + bounds.width <= area.x + area.width);
    assert.ok(bounds.y + bounds.height <= area.y + area.height);
    assert.equal(
      Math.abs(bounds.x + bounds.width / 2 - (area.x + area.width / 2)) <= 1,
      true,
    );
  });

  test('its cell is the launcher’s window cell', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    assert.match(
      css,
      new RegExp(`--spacing-launcher-window: ${STRIP_CELL_WIDTH}px;`),
    );
    assert.match(
      css,
      new RegExp(`--spacing-launcher-window-tall: ${STRIP_CELL_HEIGHT}px;`),
    );
  });

  test('is pressed on a window it shows, or anywhere else', () => {
    assert.equal(overlayPress(strip(), 'window-2'), 'window-2');
    assert.equal(overlayPress(strip(), null), null);
    assert.equal(overlayPress(strip(), 'window-9'), undefined);
    assert.equal(overlayPress(strip(), { id: 'window-2' }), undefined);
    assert.equal(overlayPress(strip(), undefined), undefined);
  });

  test('takes no input, as the core watches its keys', () => {
    assert.equal(overlayInput(strip(), { key: 'escape' }), null);
  });
});

describe('what is left of a lock', () => {
  const now = 1_000_000;
  test('is counted in minutes and seconds, rounded up', () => {
    assert.equal(lockLeft(now + 120_000, now), '2:00');
    assert.equal(lockLeft(now + 119_001, now), '2:00');
    assert.equal(lockLeft(now + 119_000, now), '1:59');
    assert.equal(lockLeft(now + 65_000, now), '1:05');
    assert.equal(lockLeft(now + 1, now), '0:01');
  });

  test('is never less than nothing', () => {
    assert.equal(lockLeft(now, now), '0:00');
    assert.equal(lockLeft(now - 5000, now), '0:00');
  });

  test('is said in words', () => {
    assert.equal(lockLeftLabel(now + 120_000, now), '2 minutes left');
    assert.equal(lockLeftLabel(now + 61_000, now), '1 minute 1 second left');
    assert.equal(lockLeftLabel(now + 125_000, now), '2 minutes 5 seconds left');
    assert.equal(lockLeftLabel(now + 45_000, now), '45 seconds left');
    assert.equal(lockLeftLabel(now - 1, now), '0 seconds left');
  });
});

describe('a lock on screen', () => {
  test('covers every display, the pointer’s in the window kept for it', () => {
    const { overlays, made, asked } = fakeOverlays();
    overlays.show(lock());
    assert.equal(made.length, 2);
    assert.deepEqual(
      made.map(({ kind, bounds, clickThrough, did }) => ({
        kind,
        bounds,
        clickThrough,
        did,
      })),
      displays.map((bounds) => ({
        kind: 'lock',
        bounds,
        clickThrough: false,
        did: ['send:wipe-down-lock', 'show'],
      })),
    );
    // It is placed by the displays, not by a work area.
    assert.deepEqual(asked, []);
  });

  test('with one display, has one window', () => {
    const { overlays, made } = fakeOverlays(displays.slice(0, 1));
    overlays.show(lock());
    assert.equal(made.length, 1);
    assert.deepEqual(made[0].bounds, displays[0]);
  });

  test('its Unlock button is taken from any display', () => {
    const { overlays, made, pressed } = fakeOverlays();
    overlays.show(lock());
    assert.equal(overlays.pressedFrom(made[1].pageId, LOCK_UNLOCK_ID), true);
    assert.equal(overlays.pressedFrom(made[0].pageId, LOCK_UNLOCK_ID), true);
    assert.deepEqual(pressed, [
      ['wipe-down-lock', LOCK_UNLOCK_ID],
      ['wipe-down-lock', LOCK_UNLOCK_ID],
    ]);
  });

  test('a press anywhere but its button is refused', () => {
    const { overlays, made, pressed } = fakeOverlays();
    overlays.show(lock());
    assert.equal(overlays.pressedFrom(made[0].pageId, null), false);
    assert.equal(overlays.pressedFrom(made[1].pageId, 'w1'), false);
    assert.deepEqual(pressed, []);
  });

  test('told to go, leaves no window on any display, keeping one hidden', () => {
    const { overlays, made, pressed } = fakeOverlays();
    overlays.show(lock());
    overlays.hide('wipe-down-lock');
    assert.deepEqual(overlays.ids(), []);
    assert.equal(made[0].visible, false);
    assert.equal(made[0].told, null);
    assert.equal(made[0].destroyed, false);
    assert.equal(made[1].destroyed, true);
    // Neither page can unlock what is no longer locked.
    assert.equal(overlays.pressedFrom(made[0].pageId, LOCK_UNLOCK_ID), false);
    assert.equal(overlays.pressedFrom(made[1].pageId, LOCK_UNLOCK_ID), false);
    assert.deepEqual(pressed, []);
  });

  test('shown again, is drawn on the displays there are now', () => {
    const screens = [...displays];
    const { overlays, made } = fakeOverlays(screens);
    overlays.show(lock());
    screens.push({ x: -1280, y: 0, width: 1280, height: 800 });
    overlays.show(lock());
    // The pointer's window stays; the others are made afresh.
    assert.equal(made.length, 4);
    assert.equal(made[1].destroyed, true);
    assert.equal(made[0].destroyed, false);
    assert.deepEqual(made[3].bounds, screens[2]);
    assert.equal(
      made.filter((window) => window.visible && !window.destroyed).length,
      3,
    );
  });

  test('goes from every display with the rest when all go', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    overlays.show(lock());
    overlays.hideAll();
    assert.deepEqual(overlays.ids(), []);
    assert.ok(made.every((window) => !window.visible || window.destroyed));
    overlays.destroy();
    assert.ok(made.every((window) => window.destroyed));
  });

  test('where no display is known, it is still shown, on the work area', () => {
    const { overlays, made } = fakeOverlays([]);
    overlays.show(lock());
    assert.equal(made.length, 1);
    assert.deepEqual(made[0].bounds, area);
    assert.equal(made[0].visible, true);
  });
});

/** Two displays: the main one, and one to its left, whose points are below
 *  nothing, as macOS numbers them. */
const snapDisplays: Display[] = [
  {
    id: 1,
    frame: { x: 0, y: 0, width: 1440, height: 900 },
    visible: { x: 0, y: 25, width: 1440, height: 800 },
  },
  {
    id: 2,
    frame: { x: -1280, y: 0, width: 1280, height: 800 },
    visible: { x: -1280, y: 24, width: 1280, height: 776 },
  },
];

/** A window being dragged by its title bar. */
const dragged = {
  pid: 300,
  frame: { x: 200, y: 100, width: 800, height: 600 },
  resizable: true,
};

/** The snap preview with the pointer at a point, made as the core's tweak
 *  makes it; null where the point snaps nowhere. */
function preview(point: { x: number; y: number }): OverlayView | null {
  const target = snapZoneAt(point, snapDisplays);
  if (!target) return null;
  return {
    type: 'overlay',
    id: SNAP_OVERLAY_ID,
    place: { frame: snapFrame(target, dragged) },
    content: { kind: 'frame' },
    clickThrough: true,
  };
}

describe('the snap preview', () => {
  const zones: [string, { x: number; y: number }, OverlayRect][] = [
    ['top', { x: 720, y: 0 }, { x: 0, y: 25, width: 1440, height: 800 }],
    ['right', { x: 1439, y: 400 }, { x: 720, y: 25, width: 720, height: 800 }],
    [
      'bottom right',
      { x: 1439, y: 899 },
      { x: 720, y: 425, width: 720, height: 400 },
    ],
    [
      'left',
      { x: -1280, y: 400 },
      { x: -1280, y: 24, width: 640, height: 776 },
    ],
    [
      'top left',
      { x: -1280, y: 10 },
      { x: -1280, y: 24, width: 640, height: 388 },
    ],
  ];

  for (const [name, point, frame] of zones) {
    test(`at the ${name} is taken as the core asks, over where the window goes`, () => {
      const asked = preview(point);
      assert.ok(asked);
      assert.deepEqual(overlayOf(asked), asked);
      assert.equal(overlayKind(asked), 'clear');
      assert.deepEqual(overlayBounds(asked, pointer, area), frame);
    });
  }

  test('is shown nowhere the pointer can go on, between the displays', () => {
    assert.equal(preview({ x: 0, y: 400 }), null);
    assert.equal(preview({ x: -1, y: 400 }), null);
  });

  test('lets every click through, and none is taken as a press', () => {
    const asked = preview({ x: 720, y: 0 });
    assert.ok(asked);
    assert.equal(asked.clickThrough, true);
    assert.equal(overlayPress(asked, null), undefined);
    assert.equal(overlayPress(asked, 'top'), undefined);
  });

  test('follows the pointer in one window, and is gone once let go of', () => {
    const { overlays, made } = fakeOverlays();
    for (const point of [
      { x: 720, y: 0 },
      { x: 1439, y: 400 },
      { x: 1439, y: 899 },
      { x: -1280, y: 400 },
    ]) {
      const asked = preview(point);
      assert.ok(asked);
      overlays.show(asked);
      assert.equal(made.length, 1);
      assert.deepEqual(made[0].bounds, overlayBounds(asked, pointer, area));
      assert.equal(made[0].visible, true);
      assert.equal(made[0].clickThrough, true);
    }
    // Never hidden on the way, so it never blinks.
    assert.ok(!made[0].did.includes('hide'));
    overlays.hide(SNAP_OVERLAY_ID);
    assert.equal(made[0].visible, false);
    assert.equal(made[0].told, null);
    assert.deepEqual(overlays.ids(), []);
    // The next drag has the same window, kept for it.
    const again = preview({ x: 720, y: 0 });
    assert.ok(again);
    overlays.show(again);
    assert.equal(made.length, 1);
    assert.equal(made[0].visible, true);
  });

  test('its look is the launcher’s own tokens, with no colour of its own', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    const start = css.indexOf('@utility snap-preview {');
    assert.ok(start >= 0);
    const look = css.slice(start, css.indexOf('\n}', start));
    // Every value is a token: a Colour Scheme's colour, or one of its own.
    assert.doesNotMatch(look, /#|rgb\(|\d+px/);
    assert.match(look, /var\(--color-launcher-focus-strong\)/);
    assert.match(look, /var\(--color-launcher-tint\)/);
    assert.match(css, /--launcher-snap-veil: \d+%;/);
    assert.match(css, /--radius-launcher-snap: \d+(\.\d+)?px;/);
    assert.match(css, /--spacing-launcher-snap-edge: \d+(\.\d+)?px;/);
    assert.equal(css.match(/--shadow-launcher-snap:/g)?.length, 2);
  });
});

/** The characters a name finds, as the core asks for them: `count` of
 *  them, the first selected, under a caret or by the pointer. */
const names = (
  count = 3,
  caret: OverlayRect | null = { x: 400, y: 300, width: 1, height: 18 },
  at: { x: number; y: number } | null = null,
): OverlayView => {
  const open: NamesOpen = {
    app: 'com.apple.Notes',
    word: { text: 'sm', before: 'Hello ' },
    found: Array.from({ length: count }, (_, i) => ({
      character: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂'][i % 8],
      plain: '😀',
      name: `smile ${i + 1}`,
      toned: false,
    })),
    selected: 0,
  };
  return namesOverlay(open, namesPlace(count, caret, at));
};

/** Where on screen the middle of a row of a list in a frame is drawn. */
const rowMiddle = (bounds: OverlayRect, row: number) => ({
  x: bounds.x + bounds.width / 2,
  y: bounds.y + PICK_PAD + row * PICK_ROW + PICK_ROW / 2,
});

describe('the characters a typed name finds', () => {
  test('are taken as the core asks for them, as a list in a frame', () => {
    const asked = names(8);
    assert.deepEqual(overlayOf(asked), asked);
    assert.equal(asked.id, NAMES_OVERLAY_ID);
    assert.equal(isPickList(asked), true);
    assert.equal(overlayKind(asked), 'material');
    // A list at a named place is not one: by the pointer, with no caret
    // and no pointer known, the core asks for one so.
    assert.equal(isPickList(names(3, null)), false);
    assert.equal(isPickList(list()), false);
  });

  test('its rows are as the core sizes its frame, in the launcher’s CSS', async () => {
    assert.equal(PICK_ROW, NAMES_LIST.row);
    assert.equal(PICK_PAD, NAMES_LIST.margin);
    assert.ok(NAMES_LIST.width <= LIST_WIDTH);
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    assert.match(
      css,
      new RegExp(`--spacing-launcher-pick-row: ${PICK_ROW}px;`),
    );
    assert.match(
      css,
      new RegExp(`--spacing-launcher-pick-pad: ${PICK_PAD}px;`),
    );
  });

  test('its window is its frame, just under the caret', () => {
    for (const count of [1, 3, 8]) {
      const view = names(count);
      assert.ok('frame' in view.place);
      const bounds = overlayBounds(view, pointer, area);
      assert.deepEqual(bounds, view.place.frame);
      // Under the caret, never over the line being typed.
      assert.ok(bounds.y >= 300 + 18);
      assert.equal(bounds.height, 2 * PICK_PAD + count * PICK_ROW);
    }
    // With no caret, by the pointer, the same way.
    const byPointer = names(2, null, { x: 900, y: 500 });
    assert.ok('frame' in byPointer.place);
    assert.deepEqual(
      overlayBounds(byPointer, pointer, area),
      byPointer.place.frame,
    );
  });

  test('a click on any row is on the frame the core tells clicks by', () => {
    const view = names(8);
    const bounds = overlayBounds(view, pointer, area);
    for (let row = 0; row < 8; row += 1) {
      const point = rowMiddle(bounds, row);
      assert.ok(inFrame(view.place, point), `row ${row}`);
    }
    // And the row's id is the one the core reads back.
    const { content } = view;
    assert.ok(content.kind === 'list');
    assert.deepEqual(
      content.items.map(({ id }) => namesRowOf(overlayPress(view, id) ?? null)),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
  });

  test('is moved only as far as keeps it whole on the display', () => {
    const low = names(8, { x: 1400, y: 800, width: 1, height: 18 });
    const bounds = overlayBounds(low, pointer, area);
    assert.equal(bounds.x + bounds.width, area.x + area.width);
    assert.equal(bounds.y + bounds.height, area.y + area.height);
    assert.equal(bounds.height, 2 * PICK_PAD + 8 * PICK_ROW);
  });

  test('a frame larger than a list is drawn no larger', () => {
    const huge: OverlayView = {
      ...list(30),
      place: { frame: { x: 10, y: 40, width: 2000, height: 4000 } },
    };
    assert.deepEqual(overlayBounds(huge, pointer, area), {
      x: 10,
      y: 40,
      width: LIST_WIDTH,
      height: 2 * PICK_PAD + LIST_ROWS * PICK_ROW,
    });
  });

  test('on screen, a press on a row is told with the list’s id', () => {
    const { overlays, made, pressed } = fakeOverlays();
    const view = names(3);
    overlays.show(view);
    assert.equal(made[0].kind, 'material');
    assert.ok('frame' in view.place);
    assert.deepEqual(made[0].bounds, view.place.frame);
    assert.equal(made[0].clickThrough, false);
    assert.equal(overlays.pressedFrom(made[0].pageId, 'row-2'), true);
    // A row it doesn't show, as when the list has narrowed.
    assert.equal(overlays.pressedFrom(made[0].pageId, 'row-5'), false);
    assert.deepEqual(pressed, [[NAMES_OVERLAY_ID, 'row-2']]);
  });

  test('each row is said as its character, then its name', () => {
    assert.equal(
      listRowLabel({ id: 'row-0', title: '😀', detail: 'grinning face' }),
      '😀, grinning face',
    );
    assert.equal(listRowLabel({ id: 'a', title: 'Safari' }), 'Safari');
    assert.equal(
      listRowLabel({ id: 'a', title: 'Safari', detail: '' }),
      'Safari',
    );
  });
});
