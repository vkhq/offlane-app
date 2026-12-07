// The launcher's keys: the sets of ⌃ keys and the page keys that move the
// selection, the keys a handler asks for by name, and the Launcher Keys
// view written from the same table.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MENU_START } from 'offlane-core/shared/launcher/actionMenu';
import { ACTION_KEYS } from 'offlane-core/shared/launcher/commands';
import {
  DEFAULT_MOVE_KEYS,
  MOVE_KEY_LABELS,
  MOVE_KEY_SETS,
  type KeyPress,
  type MoveKeys,
} from 'offlane-core/shared/launcher/moveKeys';
import type { ActionDescriptor } from 'offlane-core/shared/launcher/types';
import {
  CHORDS,
  type ChordId,
  isKey,
  KEY_GROUPS,
  keysView,
  launcherKeys,
  lineStep,
  moveFor,
  movedIndex,
  PAGE_ROWS,
  reloads,
} from '../../../renderer/launcher/keys';
import { menuKey } from '../../../shared/launcher/menuKeys';

const BOTH: MoveKeys = { ctrlNP: true, ctrlJK: true };
const NONE: MoveKeys = { ctrlNP: false, ctrlJK: false };
const ctrl = (key: string): KeyPress => ({ key, ctrlKey: true });

/** The row selected after a key, from `selected` of `count` rows; the same
 *  row where the key isn't the launcher's. */
const after = (
  press: KeyPress,
  sets: MoveKeys,
  selected: number,
  count: number,
) => {
  const move = moveFor(press, sets);
  return move ? movedIndex(move, selected, count) : selected;
};

describe('the keys that move the selection', () => {
  test('↓ and ↑ move a row, going round at the ends', () => {
    assert.equal(after({ key: 'ArrowDown' }, NONE, 0, 3), 1);
    assert.equal(after({ key: 'ArrowDown' }, NONE, 2, 3), 0);
    assert.equal(after({ key: 'ArrowUp' }, NONE, 0, 3), 2);
  });

  test('⌃N and ⌃P move while their set is on, which it is to start with', () => {
    assert.equal(after(ctrl('n'), DEFAULT_MOVE_KEYS, 0, 3), 1);
    assert.equal(after(ctrl('p'), DEFAULT_MOVE_KEYS, 1, 3), 0);
    assert.equal(after(ctrl('p'), DEFAULT_MOVE_KEYS, 0, 3), 2);
    // Caps Lock gives the capital, which is the same key.
    assert.equal(after(ctrl('N'), DEFAULT_MOVE_KEYS, 0, 3), 1);
  });

  test('⌃J and ⌃K move once their set is on', () => {
    assert.equal(after(ctrl('j'), BOTH, 0, 3), 1);
    assert.equal(after(ctrl('k'), BOTH, 1, 3), 0);
    assert.equal(after(ctrl('j'), BOTH, 2, 3), 0);
  });

  test('a set that is off leaves its keys alone: ⌃K is the text field’s', () => {
    // No move means the handler doesn't take the key, so ⌃K deletes to the
    // end of the line as it does in any text field.
    assert.equal(moveFor(ctrl('k'), DEFAULT_MOVE_KEYS), null);
    assert.equal(moveFor(ctrl('j'), DEFAULT_MOVE_KEYS), null);
    assert.equal(moveFor(ctrl('n'), NONE), null);
    assert.equal(moveFor(ctrl('p'), NONE), null);
    // One set on doesn't turn the other on.
    assert.equal(moveFor(ctrl('n'), { ctrlNP: false, ctrlJK: true }), null);
  });

  test('with another modifier, a set’s key is some other key', () => {
    assert.equal(
      moveFor({ key: 'k', ctrlKey: true, metaKey: true }, BOTH),
      null,
    );
    assert.equal(
      moveFor({ key: 'n', ctrlKey: true, shiftKey: true }, BOTH),
      null,
    );
    assert.equal(
      moveFor({ key: 'n', ctrlKey: true, altKey: true }, BOTH),
      null,
    );
    // ⇧↓ chooses several files; it doesn't move.
    assert.equal(moveFor({ key: 'ArrowDown', shiftKey: true }, BOTH), null);
    // The letters alone are typed.
    assert.equal(moveFor({ key: 'n' }, BOTH), null);
  });

  test('the page keys move a page, with every set off, and stop at the ends', () => {
    assert.equal(after({ key: 'PageDown' }, NONE, 0, 30), PAGE_ROWS);
    assert.equal(after({ key: 'PageDown' }, NONE, 27, 30), 29);
    assert.equal(after({ key: 'PageDown' }, NONE, 29, 30), 29);
    assert.equal(after({ key: 'PageUp' }, NONE, 20, 30), 20 - PAGE_ROWS);
    assert.equal(after({ key: 'PageUp' }, NONE, 3, 30), 0);
    assert.equal(after({ key: 'PageUp' }, NONE, 0, 30), 0);
  });

  test('with no rows, nothing is selected past them', () => {
    for (const move of ['down', 'up', 'page-down', 'page-up'] as const) {
      assert.equal(movedIndex(move, 0, 0), 0);
    }
  });

  test('only a move by one row counts as a step: a page key recalls no search', () => {
    assert.equal(lineStep('down'), 1);
    assert.equal(lineStep('up'), -1);
    assert.equal(lineStep('page-up'), 0);
    assert.equal(lineStep('page-down'), 0);
    assert.equal(lineStep(null), 0);
  });
});

describe('the keys in the ⌘K menu', () => {
  const actions: ActionDescriptor[] = [
    { id: 'open', title: 'Open', group: 'main' },
    { id: 'reveal', title: 'Show in Finder', group: 'file' },
  ];
  const press = (key: string) => ({ key, ctrlKey: true, metaKey: false });
  const selectedAfter = (key: string, sets: MoveKeys, selected = 0) => {
    const effect = menuKey(
      press(key),
      { ...MENU_START, selected },
      actions,
      sets,
    );
    return effect?.kind === 'step' ? effect.step.state.selected : null;
  };

  test('each set that is on moves as ↓ and ↑ do', () => {
    assert.equal(selectedAfter('n', DEFAULT_MOVE_KEYS), 1);
    assert.equal(selectedAfter('p', DEFAULT_MOVE_KEYS, 1), 0);
    assert.equal(selectedAfter('j', BOTH), 1);
    assert.equal(selectedAfter('k', BOTH, 1), 0);
  });

  test('a set that is off leaves its keys to the filter field', () => {
    assert.equal(
      menuKey(press('k'), MENU_START, actions, DEFAULT_MOVE_KEYS),
      null,
    );
    assert.equal(menuKey(press('j'), MENU_START, actions), null);
    assert.equal(menuKey(press('n'), MENU_START, actions, NONE), null);
  });

  test('the page keys are not the menu’s', () => {
    assert.equal(
      menuKey({ key: 'PageDown', metaKey: false }, MENU_START, actions, BOTH),
      null,
    );
  });
});

describe('the keys asked for by name', () => {
  /** A key press that is the chord, from its symbols. */
  const pressOf = (chord: readonly string[]): KeyPress => ({
    key: chord[chord.length - 1].toLowerCase(),
    metaKey: chord.includes('⌘'),
    ctrlKey: chord.includes('⌃'),
    altKey: chord.includes('⌥'),
    shiftKey: chord.includes('⇧'),
  });
  const lettered = (Object.keys(CHORDS) as ChordId[]).filter(
    (id) => !['down', 'up'].includes(id),
  );

  test('each is pressed by its own keys and by no other’s', () => {
    for (const id of lettered) {
      for (const other of lettered) {
        assert.equal(
          isKey(pressOf(CHORDS[other].chord), id),
          id === other,
          `${other} pressed, asked for ${id}`,
        );
      }
    }
  });

  test('the modifiers are exact: ⌘⇧O is not ⌘O, nor ⌃⌘K ⌘K', () => {
    assert.equal(
      isKey({ key: 'O', metaKey: true, shiftKey: true }, 'choose-files'),
      false,
    );
    assert.equal(
      isKey({ key: 'O', metaKey: true, shiftKey: true }, 'add-files'),
      true,
    );
    assert.equal(
      isKey({ key: 'k', metaKey: true, ctrlKey: true }, 'actions'),
      false,
    );
    assert.equal(isKey({ key: 'k' }, 'actions'), false);
    // Caps Lock: the capital without ⇧ is the same key.
    assert.equal(isKey({ key: 'K', metaKey: true }, 'actions'), true);
  });

  test('a sign is taken with ⇧ too, where the keyboard only has it so', () => {
    assert.equal(isKey({ key: '/', metaKey: true }, 'keys'), true);
    assert.equal(
      isKey({ key: '/', metaKey: true, shiftKey: true }, 'keys'),
      true,
    );
    assert.equal(isKey({ key: '/' }, 'keys'), false);
  });

  test('⌘⇧R is taken, so the page is never loaded afresh, and is not ⌘R', () => {
    const press = { key: 'R', metaKey: true, shiftKey: true };
    assert.equal(reloads(press), true);
    assert.equal(isKey(press, 'repeat'), false);
    assert.equal(reloads({ key: 'r', metaKey: true }), false);
  });

  test('no two are the same keys', () => {
    const chords = Object.values(CHORDS).map(({ chord }) => chord.join(''));
    assert.equal(new Set(chords).size, chords.length);
  });
});

describe('the Launcher Keys view', () => {
  const rows = launcherKeys();
  const written = (chord: readonly string[]) => `**${chord.join('')}**`;

  test('lists every key a handler asks for', () => {
    const { markdown } = keysView(DEFAULT_MOVE_KEYS);
    for (const { chord, does } of Object.values(CHORDS)) {
      assert.ok(markdown.includes(`${written(chord)} ${does}`), chord.join(''));
    }
  });

  test('lists each set’s keys as the core has them, and the page keys', () => {
    const { markdown } = keysView(BOTH);
    for (const set of MOVE_KEY_SETS) {
      assert.ok(markdown.includes(written(MOVE_KEY_LABELS[set].down)));
      assert.ok(markdown.includes(written(MOVE_KEY_LABELS[set].up)));
    }
    assert.ok(markdown.includes('Page Down'));
    assert.ok(markdown.includes('Page Up'));
    assert.ok(!markdown.includes('(off'));
  });

  test('lists every key that does an action from the list, once', () => {
    const { markdown } = keysView(DEFAULT_MOVE_KEYS);
    for (const keys of new Set(Object.values(ACTION_KEYS))) {
      assert.equal(markdown.split(`**${keys}**`).length, 2, keys);
    }
  });

  test('says which sets are off, in the list and at the side', () => {
    const view = keysView(DEFAULT_MOVE_KEYS);
    const lines = view.markdown.split('\n');
    const line = (keys: string) =>
      lines.find((one) => one.startsWith(`- **${keys}**`)) ?? '';
    assert.ok(line('⌃J').endsWith('(off: Settings › Launcher)'));
    assert.ok(line('⌃K').endsWith('(off: Settings › Launcher)'));
    assert.ok(!line('⌃N').includes('(off'));
    assert.deepEqual(view.metadata, [
      { label: '⌃N and ⌃P', value: 'On' },
      { label: '⌃J and ⌃K', value: 'Off' },
    ]);
    assert.deepEqual(
      keysView(NONE).metadata?.map(({ value }) => value),
      ['Off', 'Off'],
    );
  });

  test('is a page with a heading for each group, in order, none empty', () => {
    const view = keysView(DEFAULT_MOVE_KEYS);
    assert.equal(view.type, 'detail');
    assert.equal(view.title, 'Launcher Keys');
    assert.equal(view.markdown.match(/^## /gm)?.length, KEY_GROUPS.length);
    for (const group of KEY_GROUPS) {
      assert.ok(
        rows.some((row) => row.group === group),
        group,
      );
    }
    assert.deepEqual(
      rows.map((row) => KEY_GROUPS.indexOf(row.group)),
      rows.map((row) => KEY_GROUPS.indexOf(row.group)).sort((a, b) => a - b),
    );
  });

  test('says what each key does plainly: a sentence with no full stop', () => {
    for (const { does, chords } of rows) {
      assert.ok(does.length > 0 && !does.endsWith('.'), does);
      assert.ok(chords.length > 0 && chords.every((chord) => chord.length > 0));
    }
  });
});
