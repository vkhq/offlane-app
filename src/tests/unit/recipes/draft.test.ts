// Save as Recipe: which steps of a page's work are taken (the line down to
// the newest step that ran, never one removed or never run), what each
// keeps of the settings it ran with (never a password, never a time in one
// file, which is asked for each time instead), which are left out and why,
// and a session History kept read as untrusted.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import {
  recipeDraft,
  suggestedName,
  type Work,
  workFromState,
  workLine,
} from '../../../shared/recipes/draft';
import { perFileKeys, recipeToolsOf } from '../../../shared/recipes/tools';
import { andList, stepAsks, stepWords } from '../../../shared/recipes/words';

const tools = recipeToolsOf(catalog);

const work = (patch: Partial<Work> = {}): Work => ({
  toolId: 'resize-images',
  values: { width: '1280 px' },
  ran: true,
  steps: [],
  ...patch,
});

const step = (
  id: string,
  toolId: string,
  parent: string | null,
  ran = true,
  values: Record<string, string | number | boolean> = {},
) => ({ id, parent, toolId, values, ran });

describe('the line a recipe is made from', () => {
  test('nothing, before the page’s own tool has run', () => {
    assert.deepEqual(workLine(work({ ran: false })), []);
  });

  test('the page’s tool alone, with no step run below it', () => {
    assert.deepEqual(
      workLine(
        work({ steps: [step('a', 'compress-images', null, false)] }),
      ).map((one) => one.toolId),
      ['resize-images'],
    );
  });

  test('down to the newest step that ran, through its parents', () => {
    const line = workLine(
      work({
        steps: [
          step('a', 'compress-images', null),
          step('b', 'remove-metadata', 'a'),
          // Added, never run: it made nothing to save.
          step('c', 'convert-images', 'b', false),
        ],
      }),
    );
    assert.deepEqual(
      line.map((one) => one.toolId),
      ['resize-images', 'compress-images', 'remove-metadata'],
    );
  });

  test('of two branches, the one run last; one removed is gone', () => {
    // "a" was tried, then "b" from the same results; "x" was removed, so
    // the page no longer has it at all.
    const line = workLine(
      work({
        steps: [
          step('a', 'convert-images', null),
          step('b', 'compress-images', null, true, { quality: 60 }),
        ],
      }),
    );
    assert.deepEqual(
      line.map((one) => one.toolId),
      ['resize-images', 'compress-images'],
    );
    assert.deepEqual(line[1].values, { quality: 60 });
  });

  test('a step run again keeps the settings it has now', () => {
    const line = workLine(
      work({
        steps: [step('a', 'compress-images', null, true, { quality: 40 })],
      }),
    );
    assert.deepEqual(line[1].values, { quality: 40 });
  });

  test('a line that can’t be followed back is the page’s tool alone', () => {
    assert.deepEqual(
      workLine(work({ steps: [step('b', 'compress-images', 'gone')] })).map(
        (one) => one.toolId,
      ),
      ['resize-images'],
    );
    // Parents that point in a ring never loop.
    assert.deepEqual(
      workLine(
        work({
          steps: [
            step('a', 'compress-images', 'b'),
            step('b', 'remove-metadata', 'a'),
          ],
        }),
      ).map((one) => one.toolId),
      ['resize-images'],
    );
  });
});

describe('the draft of a line', () => {
  test('keeps each step’s own settings, not its defaults', () => {
    const draft = recipeDraft(
      [
        { toolId: 'resize-images', values: { width: '1280 px', height: '' } },
        {
          toolId: 'compress-images',
          values: { quality: 80, fit: '25 MB', size: '', format: '' },
        },
      ],
      tools,
    );
    assert.equal(draft.problem, null);
    assert.ok(draft.recipe);
    assert.deepEqual(
      draft.recipe.steps.map((one) => one.values),
      [{ width: '1280 px' }, { fit: '25 MB' }],
    );
    assert.deepEqual(draft.recipe.accepts, ['image']);
    assert.deepEqual(draft.recipe.end, { save: 'settings' });
    assert.equal(draft.name, 'Resize Images, then Compress Images');
    assert.ok(draft.steps.every((one) => !one.left));
  });

  test('never keeps a password', () => {
    const draft = recipeDraft(
      [
        {
          toolId: 'compress-pdf',
          values: { preset: 'Smaller', password: 'hunter2' },
        },
      ],
      tools,
    );
    assert.ok(draft.recipe);
    assert.doesNotMatch(JSON.stringify(draft), /hunter2/);
    assert.equal(draft.recipe.steps[0].ask, undefined);
  });

  test('a tool that needs a password is crossed out, with why', () => {
    const draft = recipeDraft(
      [
        { toolId: 'compress-pdf', values: {} },
        { toolId: 'add-password', values: {} },
      ],
      tools,
    );
    assert.equal(
      draft.steps[1].left,
      'It needs a password, and a recipe never keeps one',
    );
    assert.ok(draft.recipe);
    assert.deepEqual(
      draft.recipe.steps.map((one) => one.toolId),
      ['compress-pdf'],
    );
  });

  test('a time in one file is asked for each time, never kept', () => {
    const draft = recipeDraft(
      [
        { toolId: 'trim-video', values: { start: 3.5, end: 12 } },
        { toolId: 'compress-video', values: { fit: '8 MB' } },
      ],
      tools,
    );
    assert.ok(draft.recipe);
    assert.deepEqual(draft.recipe.steps[0], {
      toolId: 'trim-video',
      values: {},
      ask: ['start', 'end'],
    });
    assert.equal(
      stepAsks(tools('trim-video')!.options, draft.recipe.steps[0]),
      'Asks for Start and End each time',
    );
  });

  test('a time left as it was is neither kept nor asked', () => {
    const draft = recipeDraft(
      [
        {
          toolId: 'video-to-gif',
          values: { start: 0, end: 10, width: '480 px' },
        },
      ],
      tools,
    );
    assert.ok(draft.recipe);
    assert.deepEqual(draft.recipe.steps[0], {
      toolId: 'video-to-gif',
      values: { width: '480 px' },
    });
  });

  test('a step that can’t take what the one before makes is left out', () => {
    const draft = recipeDraft(
      [
        { toolId: 'resize-images', values: {} },
        { toolId: 'compress-video', values: {} },
        { toolId: 'compress-images', values: {} },
      ],
      tools,
    );
    assert.match(draft.steps[1].left ?? '', /can’t take the pictures/);
    assert.ok(draft.recipe);
    assert.deepEqual(
      draft.recipe.steps.map((one) => one.toolId),
      ['resize-images', 'compress-images'],
    );
  });

  test('a tool that isn’t in this version, or is done by hand, is left out', () => {
    const draft = recipeDraft(
      [
        { toolId: 'no-such-tool', values: {} },
        { toolId: 'crop-video', values: {} },
      ],
      tools,
    );
    assert.equal(draft.recipe, null);
    assert.deepEqual(draft.problem, {
      step: null,
      message: 'None of these steps can be in a recipe',
    });
    assert.ok(draft.steps.every((one) => one.left));
  });

  test('a setting this version no longer offers leaves its step out', () => {
    const draft = recipeDraft(
      [
        { toolId: 'resize-images', values: { width: '9999 px' } },
        { toolId: 'compress-images', values: {} },
      ],
      tools,
    );
    assert.match(draft.steps[0].left ?? '', /no longer offers that Width/);
  });

  test('says what the steps do', () => {
    const words = stepWords(tools, {
      toolId: 'compress-video',
      values: { fit: '25 MB' },
    });
    assert.match(words, /Under 25 MB/);
    assert.equal(andList(['A']), 'A');
    assert.equal(andList(['A', 'B', 'C']), 'A, B and C');
  });
});

describe('the time options', () => {
  test('are the ones set on one file', () => {
    assert.deepEqual(perFileKeys(tools('trim-video')!.options), [
      'start',
      'end',
    ]);
    assert.deepEqual(perFileKeys(tools('compress-video')!.options), []);
  });
});

describe('a name for a recipe', () => {
  test('names its tools, or the first and how many more', () => {
    assert.equal(suggestedName([]), 'New Recipe');
    assert.equal(suggestedName(['Mute Video']), 'Mute Video');
    assert.equal(suggestedName(['A', 'B', 'C']), 'A, B, then C');
    const long = Array.from({ length: 12 }, () => 'Remove Background');
    assert.equal(suggestedName(long), 'Remove Background, then 11 more');
  });
});

describe('a session History kept', () => {
  test('is read for its values, its runs and its steps', () => {
    const read = workFromState('resize-images', {
      values: { width: '640 px', bad: { nested: true } },
      jobs: ['j1'],
      steps: [
        {
          id: 's1',
          parent: null,
          toolId: 'compress-images',
          values: { quality: 50 },
          jobIds: ['j2'],
        },
      ],
    });
    assert.deepEqual(read, {
      toolId: 'resize-images',
      values: { width: '640 px' },
      ran: true,
      steps: [
        {
          id: 's1',
          parent: null,
          toolId: 'compress-images',
          values: { quality: 50 },
          ran: true,
        },
      ],
    });
  });

  test('a step saved before steps had parents is under its input’s maker', () => {
    const read = workFromState('resize-images', {
      jobs: ['j1'],
      steps: [
        {
          id: 'a',
          toolId: 'compress-images',
          values: {},
          jobIds: ['j2'],
          inputs: [{ jobId: 'j1' }],
        },
        {
          id: 'b',
          toolId: 'remove-metadata',
          values: {},
          jobIds: ['j3'],
          inputs: [{ jobId: 'j2' }],
        },
      ],
    });
    assert.deepEqual(
      read.steps.map((one) => one.parent),
      [null, 'a'],
    );
    assert.deepEqual(
      workLine(read).map((one) => one.toolId),
      ['resize-images', 'compress-images', 'remove-metadata'],
    );
  });

  test('anything of the wrong shape is left out, never fixed up', () => {
    for (const state of [null, 'x', 42, [], { steps: 'x', values: [] }]) {
      const read = workFromState('resize-images', state);
      assert.deepEqual(read.steps, []);
      assert.equal(read.ran, false);
      assert.deepEqual(workLine(read), []);
    }
    const read = workFromState('resize-images', {
      jobs: ['j'],
      steps: [null, { id: 1, toolId: 'x' }, { id: 'a', values: {} }],
    });
    assert.deepEqual(read.steps, []);
  });
});
