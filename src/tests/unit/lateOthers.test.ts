// SPDX-License-Identifier: GPL-3.0-or-later
// What a page other than a tool's own run asked for, answered once its tab
// was left: a recording saved, a recipe kept, and a next step's run.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, describe, test } from 'node:test';

import { act } from 'react';
import { catalog } from 'offlane-core/shared';

import { addStep, blankRecipe } from '../../shared/recipes/editor';
import { recipeToolsOf } from '../../shared/recipes/tools';
import {
  type ToolPageHere,
  answers,
  buttons,
  fire,
  loadFilm,
  open,
  press,
  settle,
  tabState,
  toolPages,
  view,
} from './toolPages';
import { FakeElement } from './fakeEventPage';

const require = createRequire(import.meta.filename);
Object.assign(require('../../renderer/tools') as object, {
  tools: toolPages.map(({ tool }) => ({ ...tool, icon: () => null })),
  toolGroups: [],
  configOf: async ({ id }: { id: string }) =>
    toolPages.find(({ tool }) => tool.id === id)?.config ?? null,
});
const { RecipesPage } =
  require('../../renderer/recipes/RecipesPage') as typeof import('../../renderer/recipes/RecipesPage');
const { WandSparkles } =
  require('../../renderer/components/icons') as typeof import('../../renderer/components/icons');

// React reads a list's choices from the list itself, as a page allows.
Object.defineProperty(FakeElement.prototype, 'options', {
  get(this: FakeElement) {
    return this.querySelectorAll('option');
  },
});

let tabs = 0;
let answer: (value: unknown) => Promise<void>;
/** Has main wait with its answer to `name`. */
function waits(name: string) {
  answers[name] = () =>
    new Promise((resolve) => {
      answer = async (value) => {
        await act(async () => resolve(value));
        await settle();
      };
    });
}
afterEach(() => {
  for (const name of Object.keys(answers)) delete answers[name];
});

describe('a recording saved while its tab isn’t showing', () => {
  const recorder = toolPages.find(({ tool }) => tool.id === 'record-audio')!;
  const saved = {
    kind: 'saved-file',
    token: 'take',
    name: 'Recording.wav',
    size: 10,
    type: 'audio/wav',
  };
  /** Has the page save a recording, and leaves it to be answered. */
  async function saving() {
    const id = `take-${++tabs}`;
    answers.leftover = async () => ({ id: 'take', when: 1 });
    waits('finish');
    const shown = await open(recorder, id);
    await press(buttons(shown.box, 'Keep')[0]!);
    assert.match(shown.box.textContent, /Saving…/);
    return { id, shown };
  }

  test('is there when it is come back to', async () => {
    const { id, shown } = await saving();
    await shown.leave();
    await answer(saved);
    const back = await open(recorder, id);
    assert.equal(buttons(back.box, 'Record Again').length, 1);
    assert.ok(back.box.querySelector('[data-run-button]'));
    await back.close();
  });

  test('shows as being saved until then', async () => {
    const { id, shown } = await saving();
    await shown.leave();
    const back = await open(recorder, id);
    assert.match(back.box.textContent, /Saving…/);
    await answer(saved);
    assert.equal(buttons(back.box, 'Record Again').length, 1);
    await back.close();
  });

  test('says why it couldn’t be saved', async () => {
    const { id, shown } = await saving();
    await shown.leave();
    await answer(Promise.reject(new Error('The disk is full.')));
    const back = await open(recorder, id);
    assert.match(back.box.textContent, /The disk is full/);
    await back.close();
  });
});

describe('a recipe kept while its tab isn’t showing', () => {
  const tools = recipeToolsOf(catalog);
  const page = {
    tool: { id: 'recipes', group: 'none' },
    Page: () =>
      (RecipesPage as unknown as (props: object) => React.ReactNode)({
        tools,
        look: () => ({ name: 'A tool', icon: WandSparkles }),
        choices: [],
        Bar: () => null,
      }),
  } as unknown as ToolPageHere;
  const recipe = addStep(blankRecipe('Small'), tools, 'compress-video');
  const editing = (shown: { read: (key: string) => unknown }) =>
    shown.read('editing') as {
      recipe: { id: string; name: string };
      kept: { id: string } | null;
    } | null;

  /** Has the page keep a new recipe, and leaves it to be answered. */
  async function saving() {
    const id = `recipe-${++tabs}`;
    waits('save');
    const shown = await open(page, id, {
      editing: { at: 'one', recipe, kept: null },
    });
    await fire(shown.box.querySelector('form')!, 'submit');
    return { id, shown };
  }
  const kept = { ok: true, recipe: { ...recipe, id: 'kept' } };

  test('is the kept one when it is come back to', async () => {
    const { id, shown } = await saving();
    await shown.leave();
    await answer(kept);
    const back = await open(page, id);
    assert.equal(editing(back)!.kept!.id, 'kept');
    assert.equal(editing(back)!.recipe.id, 'kept');
    await back.close();
  });

  test('can’t be kept twice by coming back', async () => {
    const { id, shown } = await saving();
    await shown.leave();
    const back = await open(page, id);
    assert.equal(buttons(back.box, 'Save Recipe').length, 0);
    assert.equal(buttons(back.box, 'Saving…').length, 1);
    await answer(kept);
    await back.close();
  });

  test('keeps what was changed since, unsaved', async () => {
    const { shown } = await saving();
    const now = editing(shown)!;
    await act(async () =>
      shown.write('editing', {
        ...now,
        recipe: { ...now.recipe, name: 'Smaller' },
      }),
    );
    await answer(kept);
    assert.equal(editing(shown)!.recipe.name, 'Smaller');
    assert.equal(editing(shown)!.recipe.id, 'kept');
    assert.equal(editing(shown)!.kept!.id, 'kept');
    await shown.close();
  });

  /** Tries the kept recipe on a file, leaving its start to be answered. */
  async function trying() {
    const id = `try-${++tabs}`;
    waits('run');
    const shown = await open(page, id, {
      editing: { at: 'one', recipe: kept.recipe, kept: kept.recipe },
    });
    await choose(shown);
    return { id, shown, started: answer };
  }
  async function choose(shown: Awaited<ReturnType<typeof open>>) {
    const field = shown.box
      .querySelectorAll('input')
      .find((one) => one.getAttribute('type') === 'file')!;
    Object.assign(field, { files: [new File(['x'], 'a.mp4')] });
    await fire(field, 'change');
    await press(buttons(shown.box, /^Try on/)[0]!);
  }
  const runOf = (state: string, id = 'first') => ({
    id,
    name: 'Small',
    state,
    progress: 5,
    step: 1,
    steps: 1,
    files: 1,
    results: [],
    failed: [],
    // oxlint-disable-next-line unicorn/no-thenable
    then: [],
  });
  const stateOf = (shown: { read: (key: string) => unknown }) =>
    (shown.read('view:run') as { state: string } | null)?.state ?? null;

  test('a try started while its tab isn’t showing is followed from there', async () => {
    const { id, shown, started } = await trying();
    await shown.leave();
    await started(runOf('running'));
    answers.runs = async () => ({ runs: [runOf('done')] });
    const back = await open(page, id);
    assert.equal(stateOf(back), 'done');
    await back.close();
  });

  test('one that ended before its start was answered isn’t left running', async () => {
    const { id, shown, started } = await trying();
    await shown.leave();
    answers.runs = async () => ({ runs: [runOf('done')] });
    const back = await open(page, id);
    await started(runOf('running'));
    assert.equal(stateOf(back), 'done');
    await back.close();
  });

  test('one the core no longer has isn’t left running', async () => {
    const { id, shown, started } = await trying();
    await started(runOf('running'));
    assert.equal(stateOf(shown), 'running');
    await shown.leave();
    answers.runs = async () => ({ runs: [] });
    const back = await open(page, id);
    assert.equal(stateOf(back), null);
    await back.close();
  });

  test('undoing one leaves another tried since', async () => {
    const { shown, started } = await trying();
    // oxlint-disable-next-line unicorn/no-thenable
    await started({ ...runOf('done'), results: ['a small.mp4'] });
    waits('undoRun');
    await press(buttons(shown.box, 'Undo')[0]!);
    const undone = answer;
    waits('run');
    await choose(shown);
    await answer(runOf('running', 'second'));
    await undone({ undone: 1, kept: 0, trashed: 1, failed: 0, items: [] });
    assert.equal((shown.read('view:run') as { id: string }).id, 'second');
    await shown.close();
  });

  test('never takes the place of another opened since', async () => {
    const { shown } = await saving();
    const other = { at: 'two', recipe: blankRecipe('Other'), kept: null };
    await act(async () => shown.write('editing', other));
    await answer(kept);
    assert.equal(editing(shown), other);
    await shown.close();
  });
});

test('a next step’s run answered while its tab isn’t showing is its own', async () => {
  const one = toolPages.find(({ tool }) => tool.id === 'compress-video')!;
  const id = `step-${++tabs}`;
  answers.list = async () => [
    {
      id: 'first',
      toolId: 'compress-video',
      input: 'film.mp4',
      status: 'done',
      progress: 100,
      outputs: ['film small.mp4'],
      createdAt: 1,
    },
  ];
  waits('run');
  const step = {
    id: 'next',
    parent: null,
    toolId: 'mute-video',
    inputs: [
      {
        source: 'tool',
        jobId: 'first',
        index: 0,
        name: 'a.mp4',
        kind: 'video',
      },
    ],
    values: {},
    jobIds: [],
  };
  const shown = await open(one, id, {
    items: [
      { kind: 'saved-file', token: 'a', name: 'film.mp4', size: 1, type: '' },
    ],
    jobs: ['first'],
    steps: [step],
  });
  await press(buttons(shown.box, 'Mute Video')[0]!);
  await shown.leave();
  await answer([
    {
      id: 'second',
      toolId: 'mute-video',
      input: 'a.mp4',
      status: 'running',
      progress: 1,
      outputs: [],
      createdAt: 2,
    },
  ]);
  const steps = tabState.readTabValue(id, '/compress-video', 'steps') as {
    jobIds: string[];
  }[];
  assert.deepEqual(steps[0]!.jobIds, ['second']);
  await shown.close();
});

test('a recording the library kept after the page came back is listed', async () => {
  const { RecordingsPage } =
    require('../../renderer/recordings/RecordingsPage') as typeof import('../../renderer/recordings/RecordingsPage');
  const page = {
    tool: { id: 'recordings', group: 'none' },
    Page: () => (RecordingsPage as unknown as () => React.ReactNode)(),
  } as unknown as ToolPageHere;
  const made = {
    id: 'new',
    name: 'New take',
    title: 'New take',
    seconds: 3,
    bytes: 5,
    createdAt: 1,
  };
  let listed: unknown[] = [];
  answers.list = async () => ({
    ready: true,
    recordings: listed,
    total: listed.length,
    next: null,
  });
  answers.state = async () => ({ folder: 'Takes', microphone: null });
  answers.leftover = async () => ({ id: 'take', when: 1 });
  waits('keep');
  const shown = await open(page, 'library');
  await press(buttons(shown.box, 'Keep')[0]!);
  await shown.leave();
  const back = await open(page, 'library');
  assert.match(back.box.textContent, /0 Recordings/);
  listed = [made];
  await answer({ kept: true, recording: made });
  assert.match(back.box.textContent, /1 Recording/);
  await back.close();
});

describe('Cut by Words, come back to while it hears', () => {
  const one = toolPages.find(({ tool }) => tool.id === 'cut-by-words')!;
  const loaded = (shown: { read: (key: string) => unknown }) =>
    (shown.read('view:cut-words') as { loaded: { kind: string } }).loaded.kind;
  const heard: ((error: Error) => void)[] = [];
  const before = view.cutWords;
  afterEach(() => {
    view.cutWords = before;
    heard.length = 0;
  });
  async function hearing() {
    const id = `words-${++tabs}`;
    view.cutWords = {
      words: (_media: unknown, _file: unknown, hear: boolean) =>
        hear
          ? new Promise((_, fail) => heard.push(fail))
          : Promise.resolve(null),
      stop: async () => {},
    };
    const items = [
      { kind: 'saved-file', token: 'a', name: 'film.mp4', size: 1, type: '' },
    ];
    const shown = await open(one, id, { items });
    await loadFilm(shown.box, 10);
    await press(buttons(shown.box, /Hear the Words/)[0]!);
    await shown.leave();
    const back = await open(one, id);
    await loadFilm(back.box, 10);
    assert.equal(loaded(back), 'hearing');
    return back;
  }
  const fails = (at: number) =>
    act(async () => heard[at]!(new Error('The hearing was stopped.')));

  test('Cancel offers it again, without an error', async () => {
    const back = await hearing();
    await press(buttons(back.box, 'Cancel')[0]!);
    await fails(0);
    assert.equal(loaded(back), 'none');
    await back.close();
  });

  test('one cancelled says nothing of the next', async () => {
    const back = await hearing();
    await press(buttons(back.box, 'Cancel')[0]!);
    await press(buttons(back.box, /Hear the Words/)[0]!);
    await fails(0);
    assert.equal(loaded(back), 'hearing');
    await fails(1);
    assert.equal(loaded(back), 'failed');
    await back.close();
  });
});
