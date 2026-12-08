// SPDX-License-Identifier: GPL-3.0-or-later
// The overlay: what one may hold, where it goes, and which windows show
// while the service asks for them, with fake windows and a fake clock.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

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
  MAX_ITEMS,
  MAX_OVERLAYS,
  type OverlayRect,
  type OverlayView,
  overlayAnchor,
  overlayBounds,
  overlayHasMaterial,
  overlayIdOf,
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

  test('only an outline is drawn without the material', () => {
    assert.equal(overlayHasMaterial(hud()), true);
    assert.equal(overlayHasMaterial(list()), true);
    assert.equal(
      overlayHasMaterial(outline({ x: 0, y: 0, width: 9, height: 9 })),
      false,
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

/** A window that keeps what it is asked to do. */
function fakeWindow(pageId: number, material: boolean) {
  const did: string[] = [];
  const state = {
    pageId,
    material,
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
function fakeOverlays() {
  const made: ReturnType<typeof fakeWindow>['state'][] = [];
  const pressed: [string, string | null][] = [];
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  const asked: { x: number; y: number }[] = [];
  const overlays = new Overlays({
    make: (material) => {
      const { window, state } = fakeWindow(made.length + 1, material);
      made.push(state);
      return window;
    },
    pointer: () => pointer,
    workArea: (point) => {
      asked.push(point);
      return area;
    },
    pressed: (id, itemId) => void pressed.push([id, itemId]),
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
  return { overlays, made, pressed, timers, asked, elapse };
}

describe('the overlays on screen', () => {
  test('one is put in place, told what to show, then shown', () => {
    const { overlays, made } = fakeOverlays();
    overlays.show(hud());
    assert.equal(made.length, 1);
    const [window] = made;
    assert.equal(window.material, true);
    assert.deepEqual(window.bounds, overlayBounds(hud(), pointer, area));
    assert.equal(window.clickThrough, true);
    assert.deepEqual(window.did, ['send:sound', 'show']);
    assert.deepEqual(overlays.ids(), ['sound']);
  });

  test('an outline has a clear window, on the display of its frame', () => {
    const { overlays, made, asked } = fakeOverlays();
    const frame = { x: 2000, y: 100, width: 400, height: 200 };
    overlays.show(outline(frame));
    assert.equal(made[0].material, false);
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
});
