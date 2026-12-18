import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { RECORD_COMMANDS } from 'offlane-core/shared/capture/recording';
import { CAPTURE_COMMANDS } from 'offlane-core/shared/capture/types';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';
import { actsOnScreen, startingRow } from '../../shared/launcher/screenRows';

const item = (source: Source, name: string): LauncherItem => ({
  id: `${source}:${name}`,
  source,
  title: name,
  actions: ['open'],
});
const app = (name: string) => item('app', name);
const tool = (name: string) => item('tool', name);
const command = (name: string) => item('command', name);
const run = (name: string, fresh = false): LauncherItem => ({
  ...item('run', name),
  ...(fresh && { fresh: true as const }),
});

const captureLast = command('capture-last-area');

describe('commands that act on the screen', () => {
  test('every capture and recording command is one', () => {
    for (const { id } of [...CAPTURE_COMMANDS, ...RECORD_COMMANDS]) {
      assert.equal(actsOnScreen({ id }), true, id);
    }
  });

  test('reading or sampling the screen, and changing it, count too', () => {
    for (const id of [
      'command:copy-screen-text',
      'command:pick-colour',
      'command:wipe-down-lock',
      'command:brighter-display',
      'command:dimmer-display',
    ]) {
      assert.equal(actsOnScreen({ id }), true, id);
    }
  });

  test('what only opens or shows something is not one', () => {
    for (const row of [
      app('Safari'),
      tool('compress-video'),
      command('settings'),
      command('clipboard-history'),
      command('search-recordings'),
      run('run-1'),
    ]) {
      assert.equal(actsOnScreen(row), false, row.id);
    }
  });
});

describe('the row selected to begin with', () => {
  test('an empty search whose top suggestion is a capture selects the next', () => {
    const rows = [captureLast, app('Safari'), tool('compress-video')];
    assert.equal(startingRow(rows, false), 1);
  });

  test('every command on the screen at the top is passed over', () => {
    const rows = [
      captureLast,
      command('capture-area'),
      command('record-screen'),
      command('pick-colour'),
      command('settings'),
    ];
    assert.equal(startingRow(rows, false), 4);
  });

  test('an empty search whose top row is safe selects it, as before', () => {
    const rows = [app('Safari'), captureLast];
    assert.equal(startingRow(rows, false), 0);
  });

  test('after a run, its row seen, a capture under it is not selected', () => {
    // A run that ended and has been seen gives up the selection: what
    // follows it is a capture suggested first, then an app.
    const rows = [run('run-1'), captureLast, app('Safari')];
    assert.equal(startingRow(rows, false), 2);
  });

  test('a run just ended, not yet seen, keeps the selection', () => {
    const rows = [run('run-1', true), captureLast, app('Safari')];
    assert.equal(startingRow(rows, false), 0);
  });

  test('only a seen run beside captures: the run is selected', () => {
    const rows = [captureLast, run('run-1'), command('capture-area')];
    assert.equal(startingRow(rows, false), 1);
  });

  test('only commands on the screen: nothing is selected', () => {
    const rows = [captureLast, command('capture-area')];
    assert.equal(startingRow(rows, false), -1);
  });

  test('no rows: nothing is selected', () => {
    assert.equal(startingRow([], false), -1);
  });

  test('typed for, a capture is selected first like any other row', () => {
    const rows = [captureLast, command('capture-area'), app('Safari')];
    assert.equal(startingRow(rows, true), 0);
  });

  test('typed, a seen run still gives up the selection, as the core has it', () => {
    const rows = [run('run-1'), captureLast];
    assert.equal(startingRow(rows, true), 1);
  });
});
