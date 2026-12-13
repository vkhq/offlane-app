// The Classic launcher's main results now that they never list files, the
// files view's heading and empty line, and the view that asks for access to
// files: what each choice leads to, which keys press its buttons, where the
// keys go after it, and when Kept Open goes with the wait.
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
import { optionItem } from 'offlane-core/shared/launcher/settingsOptions';
import { settingItems } from 'offlane-core/shared/launcher/settingsPanes';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  accessKeyChoice,
  afterFileAccess,
  emptyLine,
  fieldTakesKeys,
  fileAccessRequest,
  filesHeading,
  type KeptOpenEvent,
  searchSections,
  SETTING_ROWS,
  waitKeptOpen,
} from '../../../shared/launcher/filesView';

const row = (id: string, source: LauncherItem['source'] = 'app') =>
  ({ id, source, title: id, actions: ['open'] }) satisfies LauncherItem;

const option = (n: number) =>
  row(`setting:com.apple.Displays?o${n}`, 'setting');

/** A pane listed by hand, as the core lists it. */
const pane = (title: string) => {
  const found = settingItems.find((item) => item.title === title);
  assert.ok(found, title);
  return found;
};

/** One of System Settings' options, as the core makes its row. */
const settingOption = (title: string, pane: string, keywords?: string[]) =>
  optionItem({
    id: `setting:com.apple.${pane}?${title}`,
    paneId: `com.apple.${pane}`,
    pane,
    title,
    keywords,
    strong: true,
  });

const items = (list: { heading: string; items: LauncherItem[] }[]) =>
  Object.fromEntries(
    list
      .filter(({ items }) => items.length > 0)
      .map(({ heading, items }) => [heading, items.map(({ title }) => title)]),
  );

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

  test('a phrase’s rows come first, under its title, in the core’s order', () => {
    const phrase = {
      title: 'Don’t Sleep',
      items: [
        {
          ...row('phrase:dont-sleep:stop', 'phrase'),
          title: 'Let the Mac Sleep Again',
        },
        { ...row('phrase:dont-sleep:dial', 'phrase'), title: 'For 2 Hours' },
        {
          ...row('phrase:dont-sleep:until', 'phrase'),
          title: 'Until Something Finishes…',
        },
      ],
    };
    const list = sections({
      phrase,
      timer: row('new-timer'),
      hits: [row('app:safari')],
      allow: [row('context:allow')],
    });
    assert.deepEqual(headings(list), [
      'Permission Needed',
      'Don’t Sleep',
      'Timer',
      'Results',
      'Use “zzqx” with…',
    ]);
    // Nothing is sorted again: the rows are as the core sent them, and the
    // section never takes the place of the results.
    assert.deepEqual(items(list)['Don’t Sleep'], [
      'Let the Mac Sleep Again',
      'For 2 Hours',
      'Until Something Finishes…',
    ]);
    assert.deepEqual(items(list).Results, ['app:safari']);
    // Without one, or with none to show, there is no section.
    assert.deepEqual(headings(sections({ phrase: null })), [
      'Use “zzqx” with…',
    ]);
    assert.deepEqual(
      headings(sections({ phrase: { title: 'Top', items: [] } })),
      ['Use “zzqx” with…'],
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

describe('System Settings’ rows, ordered as the core orders them', () => {
  const nightShift = [
    settingOption('Night Shift options', 'Displays'),
    settingOption('Night Shift', 'Displays'),
    settingOption('Enable Night Shift', 'Displays'),
  ];

  test('a pane found only by its words leaves the results, after the options titled with what is typed', () => {
    const list = sections({
      text: 'night shift',
      hits: [pane('Displays')],
      settings: nightShift,
    });
    assert.deepEqual(headings(list), [
      'System Settings',
      'Use “night shift” with…',
    ]);
    assert.deepEqual(items(list)['System Settings'], [
      'Night Shift options',
      'Night Shift',
      'Enable Night Shift',
      'Displays',
    ]);
  });

  test('a pane whose alias was typed whole stays in the results', () => {
    const displays = pane('Displays');
    const list = sections({
      text: 'night shift',
      hits: [displays],
      settings: nightShift,
      keep: displays.id,
    });
    assert.deepEqual(items(list).Results, ['Displays']);
    assert.deepEqual(items(list)['System Settings'], [
      'Night Shift options',
      'Night Shift',
      'Enable Night Shift',
    ]);
  });

  test('with no option titled with what is typed, the pane stays in the results', () => {
    const list = sections({
      text: 'firewall',
      hits: [pane('Network')],
      settings: [
        settingOption('Stealth Mode', 'Network', ['firewall']),
        settingOption('Block All Incoming Connections', 'Network', [
          'firewall',
        ]),
      ],
    });
    assert.deepEqual(items(list).Results, ['Network']);
    assert.deepEqual(items(list)['System Settings'], [
      'Stealth Mode',
      'Block All Incoming Connections',
    ]);
  });

  test('with an option titled with what is typed, the pane follows it', () => {
    const list = sections({
      text: 'firewall',
      hits: [pane('Network')],
      settings: [
        settingOption('Stealth Mode', 'Network', ['firewall']),
        settingOption('Firewall', 'Network'),
      ],
    });
    assert.equal(items(list).Results, undefined);
    assert.deepEqual(items(list)['System Settings'], [
      'Firewall',
      'Network',
      'Stealth Mode',
    ]);
  });

  test('a pane, app or option titled with what is typed moves nowhere', () => {
    const list = sections({
      text: 'displays',
      hits: [row('app:displays'), pane('Displays')],
      settings: [
        settingOption('Displays options', 'Displays'),
        settingOption('Resolution', 'Displays', ['displays']),
      ],
    });
    assert.deepEqual(items(list).Results, ['app:displays', 'Displays']);
    assert.deepEqual(items(list)['System Settings'], [
      'Displays options',
      'Resolution',
    ]);
  });

  test('only rows not already listed are settled, a few at most', () => {
    const many = Array.from({ length: 9 }, (_, n) =>
      settingOption(`Night Shift ${n}`, 'Displays'),
    );
    const list = sections({
      text: 'night shift',
      hits: [pane('Displays'), many[0]],
      settings: many,
    });
    assert.deepEqual(items(list).Results, ['Night Shift 0']);
    assert.deepEqual(items(list)['System Settings'], [
      ...many.slice(1, 1 + SETTING_ROWS).map(({ title }) => title),
      'Displays',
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

describe('the search field after the access view', () => {
  test('takes the keys after any answer, whichever button or none', () => {
    for (const before of [false, true]) {
      for (const now of [false, true]) {
        assert.equal(fieldTakesKeys({ before, now }, true), true);
      }
    }
  });

  test('takes them when the view closes by itself', () => {
    assert.equal(fieldTakesKeys({ before: true, now: false }, false), true);
  });

  test('leaves them alone while the view stays, so ⇥ reaches its buttons', () => {
    assert.equal(fieldTakesKeys({ before: true, now: true }, false), false);
    assert.equal(fieldTakesKeys({ before: false, now: true }, false), false);
    assert.equal(fieldTakesKeys({ before: false, now: false }, false), false);
  });
});

describe('Kept Open while access is waited for', () => {
  const waiting = { next: 'view', view: fileAccessView(true) } as const;
  const allow = (keptBefore: boolean): KeptOpenEvent => ({
    kind: 'answer',
    choice: 'fullDisk',
    keptBefore,
    answer: waiting,
  });
  /** Each event in turn, from not kept by the wait; what turned it off. */
  const run = (events: KeptOpenEvent[]) => {
    let byWait = false;
    const offs: number[] = [];
    events.forEach((event, at) => {
      const next = waitKeptOpen(byWait, event);
      byWait = next.byWait;
      if (next.turnOff) offs.push(at);
    });
    return { byWait, offs };
  };

  test('Allow turns it on for the wait', () => {
    assert.deepEqual(run([allow(false), { kind: 'keptOpen', on: true }]), {
      byWait: true,
      offs: [],
    });
  });

  test('goes once access is given', () => {
    assert.deepEqual(
      run([
        allow(false),
        { kind: 'keptOpen', on: true },
        {
          kind: 'answer',
          choice: null,
          keptBefore: true,
          answer: { next: 'files' },
        },
      ]).offs,
      [2],
    );
  });

  test('goes with another choice: Home Folder Only, or Not Now', () => {
    for (const [choice, answer] of [
      ['homeOnly', { next: 'files' }],
      ['notNow', { next: 'back' }],
    ] as const) {
      assert.deepEqual(
        run([
          allow(false),
          { kind: 'answer', choice, keptBefore: true, answer },
        ]).offs,
        [1],
      );
    }
  });

  test('goes when the wait ends without access', () => {
    assert.deepEqual(
      run([
        allow(false),
        {
          kind: 'answer',
          choice: null,
          keptBefore: true,
          answer: { next: 'view', view: fileAccessView(false) },
        },
      ]).offs,
      [1],
    );
  });

  test('goes when the launcher closes the view', () => {
    assert.deepEqual(run([allow(false), { kind: 'closed' }]).offs, [1]);
  });

  test('Allow pressed again keeps it the wait’s, and goes once', () => {
    assert.deepEqual(
      run([allow(false), allow(true), { kind: 'closed' }, { kind: 'closed' }])
        .offs,
      [2],
    );
  });

  test('left alone if the person had it on before', () => {
    assert.deepEqual(
      run([
        allow(true),
        {
          kind: 'answer',
          choice: 'homeOnly',
          keptBefore: true,
          answer: { next: 'files' },
        },
        { kind: 'closed' },
      ]),
      { byWait: false, offs: [] },
    );
  });

  test('left alone once the person turns it off, or it goes as the panel hides', () => {
    assert.deepEqual(
      run([
        allow(false),
        { kind: 'keptOpen', on: false },
        // Turned on again by the person: theirs now.
        { kind: 'keptOpen', on: true },
        { kind: 'closed' },
      ]),
      { byWait: false, offs: [] },
    );
  });

  test('nothing else turns it off', () => {
    assert.deepEqual(
      run([
        { kind: 'closed' },
        {
          kind: 'answer',
          choice: 'homeOnly',
          keptBefore: false,
          answer: { next: 'files' },
        },
        { kind: 'keptOpen', on: true },
      ]).offs,
      [],
    );
  });
});
