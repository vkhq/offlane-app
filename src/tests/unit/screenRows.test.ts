import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { firstSelected } from 'offlane-core/shared/launcher/finished';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';
import { CAPTURES_COMMAND } from '../../shared/capture/keptList';
import { holdAfterRerank, rerankPlace } from '../../shared/launcher/rerankHold';
import {
  ACTS_COMMAND_IDS,
  atListTop,
  OPENS_COMMAND_IDS,
  onlyOpens,
  startingRow,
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

describe('which commands only open or show something', () => {
  test('every command is in one list or the other, never both', () => {
    const ids = [...APP_COMMANDS.map(({ id }) => id), CAPTURES_COMMAND.id];
    const neither = ids.filter(
      (id) => !OPENS_COMMAND_IDS.has(id) && !ACTS_COMMAND_IDS.has(id),
    );
    assert.deepEqual(neither, [], 'commands not yet classified');
    const both = ids.filter(
      (id) => OPENS_COMMAND_IDS.has(id) && ACTS_COMMAND_IDS.has(id),
    );
    assert.deepEqual(both, []);
    // Nothing listed that isn't a command any more.
    const known = new Set<string>(ids);
    for (const id of [...OPENS_COMMAND_IDS, ...ACTS_COMMAND_IDS]) {
      assert.ok(known.has(id), id);
    }
  });

  test('captures and recordings act', () => {
    for (const { id } of [...CAPTURE_COMMANDS, ...RECORD_COMMANDS]) {
      assert.equal(onlyOpens({ ...command('x'), id }), false, id);
    }
  });

  test('window, Mac and other commands that act at once are passed over', () => {
    for (const name of [
      'window-left-half',
      'window-fill',
      'system-show-desktop',
      'system-hide-all',
      'system-screen-saver',
      'system-sleep-displays',
      'system-dark-mode',
      'system-sleep',
      'system-lock',
      'dismiss-notifications',
      'mute-microphones',
      'next-output',
      'pick-colour',
      'copy-screen-text',
      'paste-plain-text',
    ]) {
      assert.equal(onlyOpens(command(name)), false, name);
    }
  });

  test('a command never looked at is passed over', () => {
    assert.equal(onlyOpens(command('something-new')), false);
  });

  test('commands that open a view, a window or a folder are let through', () => {
    for (const name of [
      'settings',
      'history',
      'clipboard-history',
      'show-save-folder',
      'search-windows',
      'sound-outputs',
      'system-activity-board',
      'captures',
    ]) {
      assert.equal(onlyOpens(command(name)), true, name);
    }
  });

  test('apps, files, folders, outputs and tool pages are let through', () => {
    assert.equal(onlyOpens(app('Safari')), true);
    assert.equal(onlyOpens(item('file', 'a.mov')), true);
    assert.equal(onlyOpens({ ...item('file', 'Work'), folder: true }), true);
    assert.equal(onlyOpens(item('output', 'b.mp4')), true);
    assert.equal(onlyOpens(tool('compress-video')), true);
  });

  test('a tool that runs at once on what is held is passed over', () => {
    assert.equal(onlyOpens({ ...tool('compress-video'), does: 'run' }), false);
    assert.equal(onlyOpens({ ...tool('compress-video'), does: 'open' }), true);
  });

  test('a run opens what it made, but one that failed would try again', () => {
    assert.equal(onlyOpens(run('run-1')), true);
    assert.equal(
      onlyOpens({ ...run('run-2'), actions: ['try-again', 'dismiss'] }),
      false,
    );
  });

  test('other rows are passed over', () => {
    for (const source of ['snippet', 'clip', 'hint', 'context'] as const) {
      assert.equal(onlyOpens(item(source, 'x')), false, source);
    }
  });
});

describe('the row selected to begin with', () => {
  test('an empty search whose top suggestion is a capture selects the next', () => {
    const rows = [captureLast, app('Safari'), tool('compress-video')];
    assert.equal(startingRow(rows, ''), 1);
  });

  test('a window command on top: the app under it', () => {
    assert.equal(startingRow([leftHalf, app('Safari')], ''), 1);
  });

  test('Show Desktop on top: the app under it', () => {
    assert.equal(startingRow([showDesktop, app('Safari')], ''), 1);
  });

  test('every command that acts on top is passed over', () => {
    const rows = [
      captureLast,
      command('record-screen'),
      leftHalf,
      command('mute-microphones'),
      command('settings'),
    ];
    assert.equal(startingRow(rows, ''), 4);
  });

  test('an empty search whose top row is safe selects it, as before', () => {
    assert.equal(startingRow([app('Safari'), captureLast], ''), 0);
  });

  test('after a run, its row seen, a capture under it is not selected', () => {
    // A run that ended and has been seen gives up the selection: what
    // follows it is a capture suggested first, then an app.
    const rows = [run('run-1'), captureLast, app('Safari')];
    assert.equal(startingRow(rows, ''), 2);
  });

  test('after a run, a Mac command under it is not selected either', () => {
    const rows = [run('run-1'), showDesktop, leftHalf, tool('trim-video')];
    assert.equal(startingRow(rows, ''), 3);
  });

  test('a run just ended, not yet seen, keeps the selection', () => {
    const rows = [run('run-1', true), captureLast, app('Safari')];
    assert.equal(startingRow(rows, ''), 0);
  });

  test('a run just ended that failed does not take it', () => {
    const failed = {
      ...run('run-1', true),
      actions: ['try-again' as const, 'dismiss' as const],
    };
    assert.equal(startingRow([failed, app('Safari')], ''), 1);
  });

  test('only a seen run beside captures: the run is selected', () => {
    const rows = [captureLast, run('run-1'), command('capture-area')];
    assert.equal(startingRow(rows, ''), 1);
  });

  test('no row that only opens or shows: nothing is selected', () => {
    const rows = [captureLast, leftHalf, showDesktop];
    assert.equal(startingRow(rows, ''), -1);
  });

  test('no rows: nothing is selected', () => {
    assert.equal(startingRow([], ''), -1);
  });

  test('only spaces typed is nothing typed', () => {
    const rows = [captureLast, app('Safari')];
    assert.equal(startingRow(rows, '  '), 1);
  });

  test('typed for, a capture is selected first like any other row', () => {
    const rows = [captureLast, command('capture-area'), app('Safari')];
    assert.equal(startingRow(rows, 'capture'), 0);
    // The core picks it, given what was typed: with nothing, it wouldn't.
    assert.equal(firstSelected(rows, 'capture'), 0);
    assert.equal(firstSelected(rows), 2);
  });

  test('typed, a seen run still gives up the selection, as the core has it', () => {
    const rows = [run('run-1'), captureLast];
    assert.equal(startingRow(rows, 'run'), 1);
    assert.equal(firstSelected(rows, 'run'), 1);
  });
});

describe('after a re-rank in place', () => {
  test('with nothing typed, no place is kept: the starting row is asked again', () => {
    assert.equal(rerankPlace(2, ''), null);
    assert.equal(rerankPlace(2, '  '), null);
    // Pinning moved Capture Last Area Again to the top, where the app was:
    // the starting row is the app again, not whatever is at place 0.
    const rows = [captureLast, app('Safari'), app('Mail')];
    assert.equal(startingRow(rows, ''), 1);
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
    const start = startingRow(rows, '');
    assert.equal(start, 1);
    assert.equal(atListTop(start, start, false), true);
  });

  test('typed, only from the first row', () => {
    assert.equal(atListTop(2, 2, true), false);
    assert.equal(atListTop(-1, -1, true), false);
  });
});
