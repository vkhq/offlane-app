import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { opensOrShows } from 'offlane-core/shared/launcher/commandMarks';
import {
  firstSelected,
  NOTHING_SELECTED,
} from 'offlane-core/shared/launcher/finished';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';
import { WINDOW_COMMANDS } from 'offlane-core/shared/windows/commands';
import { commandItems } from '../../renderer/launcher/providers/commands';
import { CAPTURES_COMMAND } from '../../shared/capture/keptList';
import { holdAfterRerank, rerankPlace } from '../../shared/launcher/rerankHold';
import { atListTop, startingRows } from '../../shared/launcher/screenRows';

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
