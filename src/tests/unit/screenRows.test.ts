import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { firstSelected } from 'offlane-core/shared/launcher/finished';
import type { RankContext } from 'offlane-core/shared/launcher/rank';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';
import { orderResults } from '../../renderer/launcher/useSearch';
import { CAPTURES_COMMAND } from '../../shared/capture/keptList';
import { holdAfterRerank, rerankPlace } from '../../shared/launcher/rerankHold';
import {
  ACTS_COMMAND_IDS,
  atListTop,
  enterStep,
  OPENS_COMMAND_IDS,
  onlyOpens,
  selectedRow,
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

describe('the row ↵ runs', () => {
  // Every command, as the page lists them, used lately the way someone
  // trying the captures would have: Capture Window on top of the empty
  // launcher, Offlane Folder Settings below it.
  const commands: LauncherItem[] = APP_COMMANDS.map(
    ({ id, title, keywords }) => ({
      id,
      source: 'command',
      title,
      keywords: [...keywords],
      actions: ['run'],
    }),
  );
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
    orderResults({ scope: null, text }, commands, learnt, []);
  /** The id of the row ↵ runs. */
  const runs = (
    rows: readonly LauncherItem[],
    query: string,
    chosen = -1,
    pressed = false,
  ) => rows[selectedRow({ rows, query, chosen, pressed })]?.id;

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
  ].map((id) => commands.find((one) => one.id === id)!);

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
      assert.equal(runs(rows, text), rows[0]?.id, text);
      assert.equal(rows[0]?.id, id, text);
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

  test('right after a run, ↵ opens what it made, until a key is pressed', () => {
    const made = run('run-1', true);
    const rows = [...suggested.slice(0, 2), made, ...suggested.slice(2)];
    assert.equal(runs(rows, ''), made.id);
    // A key pressed: the run is one already seen, and passed over.
    assert.equal(runs(rows, '', -1, true), 'command:offlane-folder-settings');
  });

  test('↵ lists the rows for the text in the field first, when they differ', () => {
    assert.equal(enterStep('capture window', 'capture window'), 'run');
    assert.equal(enterStep('', ''), 'run');
    // Text put in the field the page wasn't told of: on the rows drawn for
    // nothing typed, ↵ would run Offlane Folder Settings.
    assert.equal(enterStep('capture window', ''), 'list-first');
    assert.equal(runs(suggested, ''), 'command:offlane-folder-settings');
    assert.equal(
      runs(listed('capture window'), 'capture window'),
      'command:capture-window',
    );
    // And the other way: the field emptied, the starting row is safe again.
    assert.equal(enterStep('', 'capture window'), 'list-first');
  });
});
