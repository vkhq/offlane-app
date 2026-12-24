// SPDX-License-Identifier: GPL-3.0-or-later
// What is forgotten or deleted for good asks first, over the whole window
// and on a solid ground: Clear History, a recipe, a folder rule, a colour
// scheme of the person's own, Reset Learning. Cancel has the focus in each,
// and nothing goes until the other button is pressed. A copy of a colour
// scheme that is cancelled leaves nothing in the list. Start Over asks in
// the same place where it would lose changes.
//
// There is no browser here, so each is drawn into a small fake page with
// only the parts React and the pages use, its effects run.
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { beforeEach, describe, test } from 'node:test';

import { act, createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

import type { SessionSummary } from 'offlane-core/shared/types';
import { BUILT_IN_SCHEMES } from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  MAX_CUSTOM_SCHEMES,
  type SchemesView,
} from 'offlane-core/shared/launcher/schemeList';
import {
  CLEAR_HISTORY_ASK,
  deleteRecipeAsk,
  deleteRuleAsk,
  removeSchemeAsk,
  RESET_LEARNING_ASK,
} from '../../renderer/components/askWords';
import { startOverWords } from '../../renderer/components/tabWork';
import type { PageRuleView } from '../../shared/rules/ipc';
import { FakeDocument, FakeElement, type FakeNode } from './fakePage';

const require = createRequire(import.meta.filename);

/** Stands `exports` in for a module that can't be loaded here. */
function stand(name: string, exports: unknown) {
  const path = require.resolve(name);
  const module = new Module(path);
  module.filename = path;
  module.loaded = true;
  module.exports = exports;
  require.cache[path] = module;
}

// The tools' list is gathered by the page's bundler, which isn't here:
// History's rows need one tool's name and icon.
stand('../../renderer/tools', {
  tools: [
    { id: 'video-to-gif', name: 'Video to GIF', group: 'video', icon: 'i' },
  ],
});
// Neither is part of what is asked, and both draw the tools.
stand('../../renderer/components/ActionsFor', { ActionsFor: () => null });
stand('../../renderer/recipes/SaveAsRecipe', {
  draftOfSession: async () => null,
  SaveAsRecipe: () => null,
  SessionRecipeSheet: () => null,
});

type Key = {
  key: string;
  shiftKey: boolean;
  defaultPrevented: boolean;
  stopped: boolean;
};

let page: FakeDocument;
/** What hears a key on the window before the page does. */
let hearing: ((event: unknown) => void)[];

beforeEach(() => {
  page = new FakeDocument();
  hearing = [];
  const view = {
    document: page,
    usage: {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener(type: string, fn: () => void, capture?: unknown) {
      if (type === 'keydown' && capture === true) hearing.push(fn);
    },
    removeEventListener(_type: string, fn: () => void) {
      hearing = hearing.filter((one) => one !== fn);
    },
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

/** Presses a key, as the window hears it first. */
async function press(key: string, shiftKey = false): Promise<Key> {
  const event = {
    key,
    shiftKey,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    stopped: false,
    preventDefault: () => void (event.defaultPrevented = true),
    stopPropagation: () => void (event.stopped = true),
  };
  await act(async () => {
    for (const hear of hearing) hear(event);
  });
  return event;
}

const wait = () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 5)));

/** Draws `element` in a box of the page's. */
async function drawn(element: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const box = page.createElement('div');
  page.body.appendChild(box);
  const root = createRoot(box as never);
  await act(async () => root.render(element));
  await wait();
  return {
    box,
    again: async (next: ReactNode) => act(async () => root.render(next)),
    done: async () => act(async () => root.unmount()),
  };
}

const buttons = (under: FakeNode) =>
  (under as FakeElement).querySelectorAll('button');

/** The button under `node` that says `text`. */
function button(under: FakeNode, text: string): FakeElement {
  const found = buttons(under).find((one) => one.textContent === text);
  assert.ok(found, `there is a button that says ${text}`);
  return found;
}

/** Presses the button that says `text`, which takes the focus. */
async function click(under: FakeNode, text: string) {
  const pressed = button(under, text);
  pressed.focus();
  const props = Object.entries(pressed).find(([name]) =>
    name.startsWith('__reactProps$'),
  )?.[1] as { onClick: (event: unknown) => void };
  await act(async () => props.onClick({}));
  await wait();
}

/** The question being asked, if one is. */
const question = () => page.body.querySelector('[role="alertdialog"]');

/** The question is on the page's body, not in what scrolls, fades or is
 *  scaled. Compared here, as a failure that printed the page would take all
 *  the memory there is. */
const onBody = (shown: FakeElement) =>
  assert.ok(
    shown.parentNode?.parentNode === page.body,
    'it is over the whole window',
  );

/** The question is `ask`, over the whole window, with Cancel in focus. */
function asks(ask: { title: string; body: string; confirm: string }) {
  const shown = question();
  assert.ok(shown, 'it asks');
  assert.equal(
    shown.querySelector('[id="stop-runs-title"]')?.textContent,
    ask.title,
  );
  assert.equal(shown.querySelector('p')?.textContent, ask.body);
  onBody(shown);
  const classes = (shown.getAttribute('class') ?? '').split(' ');
  assert.ok(classes.includes('bg-canvas'), 'its ground is solid');
  assert.equal(page.activeElement.textContent, 'Cancel');
  assert.equal(button(shown, ask.confirm).textContent, ask.confirm);
  return shown;
}

describe('a question over the whole window', () => {
  const words = { title: 'Go?', body: 'It goes.', confirm: 'Go' };
  const ask = async (onCancel: () => void) => {
    const { AskOver } =
      await import('../../renderer/components/StopRunsDialog');
    return createElement(AskOver, {
      ...words,
      keep: 'Cancel',
      focus: 'keep',
      onConfirm: () => {},
      onCancel,
    });
  };

  test('holds Tab, and lets nothing behind it hear it', async () => {
    const shown = await drawn(await ask(() => {}));
    const asked = asks(words);
    button(asked, 'Go').focus();
    const past = await press('Tab');
    assert.equal(page.activeElement.textContent, 'Cancel');
    assert.equal(past.stopped && past.defaultPrevented, true);
    await press('Tab', true);
    assert.equal(page.activeElement.textContent, 'Go');
    // Back to Cancel is the page's own to do, and still stays here.
    const inside = await press('Tab', true);
    assert.deepEqual([inside.stopped, inside.defaultPrevented], [true, false]);
    await shown.done();
  });

  test('keeps the focus where it is when drawn again', async () => {
    const shown = await drawn(await ask(() => {}));
    button(asks(words), 'Go').focus();
    let cancelled = 0;
    await shown.again(await ask(() => void (cancelled += 1)));
    assert.equal(page.activeElement.textContent, 'Go');
    // Escape is still the newest Cancel.
    assert.equal((await press('Escape')).stopped, true);
    assert.equal(cancelled, 1);
    await shown.done();
  });

  test('gives the focus back to what had it', async () => {
    const before = page.createElement('button');
    page.body.appendChild(before);
    before.focus();
    const shown = await drawn(await ask(() => {}));
    assert.notEqual(page.activeElement, before);
    await shown.done();
    assert.equal(page.activeElement, before);
  });
});

describe('History', () => {
  const session: SessionSummary = {
    id: 'one',
    toolId: 'video-to-gif',
    title: 'clip.mov',
    summary: '',
    meta: { jobs: { run: 'done' } },
    createdAt: 0,
    updatedAt: 0,
  };

  async function history() {
    const cleared: string[] = [];
    Object.assign(globalThis.window, {
      sessions: {
        list: async () => [session],
        clear: async () => void cleared.push('all'),
        remove: async (id: string) => void cleared.push(id),
        onChanged: () => () => {},
      },
      downloader: {
        onJobUpdated: () => () => {},
        onJobRemoved: () => () => {},
        listJobs: async () => [],
      },
    });
    Object.assign(globalThis, {
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    });
    const { HistoryPage } =
      await import('../../renderer/components/HistoryPage');
    const shown = await drawn(
      createElement(MemoryRouter, null, createElement(HistoryPage)),
    );
    return { ...shown, cleared };
  }

  test('asks before it is cleared', async () => {
    const { box, cleared, done } = await history();
    await click(box, 'Clear History…');
    const asked = asks(CLEAR_HISTORY_ASK);
    assert.equal(
      asked.querySelector('[id="stop-runs-title"]')?.textContent,
      'Clear History?',
    );
    assert.equal(
      asked.querySelector('p')?.textContent,
      'Your files stay where they are. This can’t be undone.',
    );
    await click(asked, 'Cancel');
    assert.equal(question(), null);
    assert.deepEqual(cleared, []);

    await click(box, 'Clear History…');
    await click(question()!, 'Clear History');
    assert.equal(question(), null);
    assert.deepEqual(cleared, ['all']);
    await done();
  });

  test('a row has the focus ring its buttons have', async () => {
    const { box, done } = await history();
    // The browser's own, which none of them turns off.
    const row = buttons(box).filter((one) => /clip\.mov/.test(one.textContent));
    assert.equal(row.length, 1);
    const small = buttons(box).filter((one) => one.getAttribute('aria-label'));
    for (const one of [...row, ...small]) {
      assert.doesNotMatch(one.getAttribute('class') ?? '', /outline|ring-/);
    }
    await done();
  });

  test('a row’s buttons can be reached by Tab, and show in it', async () => {
    const { box, done } = await history();
    const small = buttons(box).filter((one) => one.getAttribute('aria-label'));
    assert.deepEqual(
      small.map((one) => one.getAttribute('aria-label')),
      ['Save clip.mov as a Recipe', 'Remove clip.mov from History'],
    );
    for (const one of small) {
      const classes = (one.getAttribute('class') ?? '').split(' ');
      // Tab passes over what is hidden.
      assert.ok(!classes.includes('invisible') && !classes.includes('hidden'));
      assert.ok(classes.includes('group-focus-within:opacity-100'));
    }
    await done();
  });
});

describe('a recipe', () => {
  test('asks before it is deleted', async () => {
    const { RecipesPage } = await import('../../renderer/recipes/RecipesPage');
    const removed: string[] = [];
    Object.assign(globalThis.window, {
      recipes: {
        list: async () => ({
          recipes: [{ id: 'one', name: 'Small GIF', tools: [], used: 0 }],
        }),
        finder: async () => ({ ids: [] }),
        onRun: () => () => {},
        remove: async (id: string) => void removed.push(id),
      },
    });
    const { box, done } = await drawn(
      createElement(
        MemoryRouter,
        null,
        createElement(RecipesPage, {
          tools: {} as never,
          look: () => ({ name: '', icon: () => null }) as never,
          choices: [],
          Bar: () => null,
        }),
      ),
    );
    await click(box, 'Delete');
    await click(asks(deleteRecipeAsk('Small GIF')), 'Cancel');
    assert.deepEqual([question(), removed.length], [null, 0]);
    await click(box, 'Delete');
    await click(question()!, 'Delete');
    assert.deepEqual([question(), removed], [null, ['one']]);
    await done();
  });
});

describe('Start Over', () => {
  test('asks over the whole window where changes would be lost', async () => {
    Object.assign(globalThis, {
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
    });
    Object.assign(globalThis.window, {
      app: { setCanvasShown() {} },
      setTimeout,
      clearTimeout,
      tools: {
        connected: async () => [],
        list: async () => [],
        onJob: () => () => {},
        onJobRemoved: () => () => {},
      },
      sessions: {
        save: async () => {},
        list: async () => [],
        preview: async () => ({ thumbnail: null, duration: null }),
        onChanged: () => () => {},
      },
    });
    const { standardTool } =
      await import('../../renderer/toolkit/standardTool');
    const { dropVideos } = await import('../../renderer/toolkit/inputs');
    const { seedTab } = await import('../../renderer/tabState');
    const { FreshPage } = await import('../../renderer/freshPage');
    // It takes the focus to the new page's first control, by this.
    Object.assign(page, { querySelector: () => null });
    const Page = standardTool({
      input: dropVideos(),
      options: {},
      action: 'Trim',
      editor: () => null,
    });
    seedTab('', '/start-over', {
      items: [{ kind: 'saved-file', token: 't', name: 'clip.mov', size: 1 }],
      unsaved: 'clip.mov',
    });
    const { box, done } = await drawn(
      createElement(
        MemoryRouter,
        { initialEntries: ['/start-over'] },
        createElement(
          FreshPage,
          null,
          createElement(Page, {
            tool: { id: 'start-over', name: 'Start', description: '' } as never,
          }),
        ),
      ),
    );
    await click(box, 'Start Over');
    const words = startOverWords('clip.mov');
    const asked = question();
    assert.ok(asked, 'it asks');
    assert.equal(asked.querySelector('p')?.textContent, words.body);
    onBody(asked);
    await click(asked, words.keep);
    assert.equal(question(), null);
    assert.match(box.textContent, /clip\.mov/);
    await click(box, 'Start Over');
    await click(question()!, words.confirm);
    assert.equal(question(), null);
    assert.doesNotMatch(box.textContent, /clip\.mov/);
    await done();
  });
});

describe('a folder rule', () => {
  test('asks before it is deleted', async () => {
    const { DeleteRule } = await import('../../renderer/recipes/FolderRules');
    const removed: string[] = [];
    Object.assign(globalThis.window, {
      rules: { remove: async (id: string) => void removed.push(id) },
    });
    let closed = 0;
    let deleted = 0;
    const shown = await drawn(
      createElement(DeleteRule, {
        view: {
          rule: { id: 'rule', folder: { folder: 'f', label: '~/Films' } },
        } as PageRuleView,
        onClose: () => void (closed += 1),
        onDeleting: () => {},
        onDeleted: () => void (deleted += 1),
        onFailed: () => assert.fail('it is deleted'),
      }),
    );
    const asked = asks(deleteRuleAsk('Films'));
    await click(asked, 'Cancel');
    assert.deepEqual([closed, removed.length], [1, 0]);
    await click(asked, 'Delete');
    assert.deepEqual([closed, removed, deleted], [2, ['rule'], 1]);
    await shown.done();
  });

  /** The Folder Rules tab, with a rule for each of these folders. */
  async function rules(folders: string[]) {
    const { FolderRulesTab } =
      await import('../../renderer/recipes/FolderRules');
    const { blankDraft } = await import('../../shared/rules/editor');
    const { id: _, ...draft } = blankDraft();
    let kept = folders.map((name) => ({
      rule: { ...draft, id: name, folder: { folder: name, label: name } },
      state: 'on',
      running: 0,
      pending: 0,
    }));
    Object.assign(globalThis.window, {
      rules: {
        list: async () => ({ rules: kept, paused: false }),
        log: async () => ({ actions: [], more: false }),
        onChanged: () => () => {},
        remove: async (id: string) => {
          if (id === 'Stuck') throw new Error('It is stuck.');
          kept = kept.filter(({ rule }) => rule.id !== id);
        },
      },
    });
    const { box, done } = await drawn(
      createElement(
        MemoryRouter,
        null,
        createElement(FolderRulesTab, {
          recipes: [],
          editing: null,
          setEditing: () => {},
        }),
      ),
    );
    const remove = async (name: string) => {
      const pressed = buttons(box).find(
        (one) =>
          one.getAttribute('aria-label') === `Delete the Rule for ${name}`,
      );
      assert.ok(pressed);
      pressed.focus();
      const props = Object.entries(pressed).find(([key]) =>
        key.startsWith('__reactProps$'),
      )?.[1] as { onClick: () => void };
      await act(async () => props.onClick());
      await click(question()!, 'Delete');
      return page.activeElement;
    };
    return { remove, done };
  }

  test('once deleted, the focus is on the next, or on New Rule', async () => {
    const { remove, done } = await rules(['Films', 'Music', 'Scans']);
    assert.equal((await remove('Films')).getAttribute('data-row'), 'Music');
    assert.equal((await remove('Scans')).textContent, 'New Rule');
    assert.equal((await remove('Music')).textContent, 'New Rule');
    await done();
  });

  test('one that couldn’t be deleted keeps the focus', async () => {
    const { remove, done } = await rules(['Stuck', 'Music']);
    assert.equal(
      (await remove('Stuck')).getAttribute('aria-label'),
      'Delete the Rule for Stuck',
    );
    await done();
  });
});

describe('Reset Learning', () => {
  test('asks first', async () => {
    const { LauncherLearning } =
      await import('../../renderer/components/LauncherLearning');
    let resets = 0;
    const { box, done } = await drawn(
      createElement(LauncherLearning, {
        note: '',
        onReset: () => void (resets += 1),
      }),
    );
    await click(box, 'Reset…');
    await click(asks(RESET_LEARNING_ASK), 'Cancel');
    assert.deepEqual([question(), resets], [null, 0]);
    await click(box, 'Reset…');
    await click(question()!, 'Reset');
    assert.deepEqual([question(), resets], [null, 1]);
    await done();
  });
});

describe('colour schemes', () => {
  const [first] = BUILT_IN_SCHEMES;
  const { light, dark } = first!;
  const mine = (id: string, name: string) => ({
    id,
    name,
    light,
    dark,
    builtIn: false,
  });

  /** Settings' schemes, with these of the person's own, the last in use
   *  unless said. */
  async function schemes(
    own: ReturnType<typeof mine>[],
    inUse = own.at(-1)?.id,
  ) {
    const calls: string[] = [];
    let view = {
      schemes: [{ ...first!, builtIn: true }, ...own],
      chosen: inUse ?? first!.id,
      appearance: 'dark',
    } as unknown as SchemesView;
    Object.assign(globalThis.window, {
      launcherSchemes: {
        view: async () => view,
        onChanged: () => () => {},
        add: async (body: { name: string }) => {
          calls.push(`add ${body.name}`);
          view = {
            ...view,
            schemes: [...view.schemes, mine('new', body.name)],
          };
          return { id: 'new', view };
        },
        change: async (id: string) => {
          calls.push(`change ${id}`);
          return view;
        },
        remove: async (id: string) => {
          calls.push(`remove ${id}`);
          view = {
            ...view,
            schemes: view.schemes.filter((one) => one.id !== id),
            chosen: first!.id,
          };
          return view;
        },
      },
    });
    const { ColourSchemes } =
      await import('../../renderer/settings/schemes/ColourSchemes');
    const shown = await drawn(createElement(ColourSchemes));
    const listed = () => shown.box.querySelectorAll('[aria-checked]').length;
    return { ...shown, calls, listed };
  }

  test('one of the person’s own asks before it is removed', async () => {
    const { box, calls, done } = await schemes([mine('a', 'Dune')]);
    await click(box, 'Remove…');
    await click(asks(removeSchemeAsk('Dune')), 'Cancel');
    assert.deepEqual(calls, []);
    await click(box, 'Remove…');
    await click(question()!, 'Remove');
    assert.deepEqual(calls, ['remove a']);
    assert.match(box.textContent, /Removed “Dune”\./);
    await done();
  });

  test('Cancel on a new copy leaves nothing of it; Save adds it', async () => {
    const { box, calls, listed, done } = await schemes([]);
    const before = listed();
    await click(box, 'Duplicate and Edit');
    await click(box, 'Cancel');
    assert.equal(listed(), before);
    assert.deepEqual(calls, []);
    await click(box, 'Duplicate and Edit');
    await click(box, 'Save');
    assert.deepEqual(calls, [`add ${first!.name} Copy`]);
    assert.ok(box.textContent.includes(`${first!.name} Copy`));
    await done();
  });

  test('Cancel on one that was there leaves it as it was', async () => {
    const { box, calls, listed, done } = await schemes([mine('a', 'Dune')]);
    const before = listed();
    await click(box, 'Edit');
    await click(box, 'Cancel');
    assert.equal(listed(), before);
    assert.deepEqual(calls, []);
    await click(box, 'Edit');
    await click(box, 'Save');
    assert.deepEqual(calls, ['change a']);
    await done();
  });

  /** The scheme whose row has the focus. */
  const focused = () => page.activeElement.getAttribute('data-row');

  test('once removed, the focus is on the next, or on the button for a new one', async () => {
    // The one in use is the last here; there is none after it.
    const { box, done } = await schemes([mine('a', 'Dune')]);
    await click(box, 'Remove…');
    await click(question()!, 'Remove');
    assert.equal(page.activeElement.textContent, 'Duplicate and Edit');
    await done();

    const two = await schemes([mine('b', 'Moss'), mine('a', 'Dune')], 'b');
    await click(two.box, 'Remove…');
    await click(question()!, 'Remove');
    assert.equal(focused(), 'a');
    await two.done();
  });

  test('Save and Cancel in the editor leave the focus on its scheme', async () => {
    const { box, done } = await schemes([mine('a', 'Dune')]);
    await click(box, 'Edit');
    await click(box, 'Cancel');
    assert.equal(focused(), 'a');
    await click(box, 'Edit');
    await click(box, 'Save');
    assert.equal(focused(), 'a');
    // A copy: what it was made of, or itself once it is kept.
    await click(box, 'Duplicate and Edit');
    await click(box, 'Cancel');
    assert.equal(focused(), 'a');
    await click(box, 'Duplicate and Edit');
    await click(box, 'Save');
    assert.equal(focused(), 'new');
    await done();
  });

  test('with as many as are kept, says so before anything is changed', async () => {
    const own = Array.from({ length: MAX_CUSTOM_SCHEMES }, (_, at) =>
      mine(`own-${at}`, `Own ${at}`),
    );
    const { box, done } = await schemes(own);
    await click(box, 'Duplicate and Edit');
    assert.match(box.textContent, /up to 50 colour schemes of your own/);
    button(box, 'Remove…');
    await done();
  });
});
