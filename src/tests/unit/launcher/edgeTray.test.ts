// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray: what the core may say of it, the hot zone with and
// without a notch, where the tray goes, when a drag opens it and the
// pointer closes it, what its page may ask; and the tray on screen, with a
// fake window, fake displays, a fake drag and a fake clock.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  EdgeTray,
  RECIPES_WAIT_MS,
  type EdgeTrayDeps,
  type EdgeTrayWindow,
} from '../../../main/launcher/screen/edgeTray';
import {
  EDGE_TRAY_OFF,
  type EdgeTrayChoice,
  type EdgeTrayState,
  type EdgeTrayView,
  EdgeTrayWatch,
  MAX_TRAY_DROP,
  MAX_TRAY_ITEMS,
  MAX_TRAY_TOOLS,
  MENU_BAR,
  NOTCH_WIDTH,
  TRAY_FOOT,
  TRAY_HOVER_MS,
  TRAY_IDLE_TICK_MS,
  TRAY_LEAVE_MS,
  TRAY_PAD,
  TRAY_ROW,
  TRAY_ROWS,
  TRAY_TICK_MS,
  TRAY_WIDTH,
  type TrayDisplay,
  type TrayLook,
  ZONE_MARGIN,
  droppedPathsOf,
  edgeTrayActOf,
  edgeTrayMenu,
  edgeTrayRows,
  edgeTrayStateOf,
  isIn,
  isTrayIcon,
  isTrayPath,
  menuBarHeight,
  recipeChoice,
  recipeOfChoice,
  sendChoice,
  TRAY_RECIPES,
  toolOfChoice,
  trayBounds,
  trayKeyOf,
  trayRecipesFor,
  trayRecipesOf,
  trayZone,
} from '../../../shared/launcher/edgeTray';

/** A MacBook's own screen with a notch: its menu bar as tall as the notch. */
const NOTCHED: TrayDisplay = {
  bounds: { x: 0, y: 0, width: 1512, height: 982 },
  workArea: { x: 0, y: 38, width: 1512, height: 944 },
};
/** A display without a notch, beside it on the right and higher up. */
const PLAIN: TrayDisplay = {
  bounds: { x: 1512, y: -200, width: 1920, height: 1080 },
  workArea: { x: 1512, y: -175, width: 1920, height: 1000 },
};
/** A display whose menu bar is hidden, as in a full-screen app. */
const HIDDEN_BAR: TrayDisplay = {
  bounds: { x: 0, y: 0, width: 1440, height: 900 },
  workArea: { x: 0, y: 0, width: 1440, height: 900 },
};

const PDF = {
  id: 'a',
  name: 'Report.pdf',
  path: '/Users/a/Documents/Report.pdf',
  sendTo: [{ id: 'compress-pdf', title: 'Compress PDF' }],
};
const MOVIE = { id: 'b', name: 'Clip.mov', path: '/Users/a/Movies/Clip.mov' };
const GONE = {
  id: 'c',
  name: 'Old.txt',
  path: '/Users/a/Old.txt',
  missing: true as const,
};

const holding = (...items: EdgeTrayState['items']): EdgeTrayState => ({
  on: true,
  items,
});

describe('what the core may say of the tray', () => {
  test('a tray is taken with what it names, and nothing else', () => {
    assert.deepEqual(
      edgeTrayStateOf({
        on: true,
        items: [{ ...PDF, size: 12, sendTo: [{ ...PDF.sendTo[0], x: 1 }] }],
        extra: 'kept?',
      }),
      holding(PDF),
    );
    assert.deepEqual(edgeTrayStateOf({ on: false, items: [] }), EDGE_TRAY_OFF);
  });

  test('a file that can’t be found is kept, and offered to no tool', () => {
    assert.deepEqual(
      edgeTrayStateOf(holding({ ...GONE, sendTo: PDF.sendTo })),
      holding(GONE),
    );
  });

  test('anything else is refused whole', () => {
    const refused: unknown[] = [
      null,
      [],
      { items: [] },
      { on: 'yes', items: [] },
      { on: true },
      holding(PDF, PDF),
      holding({ ...PDF, id: '' }),
      holding({ ...PDF, name: '' }),
      holding({ ...PDF, path: 'Documents/Report.pdf' }),
      holding({ ...PDF, path: '/Users/a/../b/Report.pdf' }),
      holding({ ...PDF, path: '/Users/a/Re\0port.pdf' }),
      { on: true, items: [{ ...PDF, missing: false }] },
      { on: true, items: [{ ...PDF, sendTo: 'compress-pdf' }] },
      holding({ ...PDF, sendTo: [PDF.sendTo[0], PDF.sendTo[0]] }),
      holding({
        ...PDF,
        sendTo: Array.from({ length: MAX_TRAY_TOOLS + 1 }, (_, i) => ({
          id: `t${i}`,
          title: `Tool ${i}`,
        })),
      }),
      {
        on: true,
        items: Array.from({ length: MAX_TRAY_ITEMS + 1 }, (_, i) => ({
          ...MOVIE,
          id: `m${i}`,
        })),
      },
    ];
    for (const data of refused) {
      assert.equal(edgeTrayStateOf(data), null, JSON.stringify(data));
    }
  });

  test('whole paths only', () => {
    assert.equal(isTrayPath('/Users/a/one.pdf'), true);
    assert.equal(isTrayPath('/Users/a/..hidden'), true);
    assert.equal(isTrayPath('one.pdf'), false);
    assert.equal(isTrayPath('/Users/a/../b'), false);
    assert.equal(isTrayPath(`/${'a'.repeat(1024)}`), false);
    assert.equal(isTrayPath(42), false);
  });
});

describe('what the tray’s page is told', () => {
  test('names and icons, never where a file is', () => {
    const icons = new Map([
      [PDF.path, 'data:image/png;base64,AAAA'],
      [GONE.path, 'data:image/png;base64,BBBB'],
    ]);
    const rows = edgeTrayRows(holding(PDF, MOVIE, GONE), icons);
    assert.deepEqual(rows, [
      {
        id: 'a',
        name: 'Report.pdf',
        missing: false,
        icon: 'data:image/png;base64,AAAA',
      },
      { id: 'b', name: 'Clip.mov', missing: false },
      { id: 'c', name: 'Old.txt', missing: true },
    ]);
    assert.ok(!JSON.stringify(rows).includes('/Users/'));
  });

  test('only a small PNG goes as an icon', () => {
    assert.equal(isTrayIcon('data:image/png;base64,AAAA'), true);
    assert.equal(isTrayIcon('data:image/svg+xml;base64,AAAA'), false);
    assert.equal(isTrayIcon('file:///Users/a/icon.png'), false);
    assert.equal(
      isTrayIcon(`data:image/png;base64,${'A'.repeat(70_000)}`),
      false,
    );
    assert.equal(isTrayIcon(null), false);
  });
});

describe('what the tray’s page may send', () => {
  test('dropped files are whole paths, each once', () => {
    assert.deepEqual(droppedPathsOf(['/a/one.pdf', '/a/one.pdf', '/b/two']), [
      '/a/one.pdf',
      '/b/two',
    ]);
    for (const value of [
      [],
      'one.pdf',
      ['one.pdf'],
      ['/a/one.pdf', 7],
      ['/a/../etc/passwd'],
      Array.from({ length: MAX_TRAY_DROP + 1 }, (_, i) => `/a/${i}`),
    ]) {
      assert.equal(droppedPathsOf(value), null, JSON.stringify(value));
    }
  });

  test('it asks only of rows it shows, and only of files that are there', () => {
    const state = holding(PDF, GONE);
    assert.deepEqual(edgeTrayActOf({ do: 'open', id: 'a' }, state), {
      do: 'open',
      id: 'a',
    });
    assert.deepEqual(edgeTrayActOf({ do: 'dragOut', ids: ['a', 'a'] }, state), {
      do: 'dragOut',
      ids: ['a'],
    });
    // A file that can't be found can still be taken out, and has a menu.
    assert.deepEqual(edgeTrayActOf({ do: 'remove', ids: ['c'] }, state), {
      do: 'remove',
      ids: ['c'],
    });
    assert.deepEqual(edgeTrayActOf({ do: 'menu', id: 'c' }, state), {
      do: 'menu',
      id: 'c',
    });
    assert.deepEqual(edgeTrayActOf({ do: 'clear' }, state), { do: 'clear' });
    assert.deepEqual(edgeTrayActOf({ do: 'hide' }, EDGE_TRAY_OFF), {
      do: 'hide',
    });
    for (const value of [
      { do: 'open', id: 'c' },
      { do: 'open', id: 'z' },
      { do: 'dragOut', ids: ['a', 'c'] },
      { do: 'dragOut', ids: [] },
      { do: 'remove', ids: ['z'] },
      { do: 'remove', ids: 'a' },
      { do: 'menu', id: 7 },
      { do: 'delete', ids: ['a'] },
      { do: 'open', path: PDF.path },
      'clear',
      null,
    ]) {
      assert.equal(edgeTrayActOf(value, state), null, JSON.stringify(value));
    }
    // Nothing to clear.
    assert.equal(edgeTrayActOf({ do: 'clear' }, holding()), null);
  });

  test('its keys', () => {
    assert.equal(trayKeyOf('ArrowUp'), 'up');
    assert.equal(trayKeyOf('ArrowDown'), 'down');
    assert.equal(trayKeyOf('Enter'), 'open');
    assert.equal(trayKeyOf('Backspace'), 'remove');
    assert.equal(trayKeyOf('Delete'), 'remove');
    assert.equal(trayKeyOf('Escape'), 'hide');
    assert.equal(trayKeyOf('a'), null);
  });
});

describe('a row’s menu', () => {
  const labels = (choices: EdgeTrayChoice[]) =>
    choices.map(({ label, enabled }) => `${label}${enabled ? '' : ' (off)'}`);

  test('a file that is there can be opened, shown, shared and sent', () => {
    const menu = edgeTrayMenu(PDF);
    assert.deepEqual(labels(menu), [
      'Open',
      'Show in Finder',
      'Share…',
      'Send To',
      'Remove from Tray',
    ]);
    assert.deepEqual(menu[3].submenu, [
      { id: sendChoice('compress-pdf'), label: 'Compress PDF', enabled: true },
    ]);
    assert.equal(toolOfChoice(sendChoice('compress-pdf')), 'compress-pdf');
    assert.equal(toolOfChoice('open'), null);
    assert.equal(toolOfChoice('send:'), null);
  });

  test('with no tool for it, Send To is off', () => {
    assert.deepEqual(labels(edgeTrayMenu(MOVIE)), [
      'Open',
      'Show in Finder',
      'Share…',
      'Send To (off)',
      'Remove from Tray',
    ]);
  });

  test('one that can’t be found can only be taken out', () => {
    assert.deepEqual(labels(edgeTrayMenu(GONE)), [
      'Open (off)',
      'Show in Finder (off)',
      'Share… (off)',
      'Send To (off)',
      'Remove from Tray',
    ]);
  });

  test('the recipes that take a file are offered under Run Recipe', () => {
    const menu = edgeTrayMenu(PDF, [{ id: SMALL_PDF, name: 'PDF to Send' }]);
    assert.deepEqual(labels(menu), [
      'Open',
      'Show in Finder',
      'Share…',
      'Send To',
      'Run Recipe',
      'Remove from Tray',
    ]);
    assert.deepEqual(menu[4].submenu, [
      { id: recipeChoice(SMALL_PDF), label: 'PDF to Send', enabled: true },
    ]);
    assert.equal(recipeOfChoice(recipeChoice(SMALL_PDF)), SMALL_PDF);
    // Only a recipe's id is one: nothing else is run.
    assert.equal(recipeOfChoice('recipe:'), null);
    assert.equal(recipeOfChoice('recipe:../../x'), null);
    assert.equal(recipeOfChoice(sendChoice('compress-pdf')), null);
  });

  test('with no recipe for it, or the file gone, there is no Run Recipe', () => {
    assert.ok(!labels(edgeTrayMenu(MOVIE, [])).includes('Run Recipe'));
    assert.ok(
      !labels(edgeTrayMenu(GONE, [{ id: SMALL_PDF, name: 'Any' }])).includes(
        'Run Recipe',
      ),
    );
  });
});

const SMALL_PDF = 'a'.repeat(32);
const FOR_EMAIL = 'b'.repeat(32);
const BROKEN = 'c'.repeat(32);
const ANY_FILE = 'd'.repeat(32);

/** Recipes as the core lists them. */
const LISTED = [
  {
    id: SMALL_PDF,
    name: 'PDF to Send',
    accepts: ['pdf'],
    used: 2,
    problem: null,
    tools: ['compress-pdf'],
  },
  {
    id: FOR_EMAIL,
    name: 'Video for Email',
    accepts: ['video'],
    used: 9,
    problem: null,
    tools: ['compress-video'],
  },
  {
    id: BROKEN,
    name: 'Old PDFs',
    accepts: ['pdf'],
    used: 50,
    problem: { step: 1, message: 'That tool isn’t there any more' },
    tools: ['gone'],
  },
  {
    id: ANY_FILE,
    name: 'Archive',
    accepts: ['pdf', 'video', 'image', 'audio', 'file'],
    used: 5,
    problem: null,
    tools: ['create-archive'],
  },
];

describe('the recipes a row’s menu offers', () => {
  test('those that can run and take its kind, the most used first', () => {
    const listed = trayRecipesOf(LISTED);
    assert.deepEqual(trayRecipesFor(listed, 'Report.pdf'), [
      { id: ANY_FILE, name: 'Archive' },
      { id: SMALL_PDF, name: 'PDF to Send' },
    ]);
    assert.deepEqual(trayRecipesFor(listed, 'Clip.MOV'), [
      { id: FOR_EMAIL, name: 'Video for Email' },
      { id: ANY_FILE, name: 'Archive' },
    ]);
    // A recipe that can't run now is never offered.
    assert.ok(
      !trayRecipesFor(listed, 'Report.pdf').some(({ id }) => id === BROKEN),
    );
  });

  test('no more than a menu holds', () => {
    const many = Array.from({ length: 40 }, (_, at) => ({
      ...LISTED[3],
      id: at.toString(16).padStart(32, '0'),
      name: `Recipe ${at}`,
    }));
    assert.equal(
      trayRecipesFor(trayRecipesOf(many), 'a.pdf').length,
      TRAY_RECIPES,
    );
  });

  test('what isn’t a recipe’s shape is left out', () => {
    const odd = [
      null,
      'recipe',
      { ...LISTED[0], id: '../x' },
      { ...LISTED[0], name: '' },
      { ...LISTED[0], accepts: 'pdf' },
      { ...LISTED[0], used: '2' },
      { ...LISTED[0], problem: 'broken' },
      LISTED[1],
    ];
    assert.deepEqual(
      trayRecipesOf(odd).map(({ id }) => id),
      [FOR_EMAIL],
    );
  });
});

describe('the hot zone', () => {
  test('with a notch: the notch and a margin each side, as tall as it', () => {
    assert.equal(menuBarHeight(NOTCHED), 38);
    const width = NOTCH_WIDTH + 2 * ZONE_MARGIN;
    assert.deepEqual(trayZone(NOTCHED), {
      x: (1512 - width) / 2,
      y: 0,
      width,
      height: 38,
    });
  });

  test('without a notch: the same place, as tall as the menu bar', () => {
    assert.equal(menuBarHeight(PLAIN), 25);
    const width = NOTCH_WIDTH + 2 * ZONE_MARGIN;
    assert.deepEqual(trayZone(PLAIN), {
      x: 1512 + (1920 - width) / 2,
      y: -200,
      width,
      height: 25,
    });
  });

  test('a hidden menu bar, or a work area moved far down, gives the usual height', () => {
    assert.equal(menuBarHeight(HIDDEN_BAR), MENU_BAR);
    assert.equal(
      menuBarHeight({
        ...PLAIN,
        workArea: { ...PLAIN.workArea, y: PLAIN.bounds.y + 300 },
      }),
      MENU_BAR,
    );
  });

  test('a display narrower than the zone is all zone across', () => {
    const narrow: TrayDisplay = {
      bounds: { x: 0, y: 0, width: 200, height: 400 },
      workArea: { x: 0, y: 24, width: 200, height: 376 },
    };
    assert.deepEqual(trayZone(narrow), { x: 0, y: 0, width: 200, height: 24 });
  });

  test('a point is in it from its top left edge to short of its bottom right', () => {
    const zone = trayZone(NOTCHED);
    assert.equal(isIn({ x: zone.x, y: 0 }, zone), true);
    assert.equal(isIn({ x: zone.x + zone.width - 1, y: 37 }, zone), true);
    assert.equal(isIn({ x: zone.x + zone.width, y: 0 }, zone), false);
    assert.equal(isIn({ x: zone.x, y: 38 }, zone), false);
    assert.equal(isIn({ x: zone.x - 1, y: 0 }, zone), false);
  });
});

describe('where the tray goes', () => {
  test('just under the zone, in the middle, a row each', () => {
    const bounds = trayBounds(NOTCHED, 3);
    assert.deepEqual(bounds, {
      x: (1512 - TRAY_WIDTH) / 2,
      y: 38,
      width: TRAY_WIDTH,
      height: 2 * TRAY_PAD + 3 * TRAY_ROW + TRAY_FOOT,
    });
    assert.equal(trayBounds(PLAIN, 1).y, -175);
  });

  test('empty, it has one row’s room and no foot; full, it scrolls', () => {
    assert.equal(trayBounds(NOTCHED, 0).height, 2 * TRAY_PAD + TRAY_ROW);
    assert.equal(
      trayBounds(NOTCHED, 40).height,
      2 * TRAY_PAD + TRAY_ROWS * TRAY_ROW + TRAY_FOOT,
    );
  });
});

describe('when the tray opens and closes', () => {
  const zone = trayZone(NOTCHED);
  const inZone = { x: zone.x + 10, y: 5 };
  const below = { x: 700, y: 500 };
  const tray = trayBounds(NOTCHED, 1);
  const inTray = { x: tray.x + 10, y: tray.y + 10 };
  const look = (given: Partial<TrayLook>): TrayLook => ({
    ms: 0,
    buttons: 0,
    dragCount: 0,
    pointer: below,
    zone,
    tray: null,
    count: 0,
    held: false,
    ...given,
  });

  test('a drag that reaches the zone opens it', () => {
    const watch = new EdgeTrayWatch();
    assert.equal(watch.look(look({ ms: 0 })), null);
    assert.equal(watch.look(look({ ms: 50, buttons: 1 })), null);
    assert.equal(watch.look(look({ ms: 100, buttons: 1, dragCount: 1 })), null);
    assert.equal(watch.dragging, true);
    assert.equal(
      watch.look(look({ ms: 150, buttons: 1, dragCount: 1, pointer: inZone })),
      'open',
    );
  });

  test('a drag that began between two looks is seen', () => {
    const watch = new EdgeTrayWatch();
    watch.look(look({ ms: 0, dragCount: 4 }));
    assert.equal(
      watch.look(look({ ms: 50, buttons: 1, dragCount: 5, pointer: inZone })),
      'open',
    );
  });

  test('a press with no drag (a window moved, text selected) doesn’t', () => {
    const watch = new EdgeTrayWatch();
    watch.look(look({ ms: 0, dragCount: 2 }));
    for (let ms = 50; ms < 2000; ms += 50) {
      assert.equal(
        watch.look(
          look({ ms, buttons: 1, dragCount: 2, pointer: inZone, count: 3 }),
        ),
        null,
      );
    }
    assert.equal(watch.dragging, false);
  });

  test('a drag that ended elsewhere opens nothing when the pointer passes', () => {
    const watch = new EdgeTrayWatch();
    watch.look(look({ ms: 0 }));
    watch.look(look({ ms: 50, buttons: 1, dragCount: 1 }));
    // Let go of below, then the pointer goes up with no button down.
    assert.equal(watch.look(look({ ms: 100, dragCount: 1 })), null);
    assert.equal(
      watch.look(look({ ms: 150, dragCount: 1, pointer: inZone })),
      null,
    );
  });

  test('resting on the zone opens it only while it holds files', () => {
    const empty = new EdgeTrayWatch();
    for (let ms = 0; ms <= TRAY_HOVER_MS * 2; ms += 50) {
      assert.equal(empty.look(look({ ms, pointer: inZone })), null);
    }
    const held = new EdgeTrayWatch();
    assert.equal(held.look(look({ ms: 0, pointer: inZone, count: 2 })), null);
    assert.equal(
      held.look(look({ ms: TRAY_HOVER_MS - 1, pointer: inZone, count: 2 })),
      null,
    );
    assert.equal(
      held.look(look({ ms: TRAY_HOVER_MS, pointer: inZone, count: 2 })),
      'open',
    );
  });

  test('passing over the zone isn’t resting on it', () => {
    const watch = new EdgeTrayWatch();
    watch.look(look({ ms: 0, pointer: inZone, count: 2 }));
    watch.look(look({ ms: 200, count: 2 }));
    assert.equal(
      watch.look(look({ ms: TRAY_HOVER_MS + 100, pointer: inZone, count: 2 })),
      null,
    );
  });

  test('it closes once the pointer has been away a moment', () => {
    const watch = new EdgeTrayWatch();
    assert.equal(watch.look(look({ ms: 0, tray, pointer: inTray })), null);
    assert.equal(watch.look(look({ ms: 100, tray })), null);
    // Back in the zone: it starts again.
    assert.equal(watch.look(look({ ms: 200, tray, pointer: inZone })), null);
    assert.equal(watch.look(look({ ms: 300, tray })), null);
    assert.equal(watch.look(look({ ms: 300 + TRAY_LEAVE_MS - 1, tray })), null);
    assert.equal(watch.look(look({ ms: 300 + TRAY_LEAVE_MS, tray })), 'close');
  });

  test('held open (its menu, a drag out of it, its keys), it stays', () => {
    const watch = new EdgeTrayWatch();
    for (let ms = 0; ms < TRAY_LEAVE_MS * 3; ms += 100) {
      assert.equal(watch.look(look({ ms, tray, held: true })), null);
    }
  });

  test('it is looked at often only while something may happen', () => {
    const watch = new EdgeTrayWatch();
    assert.equal(watch.nextTick(look({})), TRAY_IDLE_TICK_MS);
    assert.equal(watch.nextTick(look({ buttons: 1 })), TRAY_TICK_MS);
    assert.equal(watch.nextTick(look({ tray })), TRAY_TICK_MS);
    assert.equal(watch.nextTick(look({ pointer: inZone })), TRAY_TICK_MS);
  });
});

/** The tray's window, keeping what it is asked. */
class FakeWindow implements EdgeTrayWindow {
  readonly pageId = 9;
  bounds: unknown = null;
  views: (EdgeTrayView | null)[] = [];
  shown: boolean | null = null;
  destroyed = false;
  dragged: string[][] = [];
  menus: {
    choices: EdgeTrayChoice[];
    picked: (id: string) => void;
    closed: () => void;
  }[] = [];
  shares: { paths: string[]; closed: () => void }[] = [];
  setBounds(bounds: unknown) {
    this.bounds = bounds;
  }
  send(view: EdgeTrayView | null) {
    this.views.push(view);
  }
  show(keys: boolean) {
    this.shown = keys;
  }
  hide() {
    this.shown = null;
  }
  destroy() {
    this.destroyed = true;
  }
  dragOut(paths: string[]) {
    this.dragged.push(paths);
  }
  menu(
    choices: EdgeTrayChoice[],
    picked: (id: string) => void,
    closed: () => void,
  ) {
    this.menus.push({ choices, picked, closed });
  }
  share(paths: string[], closed: () => void) {
    this.shares.push({ paths, closed });
  }
  last() {
    return this.views.at(-1);
  }
}

/** A tray on the notched display, with a fake drag, pointer and clock. */
function fakeTray(given: Partial<EdgeTrayDeps> = {}) {
  const told: string[] = [];
  const windows: FakeWindow[] = [];
  let lostKeys = () => {};
  let clock = 0;
  const timers: { fn: () => void; at: number; stopped: boolean }[] = [];
  const drag = { buttons: 0, dragCount: 0 };
  let pointer = { x: 700, y: 500 };
  const tray = new EdgeTray({
    make: (lost) => {
      lostKeys = lost;
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    pointer: () => pointer,
    display: () => NOTCHED,
    dragState: () => ({ ...drag }),
    icon: async (path) =>
      path.endsWith('.pdf') ? 'data:image/png;base64,UERG' : null,
    open: (path) => void told.push(`open:${path}`),
    reveal: (path) => void told.push(`reveal:${path}`),
    dropped: (paths) => void told.push(`dropped:${paths.join(',')}`),
    remove: (ids) => void told.push(`remove:${ids.join(',')}`),
    clear: () => void told.push('clear'),
    send: (ids, toolId) => void told.push(`send:${ids.join(',')}:${toolId}`),
    later: (fn, ms) => {
      const timer = { fn, at: clock + ms, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
    now: () => clock,
    ...given,
  });
  /** Moves the clock on, running each look that falls due. */
  const pass = (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const due = timers
        .filter((timer) => !timer.stopped && timer.at <= end)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.stopped = true;
      clock = due.at;
      due.fn();
    }
    clock = end;
  };
  const zone = trayZone(NOTCHED);
  return {
    tray,
    told,
    drag,
    pass,
    window: () => windows[0],
    windows,
    lostKeys: () => lostKeys(),
    pointAt: (at: { x: number; y: number }) => {
      pointer = at;
    },
    inZone: { x: zone.x + 20, y: 10 },
    inTray: { x: 700, y: 60 },
    away: { x: 100, y: 600 },
    pending: () => timers.filter((timer) => !timer.stopped).length,
  };
}

/** Lets icons being found arrive. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('the tray on screen', () => {
  let t: ReturnType<typeof fakeTray>;
  beforeEach(() => {
    t = fakeTray();
  });

  /** Drags something from below up to the zone. */
  const dragToZone = () => {
    t.pass(250);
    t.drag.buttons = 1;
    t.pass(250);
    t.drag.dragCount += 1;
    t.pass(100);
    t.pointAt(t.inZone);
    t.pass(100);
  };

  test('off, nothing is watched and nothing opens it', () => {
    t.tray.show();
    t.pass(5000);
    assert.equal(t.windows.length, 0);
    assert.equal(t.pending(), 0);
  });

  test('on, a drag to the top centre opens it there, without the keys', () => {
    t.tray.setState(holding());
    dragToZone();
    const window = t.window();
    assert.equal(window.shown, false);
    assert.deepEqual(window.bounds, trayBounds(NOTCHED, 0));
    assert.deepEqual(window.last(), { rows: [], keys: false });
    assert.equal(t.tray.isShown(), true);
  });

  test('files let go of on it are told to the core, from its page alone', () => {
    t.tray.setState(holding());
    // Not while it is closed.
    assert.equal(t.tray.droppedFrom(9, ['/Users/a/one.pdf']), false);
    dragToZone();
    assert.equal(t.tray.droppedFrom(3, ['/Users/a/one.pdf']), false);
    assert.equal(t.tray.droppedFrom(9, ['one.pdf']), false);
    assert.equal(
      t.tray.droppedFrom(9, ['/Users/a/one.pdf', '/Users/a/two.mov']),
      true,
    );
    assert.deepEqual(t.told, ['dropped:/Users/a/one.pdf,/Users/a/two.mov']);
  });

  test('what it holds is drawn by name and icon, and it grows to fit', async () => {
    t.tray.setState(holding());
    dragToZone();
    t.tray.setState(holding(PDF, MOVIE));
    await settle();
    const window = t.window();
    assert.deepEqual(window.bounds, trayBounds(NOTCHED, 2));
    assert.deepEqual(window.last(), {
      rows: [
        {
          id: 'a',
          name: 'Report.pdf',
          missing: false,
          icon: 'data:image/png;base64,UERG',
        },
        { id: 'b', name: 'Clip.mov', missing: false },
      ],
      keys: false,
    });
    assert.ok(
      !window.views.some((view) => JSON.stringify(view).includes('/Users/')),
    );
  });

  test('it closes once the pointer has gone, keeping what it holds', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.drag.buttons = 0;
    t.pointAt(t.inTray);
    t.pass(2000);
    assert.equal(t.tray.isShown(), true);
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS + 200);
    assert.equal(t.tray.isShown(), false);
    assert.equal(t.window().shown, null);
    // Its page is told to show nothing.
    assert.equal(t.window().last(), null);
    // Resting on the zone opens it again, as it holds a file.
    t.pointAt(t.inZone);
    t.pass(TRAY_HOVER_MS + 300);
    assert.equal(t.tray.isShown(), true);
  });

  test('a held file opens, drags out, and is taken out by id', () => {
    t.tray.setState(holding(PDF, MOVIE, GONE));
    dragToZone();
    assert.equal(t.tray.actFrom(9, { do: 'open', id: 'a' }), true);
    assert.equal(t.tray.actFrom(9, { do: 'dragOut', ids: ['a', 'b'] }), true);
    assert.equal(t.tray.actFrom(9, { do: 'remove', ids: ['c'] }), true);
    assert.equal(t.tray.actFrom(9, { do: 'clear' }), true);
    assert.deepEqual(t.window().dragged, [[PDF.path, MOVIE.path]]);
    assert.deepEqual(t.told, [`open:${PDF.path}`, 'remove:c', 'clear']);
  });

  test('a moved file that wasn’t found can’t be opened or dragged', () => {
    t.tray.setState(holding(GONE));
    dragToZone();
    assert.equal(t.tray.actFrom(9, { do: 'open', id: 'c' }), false);
    assert.equal(t.tray.actFrom(9, { do: 'dragOut', ids: ['c'] }), false);
    assert.deepEqual(t.told, []);
    assert.deepEqual(t.window().dragged, []);
  });

  test('what isn’t from its page, or isn’t of its rows, is refused', () => {
    t.tray.setState(holding(PDF));
    assert.equal(t.tray.actFrom(9, { do: 'open', id: 'a' }), false);
    dragToZone();
    assert.equal(t.tray.actFrom(4, { do: 'open', id: 'a' }), false);
    assert.equal(t.tray.actFrom(9, { do: 'open', id: 'z' }), false);
    assert.equal(t.tray.actFrom(9, { do: 'open', path: PDF.path }), false);
    assert.deepEqual(t.told, []);
  });

  test('dragging out keeps it open until the button is let go', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.drag.buttons = 1;
    t.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    t.drag.buttons = 0;
    t.pass(TRAY_LEAVE_MS + 200);
    assert.equal(t.tray.isShown(), false);
  });

  test('a row’s menu does what was picked, of the tray as it is then', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.actFrom(9, { do: 'menu', id: 'a' });
    const [menu] = t.window().menus;
    assert.deepEqual(menu.choices, edgeTrayMenu(PDF));
    // Open while it is: the pointer going doesn't close the tray.
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    menu.picked('reveal');
    menu.picked(sendChoice('compress-pdf'));
    // A tool it wasn't offered to isn't sent to.
    menu.picked(sendChoice('trim-video'));
    menu.picked('share');
    assert.deepEqual(
      t.window().shares.map((share) => share.paths),
      [[PDF.path]],
    );
    menu.closed();
    // The share menu is still open.
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    t.window().shares[0].closed();
    t.pass(TRAY_LEAVE_MS + 200);
    assert.equal(t.tray.isShown(), false);
    // Taken out meanwhile: its choices do nothing.
    t.tray.setState(holding());
    menu.picked('open');
    menu.picked('remove');
    assert.deepEqual(t.told, [`reveal:${PDF.path}`, 'send:a:compress-pdf']);
  });

  test('a row’s menu offers the recipes for its file, and runs one picked', async () => {
    const asked: string[] = [];
    const ran: string[] = [];
    const r = fakeTray({
      recipesFor: async (name) => {
        asked.push(name);
        return trayRecipesFor(trayRecipesOf(LISTED), name);
      },
      runRecipe: (ids, recipeId) => void ran.push(`${ids}:${recipeId}`),
    });
    r.tray.setState(holding(PDF, GONE));
    r.tray.show();
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    // Held open while the recipes are asked for.
    assert.equal(r.window().menus.length, 0);
    r.lostKeys();
    assert.equal(r.tray.isShown(), true);
    await settle();
    const [menu] = r.window().menus;
    assert.deepEqual(asked, ['Report.pdf']);
    assert.deepEqual(
      menu.choices,
      edgeTrayMenu(PDF, [
        { id: ANY_FILE, name: 'Archive' },
        { id: SMALL_PDF, name: 'PDF to Send' },
      ]),
    );
    menu.picked(recipeChoice(SMALL_PDF));
    // One it didn't offer, or that isn't a recipe's, is never run.
    menu.picked(recipeChoice(FOR_EMAIL));
    menu.picked('recipe:nothing');
    assert.deepEqual(ran, [`a:${SMALL_PDF}`]);
    // A file that can't be found isn't asked about, and runs nothing.
    r.tray.actFrom(9, { do: 'menu', id: 'c' });
    assert.deepEqual(asked, ['Report.pdf']);
    assert.deepEqual(r.window().menus[1].choices, edgeTrayMenu(GONE));
  });

  test('recipes that can’t be read leave the rest of the menu', async () => {
    const r = fakeTray({
      recipesFor: () => Promise.reject(new Error('The core went away')),
      runRecipe: () => assert.fail('nothing is run'),
    });
    r.tray.setState(holding(PDF));
    r.tray.show();
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    await settle();
    await settle();
    assert.deepEqual(r.window().menus[0].choices, edgeTrayMenu(PDF));
  });

  test('a core that doesn’t answer in time leaves the menu without recipes', async () => {
    const r = fakeTray({ recipesFor: () => new Promise(() => {}) });
    r.tray.setState(holding(PDF));
    r.tray.show();
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.pass(RECIPES_WAIT_MS);
    await settle();
    await settle();
    assert.deepEqual(r.window().menus[0].choices, edgeTrayMenu(PDF));
  });

  test('a row taken out while its recipes are asked for shows no menu', async () => {
    let answer: (recipes: { id: string; name: string }[]) => void = () => {};
    const r = fakeTray({
      recipesFor: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    r.tray.setState(holding(PDF));
    r.tray.show();
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.tray.setState(holding());
    answer([{ id: SMALL_PDF, name: 'PDF to Send' }]);
    await settle();
    assert.equal(r.window().menus.length, 0);
    // Nothing holds it open any more.
    r.lostKeys();
    assert.equal(r.tray.isShown(), false);
  });

  test('opened by the core, it takes the keys, and goes when they do', () => {
    t.tray.setState(holding(PDF));
    t.tray.show();
    assert.equal(t.window().shown, true);
    assert.equal(t.window().last()?.keys, true);
    // The pointer is far from it, but it stays while it has the keys.
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    t.lostKeys();
    assert.equal(t.tray.isShown(), false);
    // Esc, from its page, closes it too.
    t.tray.show();
    assert.equal(t.tray.actFrom(9, { do: 'hide' }), true);
    assert.equal(t.tray.isShown(), false);
  });

  test('its menu taking the keys doesn’t close it', () => {
    t.tray.setState(holding(PDF));
    t.tray.show();
    t.tray.actFrom(9, { do: 'menu', id: 'a' });
    t.lostKeys();
    assert.equal(t.tray.isShown(), true);
  });

  test('turned off, it closes and nothing is watched', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.setState({ on: false, items: [PDF] });
    assert.equal(t.tray.isShown(), false);
    assert.equal(t.pending(), 0);
    t.tray.show();
    assert.equal(t.tray.isShown(), false);
  });

  test('without the core, it is off; the launcher off, its window goes', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.off();
    assert.equal(t.tray.isShown(), false);
    assert.equal(t.pending(), 0);
    t.tray.destroy();
    assert.equal(t.window().destroyed, true);
  });

  test('without the drag’s state, no drag opens it', () => {
    const blind = fakeTray({ dragState: () => null });
    blind.tray.setState(holding());
    blind.pointAt(blind.inZone);
    blind.pass(5000);
    assert.equal(blind.tray.isShown(), false);
  });

  test('an icon that isn’t a small PNG isn’t drawn', async () => {
    const odd = fakeTray({ icon: async () => 'file:///Users/a/icon.png' });
    odd.tray.setState(holding(PDF));
    odd.tray.show();
    await settle();
    assert.deepEqual(odd.window().last()?.rows, [
      { id: 'a', name: 'Report.pdf', missing: false },
    ]);
  });
});
