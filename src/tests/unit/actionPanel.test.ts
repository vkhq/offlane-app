import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { PANEL_TOOLS, panelList } from '../../shared/launcher/actionPanel';
import {
  type CheckedItem,
  COLOUR_ACTIONS,
  describeActions,
  ITEM_ACTIONS,
  SECONDARY_ACTION,
} from 'offlane-core/shared/launcher/commands';
import type { ActionDescriptor } from 'offlane-core/shared/launcher/types';
import { toolItems } from './launcherItems';

/** Every kind of item, as main checks it. */
const ITEMS: CheckedItem[] = [
  { kind: 'app', itemId: 'app:/Applications/Safari.app' },
  { kind: 'file', itemId: 'file:/Users/me/a.mov' },
  { kind: 'file', itemId: 'output:/Users/me/a.gif' },
  { kind: 'tool', itemId: 'tool:trim-video', toolId: 'trim-video' },
  { kind: 'command', itemId: 'command:history', id: 'command:history' },
  {
    kind: 'command',
    itemId: 'command:system-empty-trash',
    id: 'command:system-empty-trash',
  },
  { kind: 'setting', itemId: 'setting:wifi' },
  { kind: 'quicklink', itemId: 'quicklink:a', id: 'a' },
  { kind: 'clip', itemId: 'clip:1', id: 1 },
  { kind: 'snippet', itemId: 'snippet:a', id: 'a' },
  { kind: 'script', itemId: 'script:a', id: 'a' },
  { kind: 'timer', itemId: 'timer:a' },
  { kind: 'calc', itemId: 'calc:answer' },
  { kind: 'held', itemId: 'held:h1:mute-video' },
  {
    kind: 'character',
    itemId: 'character:😀',
    character: '😀',
    row: 'cell',
  },
  { kind: 'capture', itemId: 'capture:1', id: 1 },
  { kind: 'menu', itemId: 'menu:1' },
  {
    kind: 'window-layout',
    itemId: 'window-layout:abcd1234',
    set: 'layout',
    id: 'abcd1234',
  },
  {
    kind: 'window-layout',
    itemId: 'window-command:abcd1234',
    set: 'command',
    id: 'abcd1234',
  },
  { kind: 'window', itemId: 'window:1' },
  { kind: 'travel', itemId: 'travel:typed' },
  {
    kind: 'pad',
    itemId: 'pad:0123456789abcdef0123456789abcdef',
    id: '0123456789abcdef0123456789abcdef',
  },
];

/** The first item of a kind. */
const first = (kind: CheckedItem['kind']) =>
  ITEMS.find((item) => item.kind === kind)!;

const tools = [
  { id: 'trim-video', name: 'Trim Video' },
  { id: 'compress-video', name: 'Compress Video' },
];

describe('every kind of item keeps its actions in the ⌘K panel', () => {
  for (const item of ITEMS) {
    test(item.itemId, () => {
      const actions = describeActions(
        item,
        item.kind === 'file' ? tools : [],
        item.kind === 'file' || item.kind === 'held'
          ? [{ toolId: 'mute-video', title: 'Mute Video' }]
          : [],
      );
      // The same ids as before, each once. A hotkey and a link aren't for
      // what is asked twice, and a colour's formats are only for an answer
      // that is a colour.
      const own = actions.filter(({ group }) => group !== 'tools');
      assert.deepEqual(
        new Set(own.map(({ id }) => id)),
        new Set(
          ITEM_ACTIONS[item.kind].filter(
            (id) =>
              !Object.hasOwn(COLOUR_ACTIONS, id) &&
              ((id !== 'set-hotkey' && id !== 'copy-deep-link') ||
                item.itemId !== 'command:system-empty-trash'),
          ),
        ),
      );
      // ↵ first, ⌘↵ second where there is one. A journey's lists all it
      // may have; each of its rows has only some, and Open in Maps, ⌘↵,
      // is second of those its rows have.
      assert.equal(actions[0].shortcut, '↵');
      assert.equal(actions[0].id, ITEM_ACTIONS[item.kind][0]);
      const secondary = SECONDARY_ACTION[item.kind];
      if (secondary) {
        const at = item.kind === 'travel' ? actions.length - 1 : 1;
        assert.deepEqual(
          [actions[at].id, actions[at].shortcut],
          [secondary, '⌘↵'],
        );
      }
      // In group order, and what can't be undone last and red, unless it is
      // what ↵ does.
      const order = ['main', 'file', 'tools', 'danger'];
      const groups = actions.map(({ group }) => order.indexOf(group));
      assert.deepEqual(
        groups,
        [...groups].sort((a, b) => a - b),
      );
      for (const action of actions.slice(1)) {
        assert.equal(action.destructive === true, action.group === 'danger');
      }
    });
  }

  test('a command can be disabled, and linked to unless it is asked twice', () => {
    const titles = (item: CheckedItem) =>
      describeActions(item).map(({ title }) => title);
    assert.deepEqual(titles(ITEMS[4]), [
      'Run Command',
      'Set Alias…',
      'Set Hotkey…',
      'Copy Deep Link',
      'Pin',
      'Unpin',
      'Disable Command',
      'Reset Ranking',
    ]);
    assert.deepEqual(titles(ITEMS[5]), [
      'Run Command',
      'Set Alias…',
      'Pin',
      'Unpin',
      'Disable Command',
      'Reset Ranking',
    ]);
  });

  test('an answer that is a colour can be copied in every format', () => {
    const calc = ITEMS.find(({ kind }) => kind === 'calc')!;
    const ids = (copy: string) =>
      describeActions(calc, [], [], { copy }).map(({ id }) => id);
    assert.deepEqual(ids('42'), ['copy-result', 'copy-expression']);
    assert.deepEqual(ids('#ff8800'), [
      'copy-result',
      'copy-expression',
      'copy-hex',
      'copy-rgb',
      'copy-hsl',
      'copy-oklch',
      'copy-swiftui',
    ]);
  });

  test('a character is pasted, copied, given a skin tone or words', () => {
    const character = ITEMS.find(({ kind }) => kind === 'character')!;
    assert.deepEqual(
      describeActions(character).map(({ title, shortcut }) => [
        title,
        shortcut,
      ]),
      [
        ['Paste', '↵'],
        ['Copy to Clipboard', '⌘C'],
        ['Choose Skin Tone…', undefined],
        ['Use This Skin Tone', undefined],
        ['Set Search Words…', undefined],
        ['Clear Used Lately', undefined],
      ],
    );
  });

  test('a screenshot is opened, shown in Finder, looked at or copied', () => {
    const capture = ITEMS.find(({ kind }) => kind === 'capture')!;
    assert.deepEqual(
      describeActions(capture).map(({ title, shortcut }) => [title, shortcut]),
      [
        ['Open', '↵'],
        ['Show in Finder', '⌘↵'],
        ['Quick Look', '⌘Y'],
        ['Copy File', '⌘C'],
      ],
    );
  });

  test('an app is said what it is, hidden, quit, opened again or removed', () => {
    assert.deepEqual(
      describeActions(first('app')).map(({ title, group }) => [title, group]),
      [
        ['Open Application', 'main'],
        ['Reveal in Finder', 'main'],
        ['Show Info', 'main'],
        ['Hide Application', 'main'],
        ['Quit Application', 'main'],
        ['Restart Application', 'main'],
        ['Remove App…', 'main'],
        ['Set Alias…', 'main'],
        ['Set Hotkey…', 'main'],
        ['Copy Deep Link', 'main'],
        ['Pin', 'main'],
        ['Unpin', 'main'],
        ['Hide from Launcher', 'main'],
        ['Reset Ranking', 'main'],
        ['Copy Path', 'file'],
        ['Force Quit Application', 'danger'],
      ],
    );
  });

  test('a menu item is used; its other rows ask for Accessibility or read again', () => {
    assert.deepEqual(
      describeActions(first('menu')).map(({ title, shortcut }) => [
        title,
        shortcut,
      ]),
      [
        ['Use Menu Item', '↵'],
        ['Allow Accessibility', undefined],
        ['Read the Menus Again', undefined],
      ],
    );
  });

  test('a saved layout is applied, a window command run, and either deleted', () => {
    const titles = (item: CheckedItem) =>
      describeActions(item).map(({ title }) => title);
    const [layout, command] = ITEMS.filter(
      ({ kind }) => kind === 'window-layout',
    );
    assert.deepEqual(titles(layout), [
      'Apply Layout',
      'Set Alias…',
      'Set Hotkey…',
      'Copy Deep Link',
      'Reset Ranking',
      'Delete Layout',
    ]);
    assert.deepEqual(titles(command), [
      'Run Command',
      'Set Alias…',
      'Set Hotkey…',
      'Copy Deep Link',
      'Reset Ranking',
      'Delete Command',
    ]);
  });

  test('a window is switched to, closed, minimised, moved or laid out', () => {
    assert.deepEqual(
      describeActions(first('window')).map(({ title }) => title),
      [
        'Switch to Window',
        'Close Window',
        'Minimise Window',
        'Move to Display…',
        'Lay Out Window…',
        'Allow Accessibility',
        'Allow Screen Recording',
        'Move Window Here',
        'Use This Layout',
      ],
    );
  });

  test('a journey’s travel time is shown, copied or opened in Maps', () => {
    assert.deepEqual(
      describeActions(first('travel')).map(({ title, shortcut }) => [
        title,
        shortcut,
      ]),
      [
        ['Show Travel Time', '↵'],
        ['Copy Travel Time', undefined],
        ['Open in Maps', '⌘↵'],
      ],
    );
  });

  test('a Pad page is opened, its text copied, or it put in the bin', () => {
    assert.deepEqual(
      describeActions(first('pad')).map(({ title, shortcut, group }) => [
        title,
        shortcut,
        group,
      ]),
      [
        ['Open in Pad', '↵', 'main'],
        ['Copy Text', '⌘↵', 'main'],
        ['Reset Ranking', undefined, 'main'],
        ['Move to Bin', undefined, 'danger'],
      ],
    );
  });

  test('Quick Look keeps ⌘Y, a quicklink’s Fill In ⇥, a copy’s Pin ⌘⇧P', () => {
    const shortcut = (item: CheckedItem, id: string) =>
      describeActions(item).find((action) => action.id === id)?.shortcut;
    assert.equal(shortcut(ITEMS[1], 'quick-look'), '⌘Y');
    assert.equal(shortcut(ITEMS[7], 'fill'), '⇥');
    assert.equal(shortcut(ITEMS[8], 'pin'), '⌘⇧P');
    assert.equal(shortcut(ITEMS[8], 'delete-clip'), '⌃X');
  });

  test('on a file, Reveal in Finder is second, not after the tools', () => {
    const actions = describeActions(ITEMS[1], tools, [
      { toolId: 'mute-video', title: 'Mute Video' },
    ]);
    assert.equal(actions[1].title, 'Reveal in Finder');
    assert.equal(actions.at(-1)?.title, 'Move to Trash');
  });
});

/** A video's actions, with a tool's words as the page adds them. */
function videoActions(count = 2): ActionDescriptor[] {
  const ids = toolItems
    .map(({ id }) => id.slice('tool:'.length))
    .filter((id) => id.includes('video'))
    .slice(0, count);
  return describeActions(
    ITEMS[1],
    ids.map((id) => ({
      id,
      name: toolItems.find((tool) => tool.id === `tool:${id}`)!.title,
    })),
  ).map((action) =>
    action.toolId
      ? {
          ...action,
          keywords: toolItems.find(
            (tool) => tool.id === `tool:${action.toolId}`,
          )?.keywords,
        }
      : action,
  );
}

describe('the panel’s list', () => {
  test('with nothing typed: the groups, in order', () => {
    const { sections, more } = panelList(videoActions(), '');
    assert.deepEqual(
      sections.map(({ group }) => group),
      ['main', 'file', 'tools', 'danger'],
    );
    assert.equal(more, 0);
  });

  test('at most six tools until something is typed', () => {
    const all = videoActions(20);
    const tools = all.filter(({ group }) => group === 'tools').length;
    assert.ok(tools > PANEL_TOOLS);
    const { sections, more } = panelList(all, '');
    const shown = sections.find(({ group }) => group === 'tools');
    assert.equal(shown?.actions.length, PANEL_TOOLS);
    assert.equal(more, tools - PANEL_TOOLS);
    // Typed, every one that matches.
    const found = panelList(all, 'open in').sections.flatMap(
      ({ actions }) => actions,
    );
    assert.equal(found.filter(({ group }) => group === 'tools').length, tools);
  });

  test('“shrink” finds Open in Compress Video, first', () => {
    const [first] = panelList(videoActions(20), 'shrink').sections[0].actions;
    assert.equal(first.title, 'Open in Compress Video');
  });

  test('typed: best first, by title and words', () => {
    const titles = (filter: string) =>
      panelList(videoActions(), filter).sections.flatMap(({ actions }) =>
        actions.map(({ title }) => title),
      );
    assert.equal(titles('reveal')[0], 'Reveal in Finder');
    assert.equal(titles('finder')[0], 'Reveal in Finder');
    assert.equal(titles('preview')[0], 'Quick Look');
    assert.deepEqual(titles('zzzz'), []);
  });

  test('typed, what can’t be undone is still last', () => {
    const titles = panelList(videoActions(), 'delete').sections.flatMap(
      ({ actions }) => actions.map(({ title }) => title),
    );
    assert.equal(titles.at(-1), 'Move to Trash');
  });
});
