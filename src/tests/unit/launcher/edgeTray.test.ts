// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray: what the core may say of it, the hot zone with and
// without a notch, where the tray goes, when a drag opens it and the
// pointer closes it, what its page may ask; and the tray on screen, with a
// fake window, fake displays, a fake drag and a fake clock.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  launcherMethodNames,
  launcherTopicNames,
} from 'offlane-core/shared/core/launcherApi';
import { FILE_KINDS } from 'offlane-core/shared/fileKinds';
import {
  addedNote,
  addToTray,
  type EdgeTrayItem,
  type EdgeTrayState,
  MAX_TRAY_ITEMS,
  trayState,
} from 'offlane-core/shared/launcher/edgeTray';

import {
  EdgeTray,
  RECIPES_WAIT_MS,
  type EdgeTrayDeps,
  type EdgeTrayWindow,
} from '../../../main/launcher/screen/edgeTray';
import {
  DRAG_REACH,
  EDGE_TRAY_EMPTY,
  EDGE_TRAY_METHODS,
  EDGE_TRAY_TOPIC,
  type EdgeTrayChoice,
  type EdgeTrayView,
  EdgeTrayWatch,
  MAX_TRAY_DROP,
  MENU_BAR,
  NOTCH_WIDTH,
  TRAY_FOOT,
  TRAY_GAP,
  TRAY_HELD_NOTE,
  TRAY_HOVER_MS,
  TRAY_IDLE_TICK_MS,
  TRAY_LEAVE_MS,
  TRAY_NOTE_MS,
  TRAY_PAD,
  TRAY_REST_MS,
  TRAY_REST_REACH,
  TRAY_ROW,
  TRAY_ROWS,
  TRAY_TICK_MS,
  TRAY_WIDTH,
  type TrayDisplay,
  type TrayRect,
  type TrayLook,
  ZONE_MARGIN,
  addedRow,
  droppedPathsOf,
  edgeTrayActOf,
  edgeTrayMenu,
  edgeTrayRows,
  edgeTrayStateOf,
  isIn,
  menuBarHeight,
  nameParts,
  recipeChoice,
  recipeOfChoice,
  TRAY_RECIPES,
  trayBounds,
  trayDragZone,
  trayNoteOf,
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

/** A file as the core keeps it. */
const kept = (id: string, path: string, folder = false): EdgeTrayItem => ({
  id,
  path,
  folder,
  added: 1_700_000_000_000,
  dev: '16777234',
  ino: `${path.length}${id.charCodeAt(0)}`,
});

const PDF = kept('a', '/Users/a/Documents/Report.pdf');
const MOVIE = kept('b', '/Users/a/Movies/Clip.mov');
const WORK = kept('c', '/Users/a/Work', true);

/** The tray holding these, as the core itself says it. */
const holding = (...items: EdgeTrayItem[]): EdgeTrayState => trayState(items);

/** An answer as it comes over the core's connection. */
const sent = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('the core’s own word of the tray', () => {
  test('every row the core tells is read, as it is', () => {
    const items = [
      PDF,
      MOVIE,
      WORK,
      kept('d', '/Users/a/Song.mp3'),
      kept('e', '/Users/a/Photo.HEIC'),
      kept('f', '/Users/a/Notes.docx'),
      kept('g', '/Users/a/archive'),
      kept('A_-9'.repeat(8), `/Users/a/${'n'.repeat(255)}`),
    ];
    const state = edgeTrayStateOf(sent(trayState(items)));
    assert.deepEqual(state, trayState(items));
    assert.equal(edgeTrayRows(state!).length, items.length);
  });

  test('so is a full one, and an empty one', () => {
    const full = Array.from({ length: MAX_TRAY_ITEMS }, (_, i) =>
      kept(`m${i}`, `/Users/a/${i}.mov`),
    );
    const state = edgeTrayStateOf(sent(trayState(full)));
    assert.equal(state?.items.length, MAX_TRAY_ITEMS);
    assert.equal(state?.full, true);
    assert.deepEqual(edgeTrayStateOf(sent(trayState([]))), EDGE_TRAY_EMPTY);
  });

  test('its topic and every method used are the core’s', () => {
    assert.ok(launcherTopicNames.includes(EDGE_TRAY_TOPIC));
    for (const method of Object.values(EDGE_TRAY_METHODS)) {
      assert.ok(launcherMethodNames.includes(method), method);
    }
  });

  test('its note of files added is read, and nothing else is one', () => {
    for (const [added, left] of [
      [1, 0],
      [3, 0],
      [0, 2],
    ]) {
      const note = addedNote(added, left);
      assert.ok(note);
      assert.equal(trayNoteOf(sent({ ...holding(PDF), note })), note);
    }
    for (const answer of [
      { items: 'none', full: false },
      { note: 7 },
      { note: ' ' },
      null,
      'a',
    ]) {
      assert.equal(trayNoteOf(answer), null);
    }
    assert.equal(trayNoteOf({ note: 'a'.repeat(5000) })?.length, 200);
  });

  test('files it held already are said to be, and of several only the new are counted', () => {
    // As the core answers: it says nothing of files it had.
    assert.equal(addedNote(0, 0), null);
    assert.equal(trayNoteOf(sent(holding(PDF, MOVIE))), TRAY_HELD_NOTE);
    // One held already, let go of with two that weren't.
    const { items, added, left } = addToTray(
      [PDF],
      [{ ...PDF, id: 'z' }, MOVIE, WORK],
    );
    const note = addedNote(added, left);
    assert.equal(
      trayNoteOf(sent({ ...trayState(items), ...(note && { note }) })),
      'Added 2 files',
    );
  });
});

describe('what the core may say of the tray', () => {
  const [entry] = holding(PDF).items;
  const saying = (...items: unknown[]) => ({ items, full: false });

  test('a tray is taken with what it names, and nothing else', () => {
    assert.deepEqual(
      edgeTrayStateOf({
        ...saying({ ...entry, path: PDF.path, size: 12 }),
        extra: 'kept?',
      }),
      holding(PDF),
    );
  });

  test('a kind of file not known here is any other file', () => {
    assert.ok(!(FILE_KINDS as readonly string[]).includes('hologram'));
    assert.equal(
      edgeTrayStateOf(saying({ ...entry, kind: 'hologram' }))?.items[0].kind,
      'file',
    );
  });

  test('anything else is refused whole', () => {
    const refused: unknown[] = [
      null,
      [],
      { items: [] },
      { items: [], full: 'no' },
      { full: false },
      saying(entry, entry),
      saying(null),
      saying({ ...entry, id: '' }),
      saying({ ...entry, id: '../a' }),
      saying({ ...entry, id: 'a'.repeat(33) }),
      saying({ ...entry, name: '' }),
      saying({ ...entry, name: 'a'.repeat(1025) }),
      saying({ ...entry, kind: 7 }),
      saying({ ...entry, folder: 'no' }),
      saying({ ...entry, added: -1 }),
      saying({ ...entry, added: 1.5 }),
      saying(
        ...Array.from({ length: MAX_TRAY_ITEMS + 1 }, (_, i) => ({
          ...entry,
          id: `m${i}`,
        })),
      ),
    ];
    for (const data of refused) {
      assert.equal(edgeTrayStateOf(data), null, JSON.stringify(data));
    }
  });
});

describe('what the tray’s page is told', () => {
  test('each file’s name and kind, and whether it is a folder', () => {
    assert.deepEqual(edgeTrayRows(holding(PDF, MOVIE, WORK)), [
      { id: 'a', name: 'Report.pdf', kind: 'pdf', folder: false },
      { id: 'b', name: 'Clip.mov', kind: 'video', folder: false },
      { id: 'c', name: 'Work', kind: 'file', folder: true },
    ]);
  });
});

describe('a name in a row', () => {
  test('a long one is parted before its ending, which is never cut', () => {
    assert.deepEqual(nameParts('Quarterly report for the board-v3.pdf'), [
      'Quarterly report for the boar',
      'd-v3.pdf',
    ]);
    assert.deepEqual(nameParts('A folder with rather a long name 2026'), [
      'A folder with rather a long name ',
      '2026',
    ]);
  });

  test('a short one is whole', () => {
    assert.deepEqual(nameParts('Report.pdf'), ['Report.pdf', '']);
    assert.deepEqual(nameParts('a'.repeat(16)), ['a'.repeat(16), '']);
  });

  test('one with letters written from the right is whole, to keep its order', () => {
    for (const name of [
      '\u05d3\u05d5\u05d7 my-quarterly-report-v3.pdf',
      `${'\u0645'.repeat(30)}.pdf`,
    ]) {
      assert.deepEqual(nameParts(name), [name, '']);
    }
  });

  test('nothing is lost, no letter is parted from its accent, and it is one line', () => {
    // An accent of its own, as macOS keeps one, right where it is parted.
    const accented = `${'n'.repeat(30)}e\u0301abcd.pdf`;
    for (const name of [
      accented,
      `${'n'.repeat(30)}e\u0301bcd.pdf`,
      `${'🧑‍🧑‍🧒'.repeat(12)}.mov`,
    ]) {
      const [start, end] = nameParts(name);
      assert.equal(start + end, name);
      assert.doesNotMatch(end, /^[\u0301\u200d]/);
    }
    assert.deepEqual(nameParts('two\nlines.txt'), ['two lines.txt', '']);
  });
});

describe('the row brought into view', () => {
  const rows = (...items: EdgeTrayItem[]) => edgeTrayRows(holding(...items));

  test('is the last one added', () => {
    assert.equal(addedRow(rows(PDF), rows(PDF, MOVIE, WORK)), 'c');
    assert.equal(addedRow([], rows(PDF)), 'a');
  });

  test('is none as the tray first shows, or when nothing was added', () => {
    assert.equal(addedRow(null, rows(PDF, MOVIE)), null);
    assert.equal(addedRow(rows(PDF, MOVIE), rows(PDF, MOVIE)), null);
    assert.equal(addedRow(rows(PDF, MOVIE), rows(MOVIE)), null);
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
      [7],
      ['/a/../etc/passwd'],
      Array.from({ length: MAX_TRAY_DROP + 1 }, (_, i) => `/a/${i}`),
    ]) {
      assert.equal(droppedPathsOf(value), null, JSON.stringify(value));
    }
  });

  test('one the tray can’t keep is left out, and the rest are taken', () => {
    assert.deepEqual(
      droppedPathsOf(['/a/one.pdf', '/a/Icon\r', 7, '/a/../b', 'c']),
      ['/a/one.pdf'],
    );
  });

  test('more than the tray holds is the core’s to answer', () => {
    const many = Array.from(
      { length: MAX_TRAY_ITEMS + 1 },
      (_, i) => `/a/${i}`,
    );
    assert.equal(droppedPathsOf(many)?.length, many.length);
  });

  test('it asks only of rows it shows', () => {
    const state = holding(PDF, WORK);
    assert.deepEqual(edgeTrayActOf({ do: 'open', id: 'a', x: 1 }, state), {
      do: 'open',
      id: 'a',
    });
    assert.deepEqual(edgeTrayActOf({ do: 'dragOut', ids: ['a', 'a'] }, state), {
      do: 'dragOut',
      ids: ['a'],
    });
    assert.deepEqual(edgeTrayActOf({ do: 'remove', ids: ['c'] }, state), {
      do: 'remove',
      ids: ['c'],
    });
    assert.deepEqual(edgeTrayActOf({ do: 'menu', id: 'c' }, state), {
      do: 'menu',
      id: 'c',
    });
    assert.deepEqual(edgeTrayActOf({ do: 'clear' }, state), { do: 'clear' });
    for (const value of [
      { do: 'open', id: 'z' },
      { do: 'open' },
      { do: 'dragOut', ids: ['a', 'z'] },
      { do: 'dragOut', ids: [] },
      { do: 'remove', ids: ['z'] },
      { do: 'remove', ids: 'a' },
      { do: 'remove', ids: Array.from({ length: 101 }, () => 'a') },
      { do: 'menu', id: 7 },
      { do: 'delete', ids: ['a'] },
      { do: 'open', path: PDF.path },
      'clear',
      null,
    ]) {
      assert.equal(edgeTrayActOf(value, state), null, JSON.stringify(value));
    }
    // Something dragged over it that it can't take, holding files or not.
    for (const one of [state, holding()]) {
      assert.deepEqual(edgeTrayActOf({ do: 'notFiles', id: 'a' }, one), {
        do: 'notFiles',
      });
    }
    // Nothing to clear.
    assert.equal(edgeTrayActOf({ do: 'clear' }, holding()), null);
  });
});

describe('a row’s menu', () => {
  const labels = (choices: EdgeTrayChoice[]) =>
    choices.map(({ label }) => label);

  test('a file can be opened, shown, shared, sent and taken out', () => {
    assert.deepEqual(labels(edgeTrayMenu()), [
      'Open',
      'Show in Finder',
      'Share…',
      'Send to a Tool',
      'Remove from Tray',
    ]);
  });

  test('the recipes that take a file are offered under Run Recipe', () => {
    const menu = edgeTrayMenu([{ id: SMALL_PDF, name: 'PDF to Send' }]);
    assert.deepEqual(labels(menu), [
      'Open',
      'Show in Finder',
      'Share…',
      'Send to a Tool',
      'Run Recipe',
      'Remove from Tray',
    ]);
    assert.deepEqual(menu[4].submenu, [
      { id: recipeChoice(SMALL_PDF), label: 'PDF to Send' },
    ]);
    assert.equal(recipeOfChoice(recipeChoice(SMALL_PDF)), SMALL_PDF);
    // Only a recipe's id is one: nothing else is run.
    assert.equal(recipeOfChoice('recipe:'), null);
    assert.equal(recipeOfChoice('recipe:../../x'), null);
    assert.equal(recipeOfChoice('tool'), null);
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

describe('the hot zone for a drag', () => {
  const displays = { NOTCHED, PLAIN, HIDDEN_BAR };

  test('it is the hot zone, reaching below the menu bar', () => {
    const width = NOTCH_WIDTH + 2 * ZONE_MARGIN;
    assert.ok(DRAG_REACH >= 40 && DRAG_REACH <= 60);
    assert.deepEqual(trayDragZone(NOTCHED), {
      x: (1512 - width) / 2,
      y: 0,
      width,
      height: 38 + DRAG_REACH,
    });
    // Without a notch, on a second display higher up.
    assert.deepEqual(trayDragZone(PLAIN), {
      x: 1512 + (1920 - width) / 2,
      y: -200,
      width,
      height: 25 + DRAG_REACH,
    });
    assert.equal(trayDragZone(HIDDEN_BAR).height, MENU_BAR + DRAG_REACH);
  });

  test('below the space over the tray, all of it has the tray under it, even empty', () => {
    for (const [name, display] of Object.entries(displays)) {
      const zone = trayDragZone(display);
      const tray = trayBounds(display, 0);
      for (const x of [zone.x, zone.x + zone.width - 1]) {
        for (let y = tray.y; y < zone.y + zone.height; y += 1) {
          assert.ok(isIn({ x, y }, tray), `${name} ${x},${y}`);
        }
      }
    }
  });

  test('the tray’s top is clear of where macOS opened Mission Control', () => {
    // A file resting 27 points down, on a display with a low menu bar, did.
    for (const [name, display] of Object.entries(displays)) {
      assert.ok(trayBounds(display, 0).y - display.bounds.y > 27, name);
    }
  });
});

describe('where the tray goes', () => {
  test('a little under the menu bar, in the middle, a row each', () => {
    const bounds = trayBounds(NOTCHED, 3);
    assert.deepEqual(bounds, {
      x: (1512 - TRAY_WIDTH) / 2,
      y: 38 + TRAY_GAP,
      width: TRAY_WIDTH,
      height: 2 * TRAY_PAD + 3 * TRAY_ROW + TRAY_FOOT,
    });
    assert.equal(trayBounds(PLAIN, 1).y, -175 + TRAY_GAP);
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
    dragZone: trayDragZone(NOTCHED),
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

  /** A watch with a drag under way, far below. */
  const dragged = () => {
    const watch = new EdgeTrayWatch();
    watch.look(look({ ms: 0 }));
    watch.look(look({ ms: 50, buttons: 1, dragCount: 1 }));
    return watch;
  };
  const drag = { buttons: 1, dragCount: 1 };
  /** Below the menu bar, in the drag's zone alone. */
  const low = { x: 700, y: zone.height + 40 };

  test('a drag that rests below the menu bar opens it, before the screen’s edge', () => {
    const watch = dragged();
    for (let ms = 100; ms < 100 + TRAY_REST_MS; ms += 50) {
      // Never quite still, as a hand isn't.
      const pointer = { x: low.x + (ms % 100) / 10, y: low.y };
      assert.equal(watch.look(look({ ...drag, ms, pointer })), null);
    }
    assert.equal(
      watch.look(look({ ...drag, ms: 100 + TRAY_REST_MS, pointer: low })),
      'open',
    );
  });

  test('a drag that only passes there opens nothing', () => {
    const watch = dragged();
    let ms = 100;
    // Across all of it and back, a little further each look than a rest is.
    for (const way of [1, -1]) {
      const from = way === 1 ? zone.x : zone.x + zone.width - 1;
      for (let gone = 0; gone < zone.width; gone += TRAY_REST_REACH + 1) {
        const pointer = { x: from + way * gone, y: low.y };
        assert.equal(watch.look(look({ ...drag, ms, pointer })), null);
        ms += 50;
      }
      // Out of it, and in again: the rest starts again.
      assert.equal(watch.look(look({ ...drag, ms })), null);
      ms += 50;
    }
  });

  test('nothing but a drag opens it there', () => {
    // The pointer alone, and a window moved by its title.
    for (const buttons of [0, 1]) {
      const watch = new EdgeTrayWatch();
      watch.look(look({ ms: 0 }));
      for (let ms = 50; ms < 2000; ms += 50) {
        assert.equal(
          watch.look(look({ ms, buttons, pointer: low, count: 3 })),
          null,
        );
      }
    }
  });

  test('a drag turned away opens it no more, and the next one does', () => {
    const watch = dragged();
    watch.turnAway();
    for (let ms = 100; ms < 1000; ms += 50) {
      const pointer = ms % 100 ? low : inZone;
      assert.equal(watch.look(look({ ...drag, ms, pointer })), null);
    }
    watch.look(look({ ms: 1000, dragCount: 1 }));
    assert.equal(
      watch.look(look({ ms: 1050, buttons: 1, dragCount: 2, pointer: inZone })),
      'open',
    );
  });

  test('between the menu bar and the tray, it stays', () => {
    const watch = new EdgeTrayWatch();
    const between = { x: 700, y: tray.y - 1 };
    assert.equal(isIn(between, zone) || isIn(between, tray), false);
    for (let ms = 0; ms < TRAY_LEAVE_MS * 3; ms += 100) {
      assert.equal(watch.look(look({ ms, tray, pointer: between })), null);
    }
  });

  test('at the top of another display, it closes, and a drag opens it there', () => {
    const there = {
      zone: trayZone(PLAIN),
      dragZone: trayDragZone(PLAIN),
      pointer: { x: 1512 + 960, y: -200 + 25 + 40 },
    };
    for (const pressed of [{}, drag]) {
      const watch = dragged();
      let ms = 100;
      let step = null;
      for (; step === null && ms < 5000; ms += 50) {
        step = watch.look(look({ ...pressed, ...there, ms, tray }));
      }
      assert.equal(step, 'close');
    }
    const watch = dragged();
    watch.look(look({ ...drag, ...there, ms: 100 }));
    assert.equal(
      watch.look(look({ ...drag, ...there, ms: 100 + TRAY_REST_MS })),
      'open',
    );
  });

  test('in the hot zone of another display, it closes too, and opens there', () => {
    const there = {
      zone: trayZone(PLAIN),
      dragZone: trayDragZone(PLAIN),
      pointer: { x: 1512 + 960, y: -195 },
    };
    for (const pressed of [{}, drag]) {
      const watch = dragged();
      let step = null;
      let ms = 100;
      for (; step === null && ms < 5000; ms += 50) {
        step = watch.look(look({ ...pressed, ...there, ms, tray }));
      }
      assert.equal(step, 'close');
    }
    assert.equal(dragged().look(look({ ...drag, ...there, ms: 100 })), 'open');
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

  test('held open (its menu, a drag out of it), it stays', () => {
    const watch = new EdgeTrayWatch();
    for (let ms = 0; ms < TRAY_LEAVE_MS * 3; ms += 100) {
      assert.equal(watch.look(look({ ms, tray, held: true })), null);
    }
  });

  /** Looks every 50 ms from `from` to `to`, each to say nothing. */
  const stays = (
    watch: EdgeTrayWatch,
    from: number,
    to: number,
    given: Partial<TrayLook>,
  ) => {
    for (let ms = from; ms <= to; ms += 50) {
      assert.equal(watch.look(look({ tray, ...given, ms })), null, `${ms} ms`);
    }
  };
  /** A watch whose drag opened the tray, at 100 ms. */
  const openedByDrag = () => {
    const watch = dragged();
    assert.equal(
      watch.look(look({ ...drag, ms: 100, pointer: inZone })),
      'open',
    );
    return watch;
  };
  /** The top centre of the other display. */
  const there = {
    zone: trayZone(PLAIN),
    dragZone: trayDragZone(PLAIN),
    pointer: { x: 1512 + 960, y: -200 },
  };

  test('the drag that opened it keeps it, for as long as it is held', () => {
    const watch = openedByDrag();
    stays(watch, 150, 5150, drag);
    // Back on it, let go of there: it stays as it does today.
    stays(watch, 5200, 5300, { ...drag, pointer: inTray });
    stays(watch, 5350, 7350, { dragCount: 1, pointer: inTray });
  });

  test('so does one that rested below the menu bar to open it', () => {
    const watch = dragged();
    watch.look(look({ ...drag, ms: 100, pointer: low }));
    assert.equal(
      watch.look(look({ ...drag, ms: 100 + TRAY_REST_MS, pointer: low })),
      'open',
    );
    stays(watch, 300, 5300, drag);
  });

  test('let go of away from it, it closes a moment after that', () => {
    const watch = openedByDrag();
    stays(watch, 150, 3000, drag);
    const up = { dragCount: 1 };
    stays(watch, 3050, 3050 + TRAY_LEAVE_MS - 50, up);
    assert.equal(
      watch.look(look({ ...up, ms: 3050 + TRAY_LEAVE_MS, tray })),
      'close',
    );
  });

  test('a drag that touches the edge over an open tray keeps it', () => {
    // Open already, as the pointer rested there before the drag.
    const watch = dragged();
    watch.look(look({ ...drag, ms: 100, tray, pointer: { x: 756, y: 0 } }));
    stays(watch, 150, 5150, drag);
  });

  test('one that never came to its zone doesn’t', () => {
    const watch = dragged();
    stays(watch, 100, 100, { ...drag, pointer: inTray });
    stays(watch, 150, 150 + TRAY_LEAVE_MS - 50, drag);
    assert.equal(
      watch.look(look({ ...drag, ms: 150 + TRAY_LEAVE_MS, tray })),
      'close',
    );
  });

  test('a drag turned away no longer keeps it', () => {
    const watch = openedByDrag();
    stays(watch, 150, 1000, drag);
    watch.turnAway();
    // Closed by then; were it not, nothing would keep it.
    stays(watch, 1050, 1050 + TRAY_LEAVE_MS - 50, drag);
    assert.equal(
      watch.look(look({ ...drag, ms: 1050 + TRAY_LEAVE_MS, tray })),
      'close',
    );
    assert.equal(
      watch.look(look({ ...drag, ms: 2000, pointer: inZone })),
      null,
    );
  });

  test('taken on to the top of another display, it opens there, and is kept there', () => {
    const watch = openedByDrag();
    // Elsewhere on the other display, the tray stays where it is.
    stays(watch, 150, 2000, {
      ...drag,
      ...there,
      pointer: { x: 2400, y: 400 },
    });
    assert.equal(
      watch.look(look({ ...drag, ...there, ms: 2050, tray })),
      'open',
    );
    const moved = trayBounds(PLAIN, 1);
    stays(watch, 2100, 4000, { ...drag, ...there, tray: moved });
    stays(watch, 4050, 6000, { ...drag, tray: moved });
    // And back again.
    assert.equal(
      watch.look(look({ ...drag, ms: 6050, tray: moved, pointer: inZone })),
      'open',
    );
  });

  test('below the menu bar of another display, it opens there only once rested', () => {
    const watch = openedByDrag();
    const lower = { ...there, pointer: { x: 1512 + 960, y: -200 + 25 + 40 } };
    stays(watch, 150, 150, { ...drag, ...lower });
    // Gone and come back: the rest starts again.
    stays(watch, 200, 1000, drag);
    stays(watch, 1050, 1050 + TRAY_REST_MS - 50, { ...drag, ...lower });
    assert.equal(
      watch.look(look({ ...drag, ...lower, ms: 1050 + TRAY_REST_MS, tray })),
      'open',
    );
  });

  test('a rest there isn’t carried over to the next drag', () => {
    const watch = openedByDrag();
    const lower = { ...there, pointer: { x: 1512 + 960, y: -200 + 25 + 40 } };
    stays(watch, 150, 150, { ...drag, ...lower });
    // Let go of there, and the tray closes.
    stays(watch, 200, 850, { dragCount: 1, ...lower });
    assert.equal(
      watch.look(look({ buttons: 1, dragCount: 1, ...lower, ms: 900, tray })),
      'close',
    );
    const next = { buttons: 1, dragCount: 2, ...lower };
    stays(watch, 950, 950 + TRAY_REST_MS - 50, { ...next, tray: null });
    assert.equal(watch.look(look({ ...next, ms: 950 + TRAY_REST_MS })), 'open');
  });

  test('a drag out of it stays with it, over the top of another display too', () => {
    const watch = openedByDrag();
    stays(watch, 150, 2000, { ...drag, ...there, held: true });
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
  shown = false;
  destroyed = false;
  dragged: { paths: string[]; still: () => boolean }[] = [];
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
  show() {
    this.shown = true;
  }
  hide() {
    this.shown = false;
  }
  destroy() {
    this.destroyed = true;
  }
  dragOut(paths: string[], still: () => boolean) {
    this.dragged.push({ paths, still });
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
  let looks = 0;
  let clock = 0;
  const timers: { fn: () => void; at: number; stopped: boolean }[] = [];
  const drag = { buttons: 0, dragCount: 0 };
  let pointer = { x: 700, y: 500 };
  const tray = new EdgeTray({
    make: () => {
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    pointer: () => pointer,
    display: () => NOTCHED,
    dragState: () => ({ ...drag }),
    refresh: () => {
      looks += 1;
    },
    add: async (paths) => {
      told.push(`add:${paths.join(',')}`);
      return addedNote(paths.length, 0);
    },
    remove: (ids) => void told.push(`remove:${ids.join(',')}`),
    clear: () => void told.push('clear'),
    act: (action, ids) => void told.push(`${action}:${ids.join(',')}`),
    files: async (action, ids) => {
      told.push(`${action}:${ids.join(',')}`);
      return [PDF, MOVIE, WORK]
        .filter(({ id }) => ids.includes(id))
        .map(({ path }) => path);
    },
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
    looks: () => looks,
    pointAt: (at: { x: number; y: number }) => {
      pointer = at;
    },
    inZone: { x: zone.x + 20, y: 10 },
    inTray: { x: 700, y: 60 },
    away: { x: 100, y: 600 },
    pending: () => timers.filter((timer) => !timer.stopped).length,
  };
}

/** Lets what the core was asked for arrive. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Opens a tray that holds files, as the pointer resting there does. */
const opened = (r: ReturnType<typeof fakeTray>) => {
  r.pointAt(r.inZone);
  r.pass(TRAY_HOVER_MS + 300);
  assert.equal(r.tray.isShown(), true);
};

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
    t.pointAt(t.inZone);
    t.pass(5000);
    assert.equal(t.windows.length, 0);
    assert.equal(t.pending(), 0);
  });

  test('on, a drag to the top centre opens it there', () => {
    t.tray.setState(holding());
    dragToZone();
    const window = t.window();
    assert.equal(window.shown, true);
    assert.deepEqual(window.bounds, trayBounds(NOTCHED, 0));
    assert.deepEqual(window.last(), { rows: [] });
    assert.equal(t.tray.isShown(), true);
  });

  test('a drag resting below the menu bar opens it under the pointer', () => {
    t.tray.setState(holding());
    t.pass(250);
    t.drag.buttons = 1;
    t.pass(250);
    assert.equal(t.windows.length, 0);
    t.drag.dragCount += 1;
    t.pass(100);
    // Its window is made as the drag begins, and shows only once wanted.
    assert.equal(t.windows.length, 1);
    assert.equal(t.window().shown, false);
    const pointer = { x: 700, y: 80 };
    t.pointAt(pointer);
    t.pass(TRAY_REST_MS + 100);
    assert.equal(t.window().shown, true);
    assert.ok(isIn(pointer, t.window().bounds as TrayRect));
    assert.equal(t.windows.length, 1);
  });

  test('a drag of something else closes it, until that is let go', () => {
    t.tray.setState(holding());
    dragToZone();
    assert.equal(t.tray.actFrom(3, { do: 'notFiles' }), false);
    assert.equal(t.tray.actFrom(9, { do: 'notFiles' }), true);
    assert.equal(t.tray.isShown(), false);
    t.pass(1000);
    assert.equal(t.tray.isShown(), false);
    t.pointAt(t.away);
    t.drag.buttons = 0;
    t.pass(250);
    dragToZone();
    assert.equal(t.tray.isShown(), true);
  });

  test('resting on the top centre opens it with what it holds', () => {
    t.tray.setState(holding(PDF, WORK));
    t.pointAt(t.inZone);
    t.pass(TRAY_HOVER_MS + 300);
    assert.equal(t.tray.isShown(), true);
    assert.deepEqual(t.window().last(), {
      rows: edgeTrayRows(holding(PDF, WORK)),
    });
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
    assert.deepEqual(t.told, ['add:/Users/a/one.pdf,/Users/a/two.mov']);
  });

  test('what the core says of files added is shown for a moment', async () => {
    t.tray.setState(holding());
    dragToZone();
    t.tray.droppedFrom(9, ['/Users/a/one.pdf']);
    // The core says what it now holds, then answers.
    t.tray.setState(holding(PDF));
    await settle();
    const rows = edgeTrayRows(holding(PDF));
    assert.deepEqual(t.window().last(), { rows, note: 'Added 1 file' });
    t.pass(TRAY_NOTE_MS);
    assert.deepEqual(t.window().last(), { rows });
    // Said of the tray as it was: gone once that changes.
    t.tray.droppedFrom(9, ['/Users/a/two.mov']);
    await settle();
    assert.equal(t.window().last()?.note, 'Added 1 file');
    t.tray.setState(holding());
    assert.deepEqual(t.window().last(), { rows: [] });
  });

  test('each time it opens, the core looks for its files again', () => {
    t.tray.setState(holding(PDF));
    assert.equal(t.looks(), 0);
    opened(t);
    assert.equal(t.looks(), 1);
    // What the core then says is drawn, and asks for nothing more.
    t.tray.setState(holding());
    t.pass(1000);
    assert.equal(t.looks(), 1);
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS + 300);
    assert.equal(t.tray.isShown(), false);
    dragToZone();
    assert.equal(t.looks(), 2);
  });

  test('it is cleared only when that is asked twice', () => {
    const clear = () => t.tray.actFrom(9, { do: 'clear' });
    t.tray.setState(holding(PDF, MOVIE));
    opened(t);
    assert.equal(clear(), true);
    assert.deepEqual(t.told, []);
    assert.equal(t.window().last()?.note, 'Click again to clear the tray');
    // Asked again once that has gone, it is the first time again.
    t.pass(TRAY_NOTE_MS);
    assert.equal(t.window().last()?.note, undefined);
    clear();
    assert.deepEqual(t.told, []);
    // So it is once what the tray holds has changed.
    t.tray.setState(holding(PDF));
    clear();
    assert.deepEqual(t.told, []);
    clear();
    assert.deepEqual(t.told, ['clear']);
    assert.equal(t.window().last()?.note, undefined);
  });

  test('another note isn’t taken for being asked to clear it', async () => {
    t.tray.setState(holding(PDF));
    opened(t);
    t.tray.actFrom(9, { do: 'clear' });
    t.tray.droppedFrom(9, ['/Users/a/one.pdf']);
    await settle();
    t.tray.actFrom(9, { do: 'clear' });
    assert.deepEqual(t.told, ['add:/Users/a/one.pdf']);
  });

  test('a note that comes once it has closed isn’t kept for its next show', async () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.droppedFrom(9, ['/Users/a/one.pdf']);
    t.tray.hide();
    await settle();
    assert.equal(t.window().last(), null);
    dragToZone();
    assert.equal(t.window().last()?.note, undefined);
  });

  test('what it holds is drawn by name, and it grows to fit', () => {
    t.tray.setState(holding());
    dragToZone();
    t.tray.setState(holding(PDF, MOVIE));
    const window = t.window();
    assert.deepEqual(window.bounds, trayBounds(NOTCHED, 2));
    assert.deepEqual(window.last(), {
      rows: edgeTrayRows(holding(PDF, MOVIE)),
    });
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
    assert.equal(t.window().shown, false);
    // Its page is told to show nothing.
    assert.equal(t.window().last(), null);
    // Resting on the zone opens it again, as it holds a file.
    t.pointAt(t.inZone);
    t.pass(TRAY_HOVER_MS + 300);
    assert.equal(t.tray.isShown(), true);
  });

  test('a held file opens, drags out, and is taken out by id', async () => {
    t.tray.setState(holding(PDF, MOVIE, WORK));
    dragToZone();
    assert.equal(t.tray.actFrom(9, { do: 'open', id: 'a' }), true);
    assert.equal(t.tray.actFrom(9, { do: 'dragOut', ids: ['a', 'b'] }), true);
    assert.equal(t.tray.actFrom(9, { do: 'remove', ids: ['c'] }), true);
    assert.deepEqual(t.told, ['open:a', 'drag:a,b', 'remove:c']);
    // Dragged once the core has said where the files are.
    await settle();
    assert.deepEqual(
      t.window().dragged.map(({ paths }) => paths),
      [[PDF.path, MOVIE.path]],
    );
    // Its page is never told.
    assert.ok(!JSON.stringify(t.window().views).includes('/Users/'));
  });

  test('a row let go of before its file is known isn’t dragged', async () => {
    t.tray.setState(holding(PDF, MOVIE));
    dragToZone();
    t.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    t.drag.buttons = 0;
    await settle();
    assert.deepEqual(t.window().dragged, []);
    // Nor is one the window was still getting ready to drag, once another
    // is, or the tray has closed.
    t.drag.buttons = 1;
    t.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    await settle();
    t.tray.actFrom(9, { do: 'dragOut', ids: ['b'] });
    await settle();
    const [first, second] = t.window().dragged;
    assert.equal(first.still(), false);
    assert.equal(second.still(), true);
    t.tray.hide();
    assert.equal(second.still(), false);
  });

  test('one let go of doesn’t begin on a later press, however late it is known', async () => {
    let answer: (paths: string[]) => void = () => {};
    const r = fakeTray({
      files: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    r.tray.setState(holding(PDF));
    opened(r);
    r.drag.buttons = 1;
    r.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    r.pass(100);
    r.drag.buttons = 0;
    r.pass(100);
    r.drag.buttons = 1;
    r.pass(100);
    answer([PDF.path]);
    await settle();
    assert.deepEqual(r.window().dragged, []);
  });

  test('a share the core doesn’t answer doesn’t hold the tray open', async () => {
    let answer: (paths: string[]) => void = () => {};
    const r = fakeTray({
      files: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    r.tray.setState(holding(PDF));
    opened(r);
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.window().menus[0].picked('share');
    r.window().menus[0].closed();
    r.pointAt(r.away);
    r.pass(TRAY_LEAVE_MS + 300);
    assert.equal(r.tray.isShown(), false);
    // Answered once it has closed, no menu comes from nowhere.
    answer([PDF.path]);
    await settle();
    assert.deepEqual(r.window().shares, []);
  });

  test('a file the core can’t find any more isn’t dragged or shared', async () => {
    const r = fakeTray({ files: async () => [] });
    r.tray.setState(holding(PDF));
    r.pointAt(r.inZone);
    r.pass(TRAY_HOVER_MS + 300);
    r.drag.buttons = 1;
    r.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.window().menus[0].picked('share');
    r.window().menus[0].closed();
    await settle();
    assert.deepEqual(r.window().dragged, []);
    assert.deepEqual(r.window().shares, []);
    // Nothing holds it open.
    r.drag.buttons = 0;
    r.pointAt(r.away);
    r.pass(TRAY_LEAVE_MS + 300);
    assert.equal(r.tray.isShown(), false);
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
    // The drag that opened it is let go of, and a row is pressed.
    t.drag.buttons = 0;
    t.pointAt(t.inTray);
    t.pass(100);
    t.drag.buttons = 1;
    t.tray.actFrom(9, { do: 'dragOut', ids: ['a'] });
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    t.drag.buttons = 0;
    t.pass(TRAY_LEAVE_MS + 200);
    assert.equal(t.tray.isShown(), false);
  });

  test('a row’s menu does what was picked, of the tray as it is then', async () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    // The drag that opened it has been let go of.
    t.drag.buttons = 0;
    t.pass(100);
    t.tray.actFrom(9, { do: 'menu', id: 'a' });
    const [menu] = t.window().menus;
    assert.deepEqual(menu.choices, edgeTrayMenu());
    // Open while it is: the pointer going doesn't close the tray.
    t.pointAt(t.away);
    t.pass(TRAY_LEAVE_MS * 3);
    assert.equal(t.tray.isShown(), true);
    menu.picked('reveal');
    menu.picked('tool');
    // What isn't one of its choices does nothing.
    menu.picked('send:trim-video');
    menu.picked('share');
    await settle();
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
    assert.deepEqual(t.told, ['reveal:a', 'tool:a', 'airdrop:a']);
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
    r.tray.setState(holding(PDF, WORK));
    opened(r);
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    // Held open while the recipes are asked for.
    assert.equal(r.window().menus.length, 0);
    r.pointAt(r.away);
    r.pass(TRAY_LEAVE_MS + 200);
    assert.equal(r.tray.isShown(), true);
    await settle();
    const [menu] = r.window().menus;
    assert.deepEqual(asked, ['Report.pdf']);
    assert.deepEqual(
      menu.choices,
      edgeTrayMenu([
        { id: ANY_FILE, name: 'Archive' },
        { id: SMALL_PDF, name: 'PDF to Send' },
      ]),
    );
    menu.picked(recipeChoice(SMALL_PDF));
    // One it didn't offer, or that isn't a recipe's, is never run.
    menu.picked(recipeChoice(FOR_EMAIL));
    menu.picked('recipe:nothing');
    assert.deepEqual(ran, [`a:${SMALL_PDF}`]);
    // A folder isn't asked about: a recipe works on files.
    r.tray.actFrom(9, { do: 'menu', id: 'c' });
    assert.deepEqual(asked, ['Report.pdf']);
    assert.deepEqual(r.window().menus[1].choices, edgeTrayMenu());
  });

  test('recipes that can’t be read leave the rest of the menu', async () => {
    const r = fakeTray({
      recipesFor: () => Promise.reject(new Error('The core went away')),
      runRecipe: () => assert.fail('nothing is run'),
    });
    r.tray.setState(holding(PDF));
    opened(r);
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    await settle();
    await settle();
    assert.deepEqual(r.window().menus[0].choices, edgeTrayMenu());
  });

  test('a core that doesn’t answer in time leaves the menu without recipes', async () => {
    const r = fakeTray({ recipesFor: () => new Promise(() => {}) });
    r.tray.setState(holding(PDF));
    opened(r);
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.pass(RECIPES_WAIT_MS);
    await settle();
    await settle();
    assert.deepEqual(r.window().menus[0].choices, edgeTrayMenu());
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
    opened(r);
    r.tray.actFrom(9, { do: 'menu', id: 'a' });
    r.tray.setState(holding());
    answer([{ id: SMALL_PDF, name: 'PDF to Send' }]);
    await settle();
    assert.equal(r.window().menus.length, 0);
    // Nothing holds it open any more.
    r.pointAt(r.away);
    r.pass(TRAY_LEAVE_MS + 300);
    assert.equal(r.tray.isShown(), false);
  });

  test('turned off, it closes and nothing is watched', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.off();
    assert.equal(t.tray.isShown(), false);
    assert.equal(t.pending(), 0);
    t.pointAt(t.away);
    dragToZone();
    assert.equal(t.tray.isShown(), false);
    // Said to hold files again, it is on again.
    t.tray.setState(holding(PDF));
    dragToZone();
    assert.equal(t.tray.isShown(), true);
  });

  test('the launcher off, its window goes', () => {
    t.tray.setState(holding(PDF));
    dragToZone();
    t.tray.off();
    assert.equal(t.tray.isShown(), false);
    assert.equal(t.pending(), 0);
    t.tray.destroy();
    assert.equal(t.window().destroyed, true);
  });

  test('a file held against the top edge keeps it where it is, and is then taken', () => {
    t.tray.setState(holding());
    dragToZone();
    const { bounds } = t.window();
    t.pointAt({ x: 756, y: 0 });
    t.pass(200);
    t.pointAt(t.away);
    t.pass(5000);
    assert.equal(t.tray.isShown(), true);
    assert.deepEqual(t.window().bounds, bounds);
    // It is never drawn again meanwhile, nor closed.
    assert.deepEqual(t.window().views, [{ rows: [] }]);
    // Let go of there: the drop comes a little after.
    t.drag.buttons = 0;
    t.pass(100);
    assert.equal(t.tray.droppedFrom(9, [PDF.path]), true);
    assert.deepEqual(t.told, [`add:${PDF.path}`]);
    t.pass(TRAY_LEAVE_MS + 100);
    assert.equal(t.tray.isShown(), false);
  });

  test('text held after it opened the tray is out of its way until let go of', () => {
    t.tray.setState(holding());
    dragToZone();
    t.pointAt(t.away);
    t.pass(2000);
    assert.equal(t.tray.isShown(), true);
    assert.equal(t.tray.actFrom(9, { do: 'notFiles' }), true);
    assert.equal(t.tray.isShown(), false);
    t.pointAt(t.inZone);
    t.pass(2000);
    assert.equal(t.tray.isShown(), false);
  });

  test('a file taken on to another display’s top centre moves it there', () => {
    let at = { x: 700, y: 500 };
    const two = fakeTray({
      pointer: () => at,
      display: ({ x }) => (x < 1512 ? NOTCHED : PLAIN),
    });
    two.tray.setState(holding(PDF));
    two.pass(250);
    two.drag.buttons = 1;
    two.pass(250);
    two.drag.dragCount += 1;
    at = two.inZone;
    two.pass(100);
    assert.deepEqual(two.window().bounds, trayBounds(NOTCHED, 1));
    at = { x: 1512 + 960, y: 400 };
    two.pass(2000);
    assert.deepEqual(two.window().bounds, trayBounds(NOTCHED, 1));
    at = { x: 1512 + 960, y: -200 };
    two.pass(100);
    assert.deepEqual(two.window().bounds, trayBounds(PLAIN, 1));
    assert.equal(two.window().shown, true);
    assert.equal(two.windows.length, 1);
  });

  test('the drag’s state lost while it is held, it closes as if let go of', () => {
    let read = true;
    const drag = { buttons: 0, dragCount: 0 };
    const r = fakeTray({ dragState: () => (read ? { ...drag } : null) });
    r.tray.setState(holding());
    r.pass(250);
    drag.buttons = 1;
    r.pass(250);
    drag.dragCount = 1;
    r.pointAt(r.inZone);
    r.pass(100);
    r.pointAt(r.away);
    r.pass(2000);
    assert.equal(r.tray.isShown(), true);
    read = false;
    r.pass(TRAY_LEAVE_MS + 100);
    assert.equal(r.tray.isShown(), false);
  });

  test('without the drag’s state, no drag opens it', () => {
    const blind = fakeTray({ dragState: () => null });
    blind.tray.setState(holding());
    blind.pointAt(blind.inZone);
    blind.pass(5000);
    assert.equal(blind.tray.isShown(), false);
  });
});
