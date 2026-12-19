// An action in the ⌘K menu that can't be undone, such as Delete Quicklink:
// ↵ on it, the keypad's Enter, or a press by VoiceOver, asks once, in a
// dialog over the panel, in the words of what it does; its button, reached
// by Tab, does it, and Cancel or Esc goes back to the menu with nothing
// done. Main's own second ask is then answered at once, however long the
// person took to answer the dialog. An action that can be undone runs at
// once.
//
// There is no browser here, so the menu is drawn into a small fake page
// with only the parts React and the menu use, its effects run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';

import { Confirm, confirmTime } from 'offlane-core/shared/launcher/confirm';
import { DEFAULT_MOVE_KEYS } from 'offlane-core/shared/launcher/moveKeys';
import type {
  ActionDescriptor,
  RunResult,
  SubAction,
} from 'offlane-core/shared/launcher/types';
import {
  ASKED_NAME_MAX,
  askedName,
  CANT_UNDO,
  doneNote,
  menuAsk,
  runAsked,
} from '../../../shared/launcher/menuAsk';
import { NOTE_MS, noteOf, noteTime } from '../../../shared/launcher/footerNote';
import { hideDelay } from '../../../shared/launcher/laterHide';
import { FakeDocument, FakeElement } from '../fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here, and
// the menu needs no tool: it is drawn with none.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const noTools = new Module(toolsPath);
noTools.filename = toolsPath;
noTools.loaded = true;
noTools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = noTools;

/** A quicklink's actions, as the core lists them for its ⌘K menu. */
const QUICKLINK_ACTIONS: ActionDescriptor[] = [
  { id: 'open', title: 'Open Quicklink', group: 'main', shortcut: '↵' },
  { id: 'edit', title: 'Edit Quicklink', group: 'main', shortcut: '⌘E' },
  {
    id: 'delete',
    title: 'Delete Quicklink',
    group: 'danger',
    destructive: true,
  },
];

let page: FakeDocument;

before(() => {
  page = new FakeDocument();
  const view = {
    document: page,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  };
  page.defaultView = view;
  Object.assign(page, {
    getElementById: (id: string) =>
      page.body.querySelectorAll(`[id="${id}"]`)[0] ?? null,
  });
  Object.assign(FakeElement.prototype, { scrollIntoView() {} });
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

/** The handlers React gave an element. */
function handlers(element: FakeElement | null | undefined) {
  assert.ok(element, 'the element is there');
  const props = Object.entries(element).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1];
  return props as Record<string, ((event: unknown) => void) | undefined>;
}

/** A key pressed, as React hands it to a handler. */
const press = (key: string, more: Record<string, unknown> = {}) => ({
  key,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ctrlKey: false,
  repeat: false,
  nativeEvent: { isComposing: false },
  preventDefault() {},
  stopPropagation() {},
  ...more,
});

/** Draws the ⌘K menu for "example.com", asking as the launcher asks. */
async function shown() {
  const { createRoot } = await import('react-dom/client');
  const { ActionPanel } =
    require('../../../renderer/launcher/ActionPanel') as typeof import('../../../renderer/launcher/ActionPanel');
  const runs: { action: SubAction; asked: boolean | undefined }[] = [];
  let closed = 0;
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () =>
    root.render(
      createElement(ActionPanel, {
        title: 'example.com',
        moveKeys: DEFAULT_MOVE_KEYS,
        actions: QUICKLINK_ACTIONS,
        confirming: null,
        ask: (action) => menuAsk(action, 'example.com'),
        onRun: (action, asked) => runs.push({ action, asked }),
        onClose: () => {
          closed += 1;
        },
      }),
    ),
  );
  const field = () => box.querySelector('input');
  const dialog = () => box.querySelector('[role="alertdialog"]');
  const button = (name: string) =>
    dialog()
      ?.querySelectorAll('button')
      .find((one) => one.textContent === name);
  const row = (name: string) =>
    box
      .querySelectorAll('[role="menuitem"]')
      .find((one) => one.textContent.includes(name));
  return {
    runs,
    closed: () => closed,
    field,
    dialog,
    button,
    /** A key pressed in the menu's filter field. */
    key: async (key: string, more?: Record<string, unknown>) =>
      act(async () => handlers(field()).onKeyDown?.(press(key, more))),
    /** A key pressed in the dialog, where the focus is. */
    dialogKey: async (key: string, more?: Record<string, unknown>) =>
      act(async () => handlers(dialog()).onKeyDown?.(press(key, more))),
    /** The focused button pressed, as ↵ or Space presses a button. */
    pressFocused: async () => {
      const focused = page.activeElement;
      assert.equal(focused.tagName, 'BUTTON');
      await act(async () => handlers(focused).onClick?.({ detail: 0 }));
    },
    /** A row pressed as VoiceOver presses it, without the pointer. */
    axPress: async (name: string) =>
      act(async () => handlers(row(name)).onClick?.({ detail: 0 })),
    done: async () => {
      await act(async () => root.unmount());
      box.parentNode?.removeChild(box);
    },
  };
}

describe('Delete Quicklink in the ⌘K menu', () => {
  test('↵ on it asks once, in the panel, and Delete reached by Tab deletes', async () => {
    const menu = await shown();
    await menu.key('ArrowDown');
    await menu.key('ArrowDown');
    await menu.key('Enter');
    // Asked, not done.
    assert.equal(menu.runs.length, 0);
    const dialog = menu.dialog();
    assert.ok(dialog, 'the question is shown');
    const question = page.body
      .querySelectorAll('p')
      .find(
        (one) =>
          one.getAttribute('id') === dialog.getAttribute('aria-labelledby'),
      );
    assert.equal(question?.textContent, 'Delete “example.com”?');
    // And under it, read as its description, that it is for good.
    const detail = page.body
      .querySelectorAll('p')
      .find(
        (one) =>
          one.getAttribute('id') === dialog.getAttribute('aria-describedby'),
      );
    assert.equal(detail?.textContent, 'This can’t be undone.');
    // Cancel has the keys first, so ↵ pressed out of habit does nothing.
    assert.equal(page.activeElement, menu.button('Cancel'));
    await menu.dialogKey('Tab');
    assert.equal(page.activeElement, menu.button('Delete'));
    await menu.pressFocused();
    assert.equal(menu.dialog(), null);
    // The keys are back in the menu, where it stays open.
    assert.equal(page.activeElement, menu.field());
    assert.equal(menu.runs.length, 1);
    assert.equal(menu.runs[0].action.id, 'delete');
    assert.equal(menu.runs[0].asked, true);
    assert.equal(menu.closed(), 0);
    await menu.done();
  });

  test('the keypad’s Enter asks the same, found by typing', async () => {
    const menu = await shown();
    await act(async () =>
      handlers(menu.field()).onChange?.({ target: { value: 'del' } }),
    );
    await menu.key('Enter', { code: 'NumpadEnter' });
    assert.ok(menu.dialog());
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('pressed by VoiceOver, it asks too', async () => {
    const menu = await shown();
    await menu.axPress('Delete Quicklink');
    assert.ok(menu.dialog());
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('Cancel, or Esc, goes back to the menu with nothing done', async () => {
    const menu = await shown();
    await menu.key('ArrowDown');
    await menu.key('ArrowDown');
    await menu.key('Enter');
    await menu.pressFocused();
    assert.equal(menu.dialog(), null);
    assert.equal(page.activeElement, menu.field());
    await menu.key('Enter');
    await menu.dialogKey('Escape');
    assert.equal(menu.dialog(), null);
    assert.equal(page.activeElement, menu.field());
    // The menu itself is still open, and nothing was run.
    assert.equal(menu.closed(), 0);
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('↵ held down asks once, and its repeats don’t answer', async () => {
    const menu = await shown();
    await menu.key('ArrowDown');
    await menu.key('ArrowDown');
    await menu.key('Enter', { repeat: true });
    assert.equal(menu.dialog(), null);
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('↵ held down from the menu answers neither button', async () => {
    const menu = await shown();
    await menu.key('ArrowDown');
    await menu.key('ArrowDown');
    await menu.key('Enter');
    let kept = false;
    await menu.dialogKey('Enter', {
      repeat: true,
      preventDefault: () => {
        kept = true;
      },
    });
    // Its button isn't pressed by it: the question stands.
    assert.equal(kept, true);
    assert.ok(menu.dialog());
    assert.equal(menu.runs.length, 0);
    await menu.done();
  });

  test('an action that can be undone runs at once, unasked', async () => {
    const menu = await shown();
    await menu.key('ArrowDown');
    await menu.key('Enter');
    assert.equal(menu.dialog(), null);
    assert.equal(menu.runs.length, 1);
    assert.equal(menu.runs[0].action.id, 'edit');
    assert.equal(menu.runs[0].asked, undefined);
    await menu.done();
  });
});

describe('what the ⌘K menu asks', () => {
  const quicklinkDelete = QUICKLINK_ACTIONS[2];

  test('each destructive action asks in the words of what it does', () => {
    assert.deepEqual(menuAsk(quicklinkDelete, 'example.com'), {
      question: 'Delete “example.com”?',
      confirm: 'Delete',
      detail: CANT_UNDO,
      done: 'Deleted “example.com”',
    });
    const asked = (id: string, title = 'Report.pdf') =>
      menuAsk({ id, title: '', destructive: true } as never, title);
    assert.deepEqual(asked('trash'), {
      question: 'Move “Report.pdf” to the Trash?',
      confirm: 'Move to Trash',
    });
    assert.equal(asked('delete-snippet', 'sig')?.question, 'Delete “sig”?');
    assert.equal(asked('delete-pad-page')?.confirm, 'Move to Bin');
    assert.equal(asked('delete-all-clips')?.confirm, 'Delete All');
    assert.equal(asked('delete-all-clips')?.detail, CANT_UNDO);
    // What the Trash or Pad's bin can give back isn't said to be for good.
    assert.equal(asked('trash')?.detail, undefined);
    assert.equal(asked('delete-pad-page')?.detail, undefined);
    assert.deepEqual(asked('force-quit-app', 'Safari'), {
      question: 'Force Quit “Safari”?',
      confirm: 'Force Quit',
    });
    assert.deepEqual(asked('run', 'Restart'), {
      question: 'Restart?',
      confirm: 'Restart',
    });
  });

  test('once deleted, a short note names what went', () => {
    const ask = menuAsk(quicklinkDelete, 'example.com');
    const done = (more: Partial<RunResult> = {}) =>
      doneNote({ kind: 'done', hide: false, ...more } as RunResult, ask);
    // Main says nothing of it, or only that something was deleted.
    for (const toast of [undefined, 'Deleted', 'Quicklink deleted']) {
      const result = done({ toast });
      assert.equal(
        result.kind === 'done' && result.toast,
        'Deleted “example.com”',
        String(toast),
      );
      // It takes reading, so it stays as long as a note that does: never
      // gone in the two seconds of a short one, in the footer or before
      // the panel hides after it.
      assert.ok(result.kind === 'done' && result.slow === true);
      const note = noteOf(result);
      assert.ok(note);
      assert.ok(noteTime(note) >= 4000 && noteTime(note) > NOTE_MS);
      assert.ok(
        (hideDelay({ ...result, thenHide: true }) ?? 0) >= 4000,
        'seen at least four seconds before the panel hides',
      );
    }
    // Main's words are kept where they say more, or nothing was done.
    const kept = (more: Partial<RunResult>) =>
      assert.deepEqual(done(more), { kind: 'done', hide: false, ...more });
    kept({ toast: 'Deleted 3 copies' });
    kept({ toast: 'The quicklink couldn’t be deleted.' });
    kept({ confirm: true });
    kept({ refused: 'Offlane isn’t allowed to.' });
    kept({ hide: true });
    // Nothing asked, or an ask with no note of its own.
    const answer: RunResult = { kind: 'done', hide: false };
    assert.equal(doneNote(answer, null), answer);
    assert.equal(
      doneNote(
        answer,
        menuAsk({ id: 'trash', title: '', destructive: true }, 'a.pdf'),
      ),
      answer,
    );
  });

  test('is what the launcher says once a run asked in the menu answers', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const run = app.slice(
      app.indexOf('const run = ('),
      app.indexOf('const undoLatest = () =>'),
    );
    assert.match(run, /asked\s*\?\s*menuAsk\(/);
    assert.match(run, /const result = doneNote\(answer, menuAsked\)/);
  });

  test('one that can be undone asks nothing', () => {
    assert.equal(menuAsk(QUICKLINK_ACTIONS[1], 'example.com'), null);
  });

  test('a long name, or one over lines, is quoted short and on one line', () => {
    assert.equal(askedName('  two\n lines  '), 'two lines');
    const long = askedName('x'.repeat(500));
    assert.equal(long.length, ASKED_NAME_MAX);
    assert.ok(long.endsWith('…'));
  });

  test('a name is never cut through a character, such as an emoji', () => {
    const cut = askedName(
      `${'a'.repeat(ASKED_NAME_MAX - 2)}😀${'b'.repeat(9)}`,
    );
    assert.ok(cut.isWellFormed(), 'no half of a character is left');
    assert.equal(cut, `${'a'.repeat(ASKED_NAME_MAX - 2)}😀…`);
    // An emoji that fits is kept whole.
    assert.equal(askedName('😀'.repeat(3)), '😀😀😀');
  });
});

describe('main’s second ask, once the menu has asked', () => {
  /** Main's quicklinks, asking twice as it does, on a clock of its own. */
  function quicklinks() {
    let now = 0;
    const confirm = new Confirm(() => now);
    const links = new Set(['example.com', 'qlookalias']);
    const run = async (link: string): Promise<RunResult> => {
      if (!confirm.ask(`delete quicklink:${link}`)) {
        return { kind: 'done', hide: false, confirm: true };
      }
      links.delete(link);
      return { kind: 'done', hide: false, toast: 'Quicklink deleted' };
    };
    return { links, run, wait: (ms: number) => (now += ms) };
  }

  test('is answered at once, and only the one asked about goes', async () => {
    const main = quicklinks();
    let sent = 0;
    const result = await runAsked(() => {
      sent += 1;
      return main.run('example.com');
    });
    assert.equal(sent, 2);
    assert.equal(result.kind === 'done' && result.confirm, undefined);
    assert.deepEqual([...main.links], ['qlookalias']);
  });

  test('however long the dialog waited for its answer', async () => {
    const main = quicklinks();
    // Asked once before, long ago: that ask is past.
    await main.run('example.com');
    main.wait(confirmTime() * 10);
    await runAsked(() => main.run('example.com'));
    assert.deepEqual([...main.links], ['qlookalias']);
  });

  test('a third ask is passed on, not answered', async () => {
    let sent = 0;
    const result = await runAsked(async () => {
      sent += 1;
      return { kind: 'done', hide: false, confirm: true };
    });
    assert.equal(sent, 2);
    assert.equal(result.kind === 'done' && result.confirm, true);
  });
});
