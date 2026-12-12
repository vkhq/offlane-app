import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type KeysEntry,
  type KeysPage,
  type KeysRow,
  withProblems,
} from 'offlane-core/shared/launcher/keysPage';
import {
  aliasChange,
  errorLines,
  keysRequest,
  keysSections,
  offNote,
  problemLines,
  recordedKey,
  recordingNote,
  removal,
  suggestionButton,
  wholeKeysPage,
} from '../../shared/launcher/keysPage';

const all = { alias: true, hotkey: true, remove: true };

const entry = (
  itemId: string,
  kind: KeysEntry['kind'],
  rest: Partial<KeysEntry> = {},
): KeysEntry => ({ itemId, kind, title: itemId, can: all, ...rest });

const row = (
  itemId: string,
  kind: KeysEntry['kind'],
  rest: Partial<KeysRow> = {},
): KeysRow => ({ ...entry(itemId, kind), problems: [], ...rest });

const launcher = entry('launcher', 'launcher', {
  title: 'Show Launcher',
  hotkey: 'Alt+Space',
  can: { alias: false, hotkey: true, remove: false },
});

const press = (
  key: string,
  code: string,
  held: Partial<
    Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', true>
  > = {},
) => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

describe('what the page asks main to change', () => {
  test('only the parts the page named are passed on', () => {
    assert.deepEqual(keysRequest('tool:x', { alias: 'x' }), {
      itemId: 'tool:x',
      alias: 'x',
    });
    assert.deepEqual(keysRequest('tool:x', { hotkey: null }), {
      itemId: 'tool:x',
      hotkey: null,
    });
    assert.deepEqual(
      keysRequest('tool:x', { alias: '', hotkey: 'Control+Alt+C' }),
      { itemId: 'tool:x', alias: '', hotkey: 'Control+Alt+C' },
    );
  });

  test('anything else the page added is dropped', () => {
    assert.deepEqual(
      keysRequest('tool:x', { alias: 'x', enabled: false, itemId: 'app:y' }),
      { itemId: 'tool:x', alias: 'x' },
    );
  });

  test('a part that is only inherited doesn’t count as named', () => {
    const change = Object.create({ alias: 'x' }) as object;
    assert.throws(() => keysRequest('tool:x', change), /Invalid request/);
  });

  test('a change that names no part, or isn’t one, is refused', () => {
    for (const change of [{}, { enabled: true }, null, undefined, 'x', 7, []]) {
      assert.throws(
        () => keysRequest('tool:x', change),
        /Invalid request/,
        JSON.stringify(change),
      );
    }
  });
});

describe('reading the whole page', () => {
  const part = (ids: string[], next?: number): KeysPage => ({
    rows: ids.map((id) => row(id, 'tool')),
    total: 5,
    systemKnown: true,
    ...(next !== undefined && { next }),
  });

  test('one part is the whole page, and nothing more is asked', async () => {
    const asked: number[] = [];
    const whole = await wholeKeysPage(
      { ...part(['a', 'b']), suggestions: [] },
      async (from) => {
        asked.push(from);
        return part([]);
      },
    );
    assert.deepEqual(asked, []);
    assert.deepEqual(
      whole.rows.map(({ itemId }) => itemId),
      ['a', 'b'],
    );
    assert.deepEqual(whole.suggestions, []);
    assert.equal(Object.hasOwn(whole, 'next'), false);
  });

  test('each part after the first is asked for from where the last ended', async () => {
    const asked: number[] = [];
    const parts: Record<number, KeysPage> = {
      2: part(['c', 'd'], 4),
      4: part(['e']),
    };
    const whole = await wholeKeysPage(part(['a', 'b'], 2), async (from) => {
      asked.push(from);
      return parts[from];
    });
    assert.deepEqual(asked, [2, 4]);
    assert.deepEqual(
      whole.rows.map(({ itemId }) => itemId),
      ['a', 'b', 'c', 'd', 'e'],
    );
    assert.equal(whole.total, 5);
    assert.equal(Object.hasOwn(whole, 'next'), false);
  });

  test('a row that moved between two parts is kept once', async () => {
    const whole = await wholeKeysPage(part(['a', 'b'], 2), async () =>
      part(['b', 'c']),
    );
    assert.deepEqual(
      whole.rows.map(({ itemId }) => itemId),
      ['a', 'b', 'c'],
    );
  });

  test('a part that doesn’t move on ends the asking', async () => {
    let asked = 0;
    await wholeKeysPage(part(['a'], 1), async () => {
      asked += 1;
      return part(['b'], 1);
    });
    assert.equal(asked, 1);
  });

  test('no more parts are asked for than the most allowed', async () => {
    let asked = 0;
    await wholeKeysPage(
      part(['a'], 1),
      async (from) => {
        asked += 1;
        return part([`row-${from}`], from + 1);
      },
      4,
    );
    assert.equal(asked, 3);
  });

  test('a part that can’t be read fails the whole', async () => {
    await assert.rejects(
      wholeKeysPage(part(['a'], 1), async () => {
        throw new Error('The launcher is off');
      }),
      /The launcher is off/,
    );
  });
});

describe('the page’s sections', () => {
  test('rows are grouped by kind, in the core’s order, under its headings', () => {
    const sections = keysSections([
      row('launcher', 'launcher'),
      row('tool:b', 'tool'),
      row('tool:a', 'tool'),
      row('snippet:1', 'snippet'),
      row('app:gone', 'gone'),
    ]);
    assert.deepEqual(
      sections.map(({ title, rows }) => [
        title,
        rows.map(({ itemId }) => itemId),
      ]),
      [
        ['Launcher', ['launcher']],
        // As they came: their order is the core's.
        ['Tools', ['tool:b', 'tool:a']],
        ['Snippets', ['snippet:1']],
        ['No Longer There', ['app:gone']],
      ],
    );
  });

  test('rows out of order still land under their own kind', () => {
    const sections = keysSections([
      row('snippet:1', 'snippet'),
      row('tool:a', 'tool'),
      row('snippet:2', 'snippet'),
    ]);
    assert.deepEqual(
      sections.map(({ kind, rows }) => [kind, rows.length]),
      [
        ['tool', 1],
        ['snippet', 2],
      ],
    );
  });

  test('no rows, no sections', () => {
    assert.deepEqual(keysSections([]), []);
  });
});

describe('what is wrong with a row', () => {
  // The core's own rules make the problems, so the words stay theirs.
  const rows = withProblems(
    [
      launcher,
      entry('tool:a', 'tool', {
        title: 'Compress Video',
        alias: 'cv',
        hotkey: 'Command+Shift+3',
      }),
      entry('tool:b', 'tool', {
        title: 'Trim Video',
        alias: 'CV',
        hotkey: 'Alt+Space',
      }),
      entry('tool:c', 'tool', { title: 'Crop Video', hotkey: 'Control+Alt+C' }),
    ],
    [
      {
        id: 28,
        accelerator: 'Command+Shift+3',
        name: 'Save Picture of Screen as a File',
      },
    ],
  );
  const lines = (itemId: string) =>
    problemLines(rows.find((one) => one.itemId === itemId) as KeysRow);

  test('a hotkey macOS has is named with what macOS uses it for', () => {
    assert.deepEqual(lines('tool:a'), [
      '⇧⌘3: macOS uses it for Save Picture of Screen as a File.',
      '“cv”: “Trim Video” has it too.',
    ]);
  });

  test('two rows with the same hotkey or short name each say so', () => {
    assert.deepEqual(lines('tool:b'), [
      '⌥Space: The launcher has it too.',
      '“CV”: “Compress Video” has it too.',
    ]);
    assert.deepEqual(lines('launcher'), ['⌥Space: “Trim Video” has it too.']);
  });

  test('a row with nothing wrong says nothing', () => {
    assert.deepEqual(lines('tool:c'), []);
  });

  test('a hotkey macOS didn’t give says so', () => {
    const [refused] = withProblems(
      [entry('tool:c', 'tool', { hotkey: 'Control+Alt+C', hotkeyOk: false })],
      [],
    );
    assert.deepEqual(problemLines(refused), [
      '⌃⌥C: Another app is using it, or macOS refused it.',
    ]);
  });
});

describe('a row that is off', () => {
  test('one that works says nothing', () => {
    assert.equal(offNote(row('tool:a', 'tool')), null);
  });

  test('the launcher’s says the launcher is off', () => {
    assert.equal(
      offNote({ ...launcher, problems: [], off: true }),
      'The launcher is turned off.',
    );
  });

  test('a hidden item’s says it works again once it is back', () => {
    assert.match(
      offNote(row('tool:a', 'tool', { off: true })) ?? '',
      /^Hidden or disabled/,
    );
  });

  test('one that is gone says so', () => {
    const gone = row('app:/Applications/Gone.app', 'app', {
      off: true,
      can: { alias: false, hotkey: false, remove: true },
    });
    assert.match(offNote(gone) ?? '', /^No longer on this Mac/);
  });

  test('a setting macOS no longer has says so, and can still be removed', () => {
    const missing = row(
      'setting:com.apple.Gone-Settings.extension',
      'setting',
      {
        title: 'Gone',
        hotkey: 'Control+Alt+G',
        off: true,
        missing: true,
        can: { alias: false, hotkey: false, remove: true },
      },
    );
    assert.equal(offNote(missing), 'Not in System Settings on this Mac.');
    assert.deepEqual(removal(missing), { hotkey: null });
  });

  test('one that is only off is not said to be missing', () => {
    const gone = row('setting:com.apple.Gone-Settings.extension', 'setting', {
      off: true,
      can: { alias: false, hotkey: false, remove: true },
    });
    assert.match(offNote(gone) ?? '', /^No longer on this Mac/);
  });
});

describe('removing and renaming', () => {
  test('Remove takes away all a row has, and only that', () => {
    assert.deepEqual(
      removal(row('tool:a', 'tool', { alias: 'a', hotkey: 'Control+Alt+A' })),
      { alias: null, hotkey: null },
    );
    assert.deepEqual(removal(row('tool:a', 'tool', { alias: 'a' })), {
      alias: null,
    });
    assert.deepEqual(
      removal(row('tool:a', 'tool', { hotkey: 'Control+Alt+A' })),
      { hotkey: null },
    );
  });

  test('the launcher’s hotkey can’t be removed', () => {
    assert.equal(removal({ ...launcher, problems: [] }), null);
  });

  test('a row with nothing has nothing to remove', () => {
    assert.equal(removal(row('tool:a', 'tool')), null);
  });

  test('a short name as typed is trimmed, and an empty one removes it', () => {
    const named = row('tool:a', 'tool', { alias: 'cv' });
    assert.deepEqual(aliasChange(named, ' vid '), { alias: 'vid' });
    assert.deepEqual(aliasChange(named, '  '), { alias: null });
    assert.deepEqual(aliasChange(row('tool:a', 'tool'), 'cv'), { alias: 'cv' });
  });

  test('the short name a row has already asks for nothing', () => {
    assert.equal(
      aliasChange(row('tool:a', 'tool', { alias: 'cv' }), 'cv '),
      null,
    );
    assert.equal(aliasChange(row('tool:a', 'tool'), ' '), null);
  });
});

describe('recording a hotkey', () => {
  test('a modifier alone, or a key that can’t be one, keeps listening', () => {
    assert.deepEqual(
      recordedKey(press('Meta', 'MetaLeft', { metaKey: true }), true),
      {
        kind: 'wait',
      },
    );
    assert.deepEqual(recordedKey(press('c', 'KeyC'), true), { kind: 'wait' });
    assert.deepEqual(
      recordedKey(press('C', 'KeyC', { shiftKey: true }), true),
      { kind: 'wait' },
    );
  });

  test('keys with ⌘, ⌃ or ⌥ are the hotkey', () => {
    assert.deepEqual(
      recordedKey(press('c', 'KeyC', { ctrlKey: true, altKey: true }), true),
      { kind: 'hotkey', accelerator: 'Control+Alt+C' },
    );
  });

  test('Esc alone cancels', () => {
    assert.deepEqual(recordedKey(press('Escape', 'Escape'), true), {
      kind: 'cancel',
    });
    assert.deepEqual(recordedKey(press('Escape', 'Escape'), false), {
      kind: 'cancel',
    });
  });

  test('⌫ alone removes the hotkey, where the row may lose it', () => {
    assert.deepEqual(recordedKey(press('Backspace', 'Backspace'), true), {
      kind: 'clear',
    });
    assert.deepEqual(recordedKey(press('Delete', 'Delete'), true), {
      kind: 'clear',
    });
  });

  test('⌫ does nothing for the launcher, which must keep one', () => {
    assert.deepEqual(recordedKey(press('Backspace', 'Backspace'), false), {
      kind: 'wait',
    });
  });

  test('⌃⌫ is a hotkey, not a removal', () => {
    assert.deepEqual(
      recordedKey(press('Backspace', 'Backspace', { ctrlKey: true }), true),
      { kind: 'hotkey', accelerator: 'Control+Backspace' },
    );
  });

  test('the note names ⌫ only where it does something', () => {
    assert.match(recordingNote(true), /⌫ removes it/);
    assert.doesNotMatch(recordingNote(false), /⌫/);
  });
});

describe('words', () => {
  test('an offered hotkey’s button shows its keys as symbols', () => {
    assert.equal(
      suggestionButton({
        itemId: 'tool:a',
        title: 'Compress Video',
        hotkey: 'Control+Alt+C',
      }),
      'Use ⌃⌥C',
    );
  });

  test('what couldn’t be changed reads as sentences, the hotkey’s first', () => {
    assert.deepEqual(errorLines(undefined), []);
    assert.deepEqual(errorLines({}), []);
    assert.deepEqual(
      errorLines({
        alias: 'Start with a letter or a digit',
        hotkey: 'Every app uses that one',
      }),
      ['Every app uses that one.', 'Start with a letter or a digit.'],
    );
  });
});
