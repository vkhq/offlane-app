// The Classic launcher's main results now that they never list files, the
// files view's heading and empty line, and the view that asks for access to
// files: what each choice leads to, and which keys press its buttons.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  arrangeFallbacks,
  DEFAULT_NO_MATCH,
  fallbackItems,
  filesViewQuery,
  SEARCH_FILES_ID,
} from 'offlane-core/shared/launcher/fallbacks';
import { fileAccessView } from 'offlane-core/shared/launcher/fileAccess';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  accessKeyChoice,
  afterFileAccess,
  emptyLine,
  fileAccessRequest,
  filesHeading,
  searchSections,
  SETTING_ROWS,
} from '../../../shared/launcher/filesView';

const row = (id: string, source: LauncherItem['source'] = 'app') =>
  ({ id, source, title: id, actions: ['open'] }) satisfies LauncherItem;

const option = (n: number) =>
  row(`setting:com.apple.Displays?o${n}`, 'setting');

const fallbacks = arrangeFallbacks([...fallbackItems], DEFAULT_NO_MATCH);

const sections = (change: Partial<Parameters<typeof searchSections>[0]> = {}) =>
  searchSections({
    allow: [],
    timer: null,
    calc: null,
    hits: [],
    settings: [],
    fallbacks,
    text: 'zzqx',
    ...change,
  });

const headings = (list: { heading: string; items: unknown[] }[]) =>
  list.filter(({ items }) => items.length > 0).map(({ heading }) => heading);

describe('the main results', () => {
  test('never have a Files section, whatever was found', () => {
    const list = sections({ hits: [row('app:safari')] });
    assert.ok(list.every(({ heading }) => heading !== 'Files'));
    assert.ok(
      list.every(({ items }) => items.every(({ source }) => source !== 'file')),
    );
  });

  test('a query that matches nothing has its other uses in the first answer, Search in Files first', () => {
    const list = sections();
    assert.deepEqual(headings(list), ['Use “zzqx” with…']);
    assert.equal(list.at(-1)?.items[0]?.id, SEARCH_FILES_ID);
    assert.equal(list.at(-1)?.items[0]?.title, 'Search in Files');
  });

  test('with something matched, the other uses still follow it', () => {
    const list = sections({ hits: [row('app:safari')] });
    assert.deepEqual(headings(list), ['Results', 'Use “zzqx” with…']);
  });

  test('Search in Files follows a saved order, and stays out when hidden', () => {
    const moved = arrangeFallbacks([...fallbackItems], {
      order: [
        ...fallbackItems
          .map(({ id }) => id)
          .filter((id) => id !== SEARCH_FILES_ID),
        SEARCH_FILES_ID,
      ],
      hidden: [],
    });
    assert.equal(
      sections({ fallbacks: moved }).at(-1)?.items.at(-1)?.id,
      SEARCH_FILES_ID,
    );
    const hidden = arrangeFallbacks([...fallbackItems], {
      order: DEFAULT_NO_MATCH.order,
      hidden: [SEARCH_FILES_ID],
    });
    assert.ok(
      sections({ fallbacks: hidden })
        .at(-1)
        ?.items.every(({ id }) => id !== SEARCH_FILES_ID),
    );
  });

  test('System Settings’ options come after the results, a few, none listed twice', () => {
    const options = Array.from({ length: 9 }, (_, n) => option(n));
    const list = sections({
      hits: [row('app:safari'), options[0]],
      settings: options,
    });
    assert.deepEqual(headings(list), [
      'Results',
      'System Settings',
      'Use “zzqx” with…',
    ]);
    const shown = list.find(({ heading }) => heading === 'System Settings');
    assert.equal(shown?.items.length, SETTING_ROWS);
    assert.equal(shown?.items[0]?.id, options[1].id);
  });

  test('a timer and the calculator’s answer come first', () => {
    const list = sections({
      timer: row('timer:new', 'timer'),
      calc: row('calc:answer', 'calc'),
      hits: [row('app:safari')],
    });
    assert.deepEqual(headings(list).slice(0, 3), [
      'Timer',
      'Calculator',
      'Results',
    ]);
  });
});

describe('the files view', () => {
  test('Search in Files carries what was typed over', () => {
    assert.equal(filesViewQuery('  report '), 'f report');
  });

  test('its heading: files found, or with no words the newest', () => {
    assert.equal(filesHeading('f report', false), 'Files');
    assert.equal(filesHeading('f ', false), 'Recent Files');
    assert.equal(filesHeading('f kind:pdf', false), 'Recent Files');
    assert.equal(filesHeading('f kind:pdf tax', false), 'Files');
  });

  test('its empty line, as the core says it', () => {
    assert.equal(emptyLine('f ', false), 'No recent files');
    assert.equal(emptyLine('f r', false), 'Type part of a file’s name');
    assert.equal(emptyLine('f report', false), 'No results');
    assert.equal(emptyLine('zzqx', false), 'No results');
  });
});

describe('the view that asks for access to files', () => {
  test('a choice the index has started for searches the files view again', () => {
    assert.deepEqual(afterFileAccess({ next: 'files' }, 'f report', false), {
      kind: 'search',
    });
  });

  test('a changed view is searched for again, so the core’s copy is drawn', () => {
    assert.deepEqual(
      afterFileAccess(
        { next: 'view', view: fileAccessView(true) },
        'f report',
        false,
      ),
      { kind: 'search' },
    );
  });

  test('Not Now goes back to the results with the words typed', () => {
    assert.deepEqual(afterFileAccess({ next: 'back' }, 'f report', false), {
      kind: 'back',
      query: 'report',
    });
    assert.deepEqual(afterFileAccess({ next: 'back' }, 'f ', false), {
      kind: 'back',
      query: '',
    });
  });

  test('↵ presses Allow Full Disk Access and Esc Not Now; no other key does', () => {
    for (const waiting of [false, true]) {
      const view = fileAccessView(waiting);
      assert.equal(accessKeyChoice(view, 'Enter'), 'fullDisk');
      assert.equal(accessKeyChoice(view, 'Escape'), 'notNow');
      assert.equal(accessKeyChoice(view, 'h'), null);
      assert.equal(accessKeyChoice(view, 'Tab'), null);
    }
  });

  test('a key the view gives no button does nothing', () => {
    const view = { ...fileAccessView(false), buttons: [] };
    assert.equal(accessKeyChoice(view, 'Enter'), null);
    assert.equal(accessKeyChoice(view, 'Escape'), null);
  });

  test('only one of its three buttons is passed on from the page', () => {
    assert.deepEqual(fileAccessRequest('homeOnly'), { choice: 'homeOnly' });
    for (const bad of [
      '',
      'all',
      'FULLDISK',
      1,
      null,
      undefined,
      {},
      ['notNow'],
    ]) {
      assert.equal(fileAccessRequest(bad), null, String(bad));
    }
  });
});
