import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { opensOrShows } from 'offlane-core/shared/launcher/commandMarks';
import {
  firstSelected,
  NOTHING_SELECTED,
} from 'offlane-core/shared/launcher/finished';
import type { RankContext } from 'offlane-core/shared/launcher/rank';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';
import { WINDOW_COMMANDS } from 'offlane-core/shared/windows/commands';
import { commandItems } from '../../renderer/launcher/providers/commands';
import { orderResults } from '../../renderer/launcher/useSearch';
import { CAPTURES_COMMAND } from '../../shared/capture/keptList';
import { holdAfterRerank, rerankPlace } from '../../shared/launcher/rerankHold';
import { startsRecall } from 'offlane-core/shared/launcher/pastSearches';
import {
  atListTop,
  lineMoved,
  recallsFrom,
  selectedRow,
  startingRows,
} from '../../shared/launcher/screenRows';

const item = (source: Source, name: string): LauncherItem => ({
  id: `${source}:${name}`,
  source,
  title: name,
  actions: ['open'],
});
const app = (name: string) => item('app', name);
const tool = (name: string) => item('tool', name);
const command = (name: string): LauncherItem => ({
  ...item('command', name),
  actions: ['run'],
});
const run = (name: string, fresh = false): LauncherItem => ({
  ...item('run', name),
  ...(fresh && { fresh: true as const }),
});

const captureLast = command('capture-last-area');
const leftHalf = command('window-left-half');
const showDesktop = command('system-show-desktop');
const saveToFolder = command('save-offlane-folder');

describe("the row selected to begin with, by the core's mark", () => {
  test('Save to Offlane Folder Now writes files: never a starting row', () => {
    const save = APP_COMMANDS.find(({ id }) => id === saveToFolder.id);
    assert.equal(save?.title, 'Save to Offlane Folder Now');
    assert.equal(opensOrShows(saveToFolder.id), false);
    assert.equal(firstSelected([saveToFolder, app('Safari')], ''), 1);
    assert.equal(firstSelected([saveToFolder], ''), NOTHING_SELECTED);
  });

  test('typed for, Save to Offlane Folder Now is selected like any row', () => {
    assert.equal(firstSelected([saveToFolder, app('Safari')], 'save'), 0);
  });

  test('a capture on top with nothing typed: the row under it', () => {
    const rows = [captureLast, app('Safari'), tool('compress-video')];
    assert.equal(firstSelected(rows, ''), 1);
  });

  test('no capture is ever a starting row', () => {
    for (const { id } of CAPTURE_COMMANDS) {
      const rows = [{ ...command('x'), id }, app('Safari')];
      assert.equal(firstSelected(rows, ''), 1, id);
    }
  });

  test('a window command on top: the app under it', () => {
    assert.equal(firstSelected([leftHalf, app('Safari')], ''), 1);
    for (const { id } of WINDOW_COMMANDS) {
      const rows = [{ ...command('x'), id }, app('Safari')];
      assert.equal(firstSelected(rows, ''), 1, id);
    }
  });

  test('Show Desktop on top: the app under it', () => {
    assert.equal(firstSelected([showDesktop, app('Safari')], ''), 1);
  });

  test('every command that acts on top is passed over', () => {
    const rows = [
      captureLast,
      command('record-screen'),
      leftHalf,
      command('mute-microphones'),
      saveToFolder,
      command('settings'),
    ];
    assert.equal(firstSelected(rows, ''), 5);
  });

  test('nothing safe: nothing is selected', () => {
    const rows = [captureLast, leftHalf, showDesktop, saveToFolder];
    assert.equal(firstSelected(rows, ''), NOTHING_SELECTED);
    assert.equal(firstSelected([], ''), NOTHING_SELECTED);
  });

  test('a command the core has no mark for is passed over', () => {
    // The launcher's own Captures command is not one of the core's, so it
    // is treated as one that acts, as a command made later would be.
    assert.equal(opensOrShows(CAPTURES_COMMAND.id), false);
    assert.equal(firstSelected([command('captures'), app('Safari')], ''), 1);
    assert.equal(
      firstSelected([command('something-new')], ''),
      NOTHING_SELECTED,
    );
  });

  test('an empty search whose top row is safe selects it, as before', () => {
    assert.equal(firstSelected([app('Safari'), captureLast], ''), 0);
    assert.equal(firstSelected([command('settings'), captureLast], ''), 0);
  });

  test('after a run, its row seen, a capture under it is not selected', () => {
    // A run that ended and has been seen gives up the selection: what
    // follows it is a capture suggested first, then an app.
    const rows = [run('run-1'), captureLast, app('Safari')];
    assert.equal(firstSelected(rows, ''), 2);
  });

  test('after a run, a Mac command under it is not selected either', () => {
    const rows = [run('run-1'), showDesktop, leftHalf, tool('trim-video')];
    assert.equal(firstSelected(rows, ''), 3);
  });

  test('a run just ended, not yet seen, keeps the selection', () => {
    const rows = [run('run-1', true), captureLast, app('Safari')];
    assert.equal(firstSelected(rows, ''), 0);
  });

  test('a run just ended that failed does not take it', () => {
    const failed: LauncherItem = {
      ...run('run-1', true),
      actions: ['try-again', 'change-settings', 'dismiss'],
    };
    const rows = startingRows([failed, app('Safari')], false);
    assert.equal(firstSelected(rows, ''), 1);
    const empty = {
      ...failed,
      actions: ['try-again' as const, 'dismiss' as const],
    };
    assert.equal(
      firstSelected(startingRows([empty], false), ''),
      NOTHING_SELECTED,
    );
  });

  test('a run just ended that made files still takes it', () => {
    const shows = { ...run('run-2', true), actions: ['reveal' as const] };
    const rows = startingRows([run('run-1', true), shows], false);
    assert.equal(firstSelected(rows, ''), 0);
    assert.equal(firstSelected(rows.slice(1), ''), 0);
  });

  test('after a key is pressed, a run just ended counts as seen', () => {
    const rows = startingRows([run('run-1', true), app('Safari')], true);
    assert.equal(firstSelected(rows, ''), 1);
  });

  test('only a seen run beside captures: nothing is selected', () => {
    const rows = [captureLast, run('run-1'), command('capture-area')];
    assert.equal(firstSelected(rows, ''), NOTHING_SELECTED);
  });

  test('only spaces typed is nothing typed', () => {
    const rows = [captureLast, app('Safari')];
    assert.equal(firstSelected(rows, '  '), 1);
  });

  test('typed for, a capture is selected first like any other row', () => {
    const rows = [captureLast, command('capture-area'), app('Safari')];
    assert.equal(firstSelected(rows, 'capture'), 0);
    assert.equal(firstSelected(rows, ''), 2);
  });

  test('typed, a seen run still gives up the selection', () => {
    const rows = [run('run-1'), captureLast];
    assert.equal(firstSelected(rows, 'run'), 1);
  });

  test('with files held, the first row, as the person asked for them', () => {
    const held: LauncherItem = {
      ...item('held', 'compress'),
      does: 'run',
      actions: ['do'],
    };
    assert.equal(firstSelected([held, app('Safari')], '', true), 0);
    assert.equal(firstSelected([held, app('Safari')], ''), 1);
  });
});

describe('the launcher’s own command rows, as the page lists them', () => {
  // The rows above are made here; these are the ones the page shows, so a
  // row whose ↵ changed from running would be caught.
  const rowOf = (id: string) => {
    const row = commandItems.find((command) => command.id === id);
    assert.ok(row, id);
    return row;
  };
  const acting = [
    rowOf('command:capture-last-area'),
    rowOf('command:window-left-half'),
    rowOf('command:save-offlane-folder'),
  ];

  test('a capture, a window command and Save to Offlane Folder Now are passed over', () => {
    for (const row of acting) {
      assert.equal(firstSelected([row, app('Safari')], ''), 1, row.id);
    }
    assert.equal(firstSelected(acting, ''), NOTHING_SELECTED);
  });

  test('each is a starting row only if the core marks it as showing', () => {
    for (const row of commandItems) {
      assert.equal(
        firstSelected([row], ''),
        opensOrShows(row.id) ? 0 : NOTHING_SELECTED,
        row.id,
      );
    }
  });
});

describe('after a re-rank in place', () => {
  test('with nothing typed, no place is kept: the starting row is asked again', () => {
    assert.equal(rerankPlace(2, ''), null);
    assert.equal(rerankPlace(2, '  '), null);
    // Pinning moved Capture Last Area Again to the top, where the app was:
    // the starting row is the app again, not whatever is at place 0.
    const rows = [captureLast, app('Safari'), app('Mail')];
    assert.equal(firstSelected(rows, ''), 1);
    assert.equal(holdAfterRerank(0, rows), 0);
  });

  test('with something typed, the place is kept as before', () => {
    assert.deepEqual(rerankPlace(2, 'saf'), { index: 2, query: 'saf' });
  });
});

describe('↑ from the top of the list', () => {
  test('from the first row, typed or not', () => {
    assert.equal(atListTop(0, 0, false), true);
    assert.equal(atListTop(0, 3, true), true);
  });

  test('with nothing typed, from the starting row further down', () => {
    assert.equal(atListTop(2, 2, false), true);
    assert.equal(atListTop(3, 2, false), false);
    // The rows passed over above the starting row aren't the top.
    assert.equal(atListTop(1, 2, false), false);
  });

  test('with nothing typed, from no row', () => {
    assert.equal(atListTop(-1, -1, false), true);
  });

  test('the list shows from its top at a starting row below rows passed over', () => {
    // The panel shows again after the list was scrolled down: a capture on
    // top, an app under it. The list is put back at its top, with the
    // capture and its heading in sight, as it is at the first row.
    const rows = [captureLast, app('Safari')];
    const start = firstSelected(rows, '');
    assert.equal(start, 1);
    assert.equal(atListTop(start, start, false), true);
  });

  test('typed, only from the first row', () => {
    assert.equal(atListTop(2, 2, true), false);
    assert.equal(atListTop(-1, -1, true), false);
  });
});

describe('↑ in the empty search field and the last search', () => {
  /** What ↑ does with nothing typed, from `selected`, as the search field
   *  asks it: bring the last search back, or move up the list. */
  const up = (selected: number) =>
    startsRecall({
      query: '',
      selected: recallsFrom(selected) ? 0 : selected,
      cards: false,
      busy: false,
    })
      ? 'recall'
      : selected - 1;

  test('brings it back from the first row, or with no row selected', () => {
    assert.equal(recallsFrom(0), true);
    assert.equal(recallsFrom(-1), true);
    assert.equal(up(0), 'recall');
  });

  test('from a row further down, moves up the list instead', () => {
    assert.equal(recallsFrom(1), false);
    assert.equal(recallsFrom(4), false);
  });

  test('reaches a finished run above the starting row before the search', () => {
    // A run already seen above the apps: the launcher starts on the first
    // app, the person moves down a row and back up, and then up again.
    const rows = [run('Compressed a.pdf'), app('Safari'), app('Mail')];
    const start = firstSelected(rows, '');
    assert.equal(start, 1);
    let at = start + 1;
    const moved: (number | 'recall')[] = [];
    for (let presses = 0; presses < 3; presses += 1) {
      const next = up(at);
      moved.push(next);
      if (next === 'recall') break;
      at = next;
    }
    assert.deepEqual(moved, [1, 0, 'recall']);
    // The starting row itself is still the top for the cards above the
    // list: only the search waits for the first row.
    assert.equal(atListTop(start, start, false), true);
  });
});

describe('↑ and ↓ a row at a time', () => {
  /** Where ↑ (-1) or ↓ (1) goes from `selected` among `count` rows, with
   *  nothing typed and nothing over the list, as the search field asks. */
  const moved = (selected: number, step: number, count = 4) =>
    lineMoved({
      selected,
      step,
      count,
      recalls:
        step < 0 &&
        startsRecall({
          query: '',
          selected: recallsFrom(selected) ? 0 : selected,
          cards: false,
          busy: false,
        }),
    });

  test('↑ on the first row with no search to bring back stays there', () => {
    assert.equal(moved(0, -1), null);
    assert.equal(moved(0, -1, 232), null);
  });

  test('goes round from one end to the other elsewhere', () => {
    assert.equal(moved(3, 1), 0);
    assert.equal(moved(2, -1), 1);
    assert.equal(moved(0, 1), 1);
    // Typed, or with a card or something held over the list, ↑ is not for
    // the searches, and the first row goes round to the last as before.
    assert.equal(
      lineMoved({ selected: 0, step: -1, count: 4, recalls: false }),
      3,
    );
  });

  test('with no row selected, ↓ to the first and ↑ to the last', () => {
    assert.equal(moved(-1, 1), 0);
    assert.equal(moved(-1, -1), 3);
  });

  test('with no rows, or no step, stays', () => {
    assert.equal(moved(0, 1, 0), null);
    assert.equal(moved(-1, -1, 0), null);
    assert.equal(moved(1, 0), null);
  });
});

describe('the row ↵ runs', () => {
  // The page's own command rows, used lately the way someone trying the
  // captures would have: Capture Window on top of the empty launcher,
  // Offlane Folder Settings below it.
  const now = 1e12;
  const learnt: RankContext = {
    frecency: {
      'command:capture-window': [9, now],
      'command:capture-area': [8, now],
      'command:record-screen': [7, now],
      'command:offlane-folder-settings': [5, now],
    },
    affinity: {},
    now,
  };
  /** The rows listed for `text`, ranked as the page ranks them. */
  const listed = (text: string) =>
    orderResults({ scope: null, text }, commandItems, learnt, []);
  /** The id of the row ↵ runs. */
  const runs = (
    rows: readonly LauncherItem[],
    query: string,
    chosen = -1,
    pressed = false,
  ) => rows[selectedRow({ rows, query, chosen, pressed, held: false })]?.id;

  const screen = new Set<string>(
    [...CAPTURE_COMMANDS, ...RECORD_COMMANDS].map(({ id }) => id),
  );
  // Most used first, as the empty launcher's suggestions are.
  const suggested = [
    'command:capture-window',
    'command:capture-area',
    'command:record-screen',
    'command:offlane-folder-settings',
    'command:settings',
  ].map((id) => commandItems.find((one) => one.id === id)!);

  test('the rows are the page’s own', () => {
    assert.equal(suggested.length, 5);
    assert.ok(suggested.every(Boolean));
  });

  test('with nothing typed, ↵ never captures or records', () => {
    assert.equal(runs(suggested, ''), 'command:offlane-folder-settings');
    assert.equal(
      runs(suggested, '', -1, true),
      'command:offlane-folder-settings',
    );
    assert.equal(runs(suggested, '  '), 'command:offlane-folder-settings');
    // Only screen commands listed: nothing is run until one is chosen.
    const onlyScreen = suggested.filter(({ id }) => screen.has(id));
    assert.equal(runs(onlyScreen, ''), undefined);
  });

  test('with "capture window" typed, ↵ starts Capture Window', () => {
    const rows = listed('capture window');
    assert.equal(rows[0]?.id, 'command:capture-window');
    assert.equal(runs(rows, 'capture window'), 'command:capture-window');
    // Whether or not a key was pressed before in this show.
    assert.equal(
      runs(rows, 'capture window', -1, true),
      'command:capture-window',
    );
  });

  test('typed, the screen command found first is the one ↵ runs', () => {
    for (const { id, title } of [...CAPTURE_COMMANDS, ...RECORD_COMMANDS]) {
      const text = title.toLowerCase();
      const rows = listed(text);
      assert.equal(rows[0]?.id, id, text);
      assert.equal(runs(rows, text), id, text);
    }
  });

  test('a capture moved to with the arrows is what ↵ runs, typed or not', () => {
    const at = suggested.findIndex(({ id }) => id === 'command:capture-area');
    assert.equal(runs(suggested, '', at, true), 'command:capture-area');
    const rows = listed('capture');
    const found = rows.findIndex(({ id }) => id === 'command:capture-window');
    assert.notEqual(found, -1);
    assert.equal(runs(rows, 'capture', found, true), 'command:capture-window');
  });

  test('with files held, the first row runs, as the person asked for them', () => {
    const rows = [suggested[0], suggested[3]];
    assert.equal(
      rows[
        selectedRow({ rows, query: '', chosen: -1, pressed: false, held: true })
      ]?.id,
      'command:capture-window',
    );
  });

  test('right after a run, ↵ opens what it made, until a key is pressed', () => {
    const made = run('run-1', true);
    const rows = [...suggested.slice(0, 2), made, ...suggested.slice(2)];
    assert.equal(runs(rows, ''), made.id);
    // A key pressed: the run is one already seen, and passed over.
    assert.equal(runs(rows, '', -1, true), 'command:offlane-folder-settings');
  });
});
