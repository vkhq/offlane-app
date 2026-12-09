import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type {
  LauncherNative,
  PasteboardItems,
} from '../../main/launcher/native';
import { Selection } from '../../main/launcher/screen/selection';

const TEXT = 'public.utf8-plain-text';

function make() {
  const state = {
    count: 1,
    board: [
      [
        [TEXT, Buffer.from('mine')],
        ['public.html', Buffer.from('<b>mine</b>')],
      ],
    ] as PasteboardItems,
    front: { pid: 10, bundleId: 'com.example.notes', name: 'Notes' },
    trusted: true,
    secure: false,
    selected: null as string | null,
    hidden: 0,
    held: [] as boolean[],
    /** What the app in front pasted. */
    pasted: [] as string[],
    /** What ⌘C puts there. */
    copies: null as string | null,
    activated: [] as number[],
    tooBig: false,
    /** How many times ← was pressed. */
    lefts: 0,
    /** Every key pressed, in order. */
    keys: [] as string[],
    onPaste: () => {},
    onHide: () => {},
    onWait: () => {},
  };
  const put = (items: PasteboardItems) => {
    state.board = items;
    state.count += 1;
    return state.count;
  };
  const text = () =>
    state.board[0]?.find(([type]) => type === TEXT)?.[1].toString() ?? '';
  const native: LauncherNative = {
    changeCount: () => state.count,
    readItems: () => (state.tooBig ? null : state.board),
    writeItems: put,
    frontmostApp: () => state.front,
    windowBounds: () => null,
    filePaths: () => [],
    dragState: () => ({ buttons: 0, dragCount: 0 }),
    activate: (pid) => {
      state.activated.push(pid);
      return true;
    },
    selectedText: () => state.selected,
    postKeys: (keys) => {
      state.keys.push(keys);
      if (keys === 'cmd+v') {
        state.pasted.push(text());
        state.onPaste();
      } else if (keys === 'cmd+c' && state.copies !== null) {
        put([[[TEXT, Buffer.from(state.copies)]]]);
      } else if (keys === 'left') {
        state.lefts += 1;
      }
      return true;
    },
    secureInput: () => state.secure,
    automation: () => 'unknown',
  };
  let loaded: LauncherNative | null = native;
  const selection = new Selection({
    native: () => loaded,
    trusted: () => state.trusted,
    readText: async () => text(),
    hidePanel: async () => {
      state.hidden += 1;
      state.onHide();
    },
    holdHistory: (on) => void state.held.push(on),
    wait: async () => state.onWait(),
  });
  return {
    state,
    selection,
    put,
    text,
    without: () => {
      loaded = null;
    },
  };
}

describe('pasting', () => {
  test('puts it in the app in front, and the clipboard back as it was', async () => {
    const { state, selection } = make();
    const before = state.board;
    assert.equal(await selection.paste({ text: 'old copy' }), true);
    assert.deepEqual(state.pasted, ['old copy']);
    assert.equal(state.hidden, 1);
    assert.equal(state.board, before);
  });

  test('what passes through is marked so that nothing keeps it', async () => {
    const { state, selection } = make();
    let types: string[] = [];
    state.onPaste = () => {
      types = state.board[0].map(([type]) => type);
    };
    await selection.paste({ png: Buffer.from('png') });
    assert.ok(types.includes('public.png'));
    assert.ok(types.includes('org.nspasteboard.TransientType'));
  });

  test('then takes the cursor back, only in the same app, and not too far', async () => {
    const { state, selection } = make();
    assert.equal(
      await selection.paste({ text: 'Dear , hi' }, { cursorBack: 5 }),
      true,
    );
    assert.equal(state.lefts, 5);

    const far = make();
    await far.selection.paste({ text: 'x' }, { cursorBack: 501 });
    assert.equal(far.state.lefts, 0);

    // Another app came to the front once it was pasted.
    const moved = make();
    moved.state.onPaste = () => {
      moved.state.front = {
        pid: 99,
        bundleId: 'com.example.other',
        name: 'Other',
      };
    };
    await moved.selection.paste({ text: 'x' }, { cursorBack: 3 });
    assert.equal(moved.state.lefts, 0);

    // A password field took the keys.
    const secure = make();
    secure.state.onPaste = () => {
      secure.state.secure = true;
    };
    await secure.selection.paste({ text: 'x' }, { cursorBack: 3 });
    assert.equal(secure.state.lefts, 0);
  });

  test('something copied meanwhile isn’t undone', async () => {
    const { state, selection, put, text } = make();
    state.onPaste = () => {
      put([[[TEXT, Buffer.from('copied since')]]]);
    };
    assert.equal(await selection.paste({ text: 'x' }), true);
    assert.equal(text(), 'copied since');
  });

  test('not if it isn’t allowed, can’t be, or a password field has the keys', async () => {
    for (const refuse of [
      (made: ReturnType<typeof make>) => {
        made.state.trusted = false;
      },
      (made: ReturnType<typeof make>) => {
        made.state.secure = true;
      },
      (made: ReturnType<typeof make>) => made.without(),
    ]) {
      const made = make();
      refuse(made);
      assert.equal(made.selection.ready(), false);
      assert.equal(await made.selection.paste({ text: 'x' }), false);
      assert.deepEqual(made.state.pasted, []);
      assert.equal(made.state.count, 1);
      assert.equal(made.state.hidden, 0);
    }
  });

  test('never into an app that wasn’t in front', async () => {
    const { state, selection, text } = make();
    state.onHide = () => {
      state.front = { pid: 99, bundleId: 'com.example.other', name: 'Other' };
    };
    assert.equal(await selection.paste({ text: 'x' }), false);
    assert.deepEqual(state.pasted, []);
    assert.deepEqual(state.activated, [10]);
    assert.equal(text(), 'mine');
  });

  test('nor into a password field that takes the keys meanwhile', async () => {
    const { state, selection, text } = make();
    state.onHide = () => {
      state.secure = true;
    };
    assert.equal(await selection.paste({ text: 'x' }), false);
    assert.deepEqual(state.pasted, []);
    assert.equal(text(), 'mine');
  });

  test('too much to put back is left as pasted', async () => {
    const { state, selection, text } = make();
    state.tooBig = true;
    assert.equal(await selection.paste({ text: 'x' }), true);
    assert.equal(text(), 'x');
  });

  test('one at a time', async () => {
    const { state, selection } = make();
    const [first, second] = await Promise.all([
      selection.paste({ text: 'a' }),
      selection.paste({ text: 'b' }),
    ]);
    assert.deepEqual([first, second], [true, false]);
    assert.deepEqual(state.pasted, ['a']);
  });
});

describe('a typed expansion', () => {
  const expansion = {
    kind: 'expand' as const,
    erase: 3,
    content: { text: 'Kind regards', html: '<b>Kind</b> regards' },
    retype: 'space' as const,
    cursorBack: 2,
  };

  test('takes back what was typed, pastes, puts the clipboard back, then types the delimiter', async () => {
    const { state, selection } = make();
    const before = state.board;
    let types: string[] = [];
    state.onPaste = () => {
      types = state.board[0].map(([type]) => type);
    };
    assert.equal(await selection.expand(expansion), true);
    assert.deepEqual(state.keys, [
      'delete',
      'delete',
      'delete',
      'cmd+v',
      'space',
      'left',
      'left',
    ]);
    assert.deepEqual(state.pasted, ['Kind regards']);
    // Formatted for apps that take it, and marked as only passing through.
    assert.ok(types.includes('public.html'));
    assert.ok(types.includes('org.nspasteboard.TransientType'));
    assert.equal(state.board, before);
    // The panel has no part in it.
    assert.equal(state.hidden, 0);
  });

  test('something copied meanwhile isn’t undone', async () => {
    const { state, selection, put, text } = make();
    state.onPaste = () => void put([[[TEXT, Buffer.from('theirs')]]]);
    await selection.expand(expansion);
    assert.equal(text(), 'theirs');
  });

  test('presses nothing without Accessibility, in a password field, or with too much to put back', async () => {
    for (const change of [
      (state: ReturnType<typeof make>['state']) => (state.trusted = false),
      (state: ReturnType<typeof make>['state']) => (state.secure = true),
      (state: ReturnType<typeof make>['state']) => (state.tooBig = true),
    ]) {
      const { state, selection } = make();
      change(state);
      assert.equal(await selection.expand(expansion), false);
      assert.deepEqual(state.keys, []);
    }
  });
});

describe('what is selected', () => {
  test('is asked of the app, and the clipboard left alone', async () => {
    const { state, selection } = make();
    state.selected = 'a word';
    assert.deepEqual(await selection.selectedText(), {
      text: 'a word',
      via: 'ax',
    });
    assert.equal(state.count, 1);
  });

  test('nothing selected is nothing: ⌘C would take a whole line', async () => {
    const { state, selection } = make();
    state.selected = '';
    state.copies = 'the whole line';
    assert.equal(await selection.selectedText(), null);
    assert.equal(state.count, 1);
  });

  test('is copied where the app doesn’t say, and the clipboard put back', async () => {
    const { state, selection, text } = make();
    state.copies = 'a word';
    assert.deepEqual(await selection.selectedText(), {
      text: 'a word',
      via: 'copy',
    });
    assert.equal(text(), 'mine');
    assert.deepEqual(state.held, [true, false]);
  });

  test('an app that doesn’t answer ⌘C gives nothing', async () => {
    const { state, selection, text } = make();
    assert.equal(await selection.selectedText(), null);
    assert.equal(text(), 'mine');
    assert.deepEqual(state.held, [true, false]);
  });

  test('not without Accessibility', async () => {
    const { state, selection } = make();
    state.trusted = false;
    state.selected = 'a word';
    assert.equal(await selection.selectedText(), null);
  });
});
