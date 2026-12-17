// The ⌘K menu with sub-menus, and a command disabled from it: what is
// listed as it is typed in, what the keys do, whose ⌘Z is, and how
// Settings words what was disabled.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  foldActions,
  MENU_START,
  type MenuState,
  OPEN_WITH,
} from 'offlane-core/shared/launcher/actionMenu';
import { deepLinkFor } from 'offlane-core/shared/launcher/deepLink';
import { arrangePins } from 'offlane-core/shared/launcher/pins';
import type {
  ActionDescriptor,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';
import { UNDO_KEY_MS } from 'offlane-core/shared/launcher/undo';
import { parseDeepLink } from '../../../main/deepLink';
import { panelList, unfoldActions } from '../../../shared/launcher/actionPanel';
import { menuKey } from '../../../shared/launcher/menuKeys';
import { pinWords } from '../../../shared/launcher/pinWords';
import { undoKeyIsLaunchers } from '../../../shared/launcher/undoKey';

const tool = (toolId: string, title: string): ActionDescriptor => ({
  id: 'open-in-tool',
  title,
  group: 'tools',
  toolId,
});

/** A file's actions, as the core lists them unfolded. */
const FLAT: ActionDescriptor[] = [
  { id: 'open', title: 'Open', group: 'main', shortcut: '↵' },
  { id: 'reveal', title: 'Show in Finder', group: 'file' },
  tool('trim-video', 'Open in Trim Video'),
  tool('compress-video', 'Open in Compress Video'),
  tool('video-to-gif', 'Open in Video to GIF'),
  { id: 'trash', title: 'Move to Trash', group: 'danger', destructive: true },
];

/** The same, as a launcher that draws sub-menus is given them. */
const FOLDED = foldActions(FLAT);

const titles = (actions: readonly ActionDescriptor[]) =>
  actions.map(({ title }) => title);

const listed = (filter: string) =>
  panelList(FOLDED, filter).sections.flatMap(({ actions }) => actions);

describe('the ⌘K menu’s list', () => {
  test('with nothing typed, the tools are one row that holds them', () => {
    assert.deepEqual(titles(listed('')), [
      'Open',
      'Show in Finder',
      OPEN_WITH,
      'Move to Trash',
    ]);
    assert.equal(listed('')[2].submenu?.length, 3);
    assert.equal(panelList(FOLDED, '').more, 0);
  });

  test('unfolded, every action is where it was', () => {
    assert.deepEqual(unfoldActions(FOLDED), FLAT);
    assert.deepEqual(unfoldActions(FLAT), FLAT);
  });

  test('typing finds what is inside a sub-menu, in one list, best first', () => {
    // The name's start before a word inside it; equal ones as given.
    assert.deepEqual(titles(listed('open')), [
      'Open',
      'Open in Trim Video',
      'Open in Compress Video',
      'Open in Video to GIF',
    ]);
    assert.deepEqual(titles(listed('gif')), ['Open in Video to GIF']);
    // No row holds a sub-menu while something is typed.
    assert.ok(listed('video').every(({ submenu }) => submenu === undefined));
    assert.equal(listed('video').length, 3);
  });

  test('typing a sub-menu’s own name finds what it holds', () => {
    // As a capture's Run Recipe holds the person's recipes.
    const recipes: ActionDescriptor[] = [
      { id: 'open', title: 'Open', group: 'main' },
      {
        id: 'run',
        title: 'Run Recipe',
        group: 'tools',
        keywords: ['recipe'],
        submenu: [
          {
            id: 'run',
            title: 'Pictures for the Web',
            group: 'tools',
            choice: 'recipe:a',
          },
          {
            id: 'run',
            title: 'Shrink Images',
            group: 'tools',
            choice: 'recipe:b',
          },
        ],
      },
      {
        id: 'delete',
        title: 'Delete Capture',
        group: 'danger',
        destructive: true,
      },
    ];
    const found = (filter: string) =>
      titles(
        panelList(recipes, filter).sections.flatMap(({ actions }) => actions),
      );
    assert.deepEqual(found('Run Recipe'), [
      'Pictures for the Web',
      'Shrink Images',
    ]);
    assert.deepEqual(found('recipe'), [
      'Pictures for the Web',
      'Shrink Images',
    ]);
    // Its own words still find one alone.
    assert.deepEqual(found('shrink'), ['Shrink Images']);
    // In the panel that folds the tools, so do their sub-menu's.
    assert.deepEqual(titles(listed(OPEN_WITH)), titles(FLAT.slice(2, 5)));
  });

  test('what its own words find comes before what its sub-menu’s name finds', () => {
    // A file's tools, folded into Open With by their own titles: "op"
    // matches Open With, which must not put every tool above Copy Path.
    const folded = foldActions([
      { id: 'open', title: 'Open', group: 'main' },
      tool('rotate-images', 'Rotate Images'),
      tool('shrink-images', 'Shrink Images'),
      { id: 'copy-path', title: 'Copy Path', group: 'file' },
    ]);
    const found = titles(
      panelList(folded, 'op').sections.flatMap(({ actions }) => actions),
    );
    assert.deepEqual(found, [
      'Open',
      'Copy Path',
      'Rotate Images',
      'Shrink Images',
    ]);
  });

  test('what can’t be undone is still last, however well it matches', () => {
    const found = titles(listed('t'));
    assert.equal(found.at(-1), 'Move to Trash');
    assert.ok(found.length > 1);
  });

  test('nothing matches: nothing is listed', () => {
    assert.deepEqual(panelList(FOLDED, 'zzzz').sections, []);
  });
});

describe('the ⌘K menu’s sub-menu keys', () => {
  const rows = listed('');
  const press = (key: string, state: MenuState, extra = {}) =>
    menuKey({ key, metaKey: false, ...extra }, state, rows);
  const stepOf = (key: string, state: MenuState) => {
    const effect = press(key, state);
    return effect?.kind === 'step' ? effect.step : assert.fail(key);
  };
  const onTools: MenuState = { selected: 2, open: false, sub: 0 };
  const inTools: MenuState = { selected: 2, open: true, sub: 0 };

  test('→ opens the row’s sub-menu, at its first action', () => {
    assert.deepEqual(stepOf('ArrowRight', onTools).state, inTools);
  });

  test('→ on a row with none is the field’s', () => {
    assert.equal(press('ArrowRight', MENU_START), null);
    assert.equal(press('ArrowLeft', onTools), null);
  });

  test('← closes it, back on the row it came from, and so does Esc', () => {
    assert.deepEqual(stepOf('ArrowLeft', inTools).state, onTools);
    const escaped = stepOf('Escape', inTools);
    assert.deepEqual(escaped.state, onTools);
    // Only the sub-menu: the menu stays.
    assert.notEqual(escaped.close, true);
    assert.equal(stepOf('Escape', onTools).close, true);
  });

  test('↵ opens it, and inside it runs what is selected', () => {
    const opened = stepOf('Enter', onTools);
    assert.deepEqual(opened.state, inTools);
    assert.equal(opened.run, undefined);
    const down = stepOf('ArrowDown', inTools).state;
    assert.deepEqual(down, { selected: 2, open: true, sub: 1 });
    assert.equal(stepOf('Enter', down).run?.toolId, 'compress-video');
  });

  test('↑ and ↓ stay inside the open sub-menu, stopping at its ends', () => {
    const last: MenuState = { selected: 2, open: true, sub: 2 };
    assert.deepEqual(stepOf('ArrowDown', last).state, last);
    assert.deepEqual(stepOf('ArrowUp', inTools).state, inTools);
  });

  test('an arrow held with ⌘, ⌥, ⌃ or ⇧ is the field’s', () => {
    for (const held of ['metaKey', 'altKey', 'ctrlKey', 'shiftKey']) {
      assert.equal(press('ArrowRight', onTools, { [held]: true }), null);
      assert.equal(press('ArrowLeft', inTools, { [held]: true }), null);
    }
  });

  test('⌘K closes the whole menu, a sub-menu open or not', () => {
    assert.deepEqual(press('k', inTools, { metaKey: true }), {
      kind: 'close',
    });
  });

  test('typed, the rows hold no sub-menu, so → and ← are the field’s', () => {
    const found = listed('open');
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      assert.equal(
        menuKey({ key, metaKey: false }, { ...MENU_START, selected: 1 }, found),
        null,
      );
    }
  });
});

describe('a command’s link', () => {
  test('is handed to the core as it was copied', () => {
    const url = deepLinkFor('command:system-sleep');
    assert.equal(url, 'offlane://run/command:system-sleep');
    assert.deepEqual(
      parseDeepLink(url, { ids: new Set(), takeFiles: new Set() }),
      { kind: 'run', url },
    );
  });
});

describe('a disabled command', () => {
  const item = (id: string, source: LauncherItem['source']): LauncherItem => ({
    id,
    source,
    title: id,
    actions: ['run'],
  });
  const sleep = item('command:system-sleep', 'command');
  const history = item('command:history', 'command');
  const sections = [{ heading: 'Commands', items: [sleep, history] }];
  const shown = (hidden: string[]) =>
    arrangePins(sections, { pinned: [], hidden }, [sleep, history], false)
      .flatMap(({ items }) => items)
      .map(({ id }) => id);

  test('is gone from what is listed, and back once enabled', () => {
    assert.deepEqual(shown([sleep.id]), [history.id]);
    assert.deepEqual(shown([]), [sleep.id, history.id]);
  });

  test('is said to be disabled in Settings, and turned back on there', () => {
    assert.deepEqual(
      pinWords({ id: sleep.id, title: 'Sleep', what: 'hidden' }),
      { note: 'Disabled: its hotkey and link are off too', button: 'Enable' },
    );
  });

  test('anything else hidden is shown again; a pin is unpinned', () => {
    assert.equal(
      pinWords({ id: 'app:Safari', title: 'Safari', what: 'hidden' }).button,
      'Show',
    );
    assert.equal(
      pinWords({
        id: 'hidden-action:trim-video',
        title: 'Trim',
        what: 'hidden',
      }).button,
      'Show',
    );
    assert.deepEqual(
      pinWords({ id: 'command:history', title: 'History', what: 'pin' }),
      { note: 'Pinned', button: 'Unpin' },
    );
    assert.equal(
      pinWords({
        id: 'action:video:trim-video',
        title: 'Trim',
        what: 'pin',
        kind: 'video',
      }).note,
      'Pinned for videos',
    );
    assert.equal(
      pinWords({
        id: 'action:document:translate',
        title: 'Translate',
        what: 'pin',
        kind: 'document',
      }).note,
      'Pinned for documents',
    );
  });
});

describe('⌘Z in the search field', () => {
  const long = UNDO_KEY_MS + 1;

  test('just after disabling a row, brings it back, though text is typed', () => {
    assert.ok(
      undoKeyIsLaunchers({ typed: true, sinceEditMs: 5000, sinceHideMs: 800 }),
    );
  });

  test('is the field’s again once anything is typed after', () => {
    assert.ok(
      !undoKeyIsLaunchers({ typed: true, sinceEditMs: 300, sinceHideMs: 800 }),
    );
  });

  test('is the field’s once the time to undo is up', () => {
    assert.ok(
      !undoKeyIsLaunchers({
        typed: true,
        sinceEditMs: long + 5000,
        sinceHideMs: long,
      }),
    );
    assert.ok(
      undoKeyIsLaunchers({
        typed: true,
        sinceEditMs: long,
        sinceHideMs: UNDO_KEY_MS,
      }),
    );
  });

  test('with nothing hidden, is the launcher’s only in a field long empty', () => {
    const none = { sinceHideMs: null };
    assert.ok(undoKeyIsLaunchers({ ...none, typed: false, sinceEditMs: long }));
    assert.ok(!undoKeyIsLaunchers({ ...none, typed: false, sinceEditMs: 500 }));
    assert.ok(!undoKeyIsLaunchers({ ...none, typed: true, sinceEditMs: long }));
  });
});
