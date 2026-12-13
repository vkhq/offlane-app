// A folder rule in words: its sentence reads whole for every kind, size,
// name, age and original, and while parts are still to choose; sizes are
// said and typed as Finder counts them; the menu bar shows only rules at
// work; and the editor's parts each change only what they set.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { RuleMatch, RuleView } from 'offlane-core/shared/rules/types';
import {
  blankDraft,
  draftOf,
  kindOf,
  originalChoice,
  ruleOf,
  sameDraft,
  setFolder,
  setKind,
  setName,
  setOriginal,
  setRecipe,
  setSize,
  sizeLimitOf,
} from '../../../shared/rules/editor';
import {
  busyWords,
  folderName,
  kindName,
  matchWords,
  RULE_KINDS,
  RULE_RESULTS_NOTE,
  ruleSentence,
  rulesMenu,
  sizeBytes,
  sizeParts,
  sizeWords,
  STATE_WORDS,
} from '../../../shared/rules/sentence';

const id = '0123456789abcdef0123456789abcdef';

describe('a rule’s sentence', () => {
  test('says a whole rule', () => {
    assert.equal(
      ruleSentence({
        match: { kinds: ['video'], minBytes: 50e6 },
        folder: '~/Downloads',
        recipe: 'Video for Email',
        original: 'keep',
      }),
      'When a video larger than 50 MB arrives in Downloads, run Video for Email and keep the original.',
    );
  });

  test('reads whole while parts are still to choose', () => {
    assert.equal(
      ruleSentence({
        match: {},
        folder: null,
        recipe: null,
        original: 'keep',
      }),
      'When a file arrives in a folder, run a recipe and keep the original.',
    );
  });

  test('says every kind, and any kind as a file', () => {
    const said = RULE_KINDS.map((kind) => matchWords({ kinds: [kind] }));
    assert.deepEqual(said, [
      'a video',
      'a sound file',
      'a picture',
      'a PDF',
      'another kind of file',
    ]);
    assert.equal(matchWords({ kinds: [...RULE_KINDS] }), 'a file');
    assert.equal(matchWords({ kinds: [] }), 'a file');
    assert.equal(
      matchWords({ kinds: ['video', 'audio', 'pdf'] }),
      'a video, a sound file or a PDF',
    );
    for (const kind of RULE_KINDS) assert.ok(kindName(kind));
  });

  test('says every size, name and age, in that order', () => {
    const cases: [RuleMatch, string][] = [
      [{ maxBytes: 2e6 }, 'a file smaller than 2 MB'],
      [{ minBytes: 1.5e9 }, 'a file larger than 1.5 GB'],
      [{ minBytes: 1e3, maxBytes: 5e5 }, 'a file between 1 KB and 500 KB'],
      [{ name: '*.mov' }, 'a file named like “*.mov”'],
      [{ olderThanDays: 1 }, 'a file unchanged for a day'],
      [{ olderThanDays: 30 }, 'a file unchanged for 30 days'],
      [
        { kinds: ['image'], maxBytes: 10, name: 'scan', olderThanDays: 2 },
        'a picture smaller than 10 bytes named like “scan” unchanged for 2 days',
      ],
    ];
    for (const [match, words] of cases) assert.equal(matchWords(match), words);
  });

  test('says every original', () => {
    const end = (original: Parameters<typeof ruleSentence>[0]['original']) =>
      ruleSentence({ match: {}, folder: '~', recipe: 'R', original });
    assert.match(end('keep'), /and keep the original\.$/);
    assert.match(end('trash'), /and move the original to the Trash\.$/);
    assert.match(
      end({ moveTo: { label: '~/Movies/Done/' } }),
      /and move the original to Done\.$/,
    );
    assert.match(end('keep'), /arrives in your home folder,/);
  });

  test('names a folder by its own name only', () => {
    assert.equal(folderName('~/Downloads'), 'Downloads');
    assert.equal(folderName('/Volumes/Card/DCIM/'), 'DCIM');
    assert.equal(folderName('~'), 'your home folder');
    assert.equal(folderName('/'), '/');
  });

  test('says how each rule stands, and what it is doing', () => {
    assert.equal(STATE_WORDS.refused, 'Can’t Read Folder');
    assert.equal(busyWords(0, 0), null);
    assert.equal(busyWords(1, 0), 'Running on 1 file');
    assert.equal(busyWords(2, 3), 'Running on 2 files, 3 waiting');
    assert.equal(busyWords(0, 4), '4 waiting');
  });

  test('says plainly that a rule’s results aren’t copied or shown', () => {
    assert.match(RULE_RESULTS_NOTE, /doesn’t copy them, show them in Finder/);
    assert.match(RULE_RESULTS_NOTE, /only for runs you start/);
  });
});

describe('sizes', () => {
  test('are said as Finder counts them', () => {
    assert.equal(sizeWords(1), '1 byte');
    assert.equal(sizeWords(999), '999 bytes');
    assert.equal(sizeWords(25e6), '25 MB');
    assert.equal(sizeWords(1_250_000), '1.3 MB');
  });

  test('are typed as a number and a unit', () => {
    assert.equal(sizeBytes('50', 'MB'), 50e6);
    assert.equal(sizeBytes(' 1.5 ', 'GB'), 1.5e9);
    for (const bad of ['', '0', '-1', 'abc', '1e9', '1,5', 'Infinity']) {
      assert.equal(sizeBytes(bad, 'MB'), null, bad);
    }
    assert.equal(sizeBytes('1'.repeat(30), 'GB'), null);
    assert.deepEqual(sizeParts(50e6), { amount: 50, unit: 'MB' });
    assert.deepEqual(sizeParts(1.5e9), { amount: 1.5, unit: 'GB' });
    assert.deepEqual(sizeParts(1234), { amount: 1.234, unit: 'KB' });
  });
});

describe('the menu bar’s folder rules', () => {
  const view = (patch: Partial<RuleView>, on = true): RuleView => ({
    rule: {
      v: 1,
      id,
      on,
      folder: '/Users/sam/Downloads',
      match: {},
      recipeId: id,
      original: 'keep',
    },
    state: 'watching',
    pending: 0,
    running: 0,
    ...patch,
  });
  const labelOf = (folder: string) => folder.replace('/Users/sam', '~');

  test('show nothing while no rule is on, or none is at work', () => {
    assert.equal(rulesMenu({ paused: false, rules: [] }, labelOf), null);
    assert.equal(
      rulesMenu(
        { paused: true, rules: [view({ running: 1 }, false)] },
        labelOf,
      ),
      null,
    );
    assert.equal(
      rulesMenu({ paused: false, rules: [view({})] }, labelOf),
      null,
    );
  });

  test('show each rule at work by its folder’s name', () => {
    assert.deepEqual(
      rulesMenu(
        { paused: false, rules: [view({ running: 2 }), view({})] },
        labelOf,
      ),
      { paused: false, lines: ['Downloads: Running on 2 files'] },
    );
  });

  test('offer to resume while paused, even with none at work', () => {
    assert.deepEqual(rulesMenu({ paused: true, rules: [view({})] }, labelOf), {
      paused: true,
      lines: [],
    });
  });
});

describe('the rule editor’s parts', () => {
  const folder = { folder: 'token-1', label: '~/Downloads' };

  test('a blank rule is off, keeps the original and isn’t a rule yet', () => {
    const draft = blankDraft();
    assert.equal(draft.on, false);
    assert.equal(draft.original, 'keep');
    assert.equal(ruleOf(draft), null);
    assert.equal(ruleOf(setFolder(draft, folder)), null);
    assert.equal(ruleOf(setRecipe(draft, id)), null);
    const rule = ruleOf(setRecipe(setFolder(draft, folder), id));
    assert.deepEqual(rule?.folder, folder);
  });

  test('a kept rule is changed as a copy', () => {
    const rule = ruleOf(setRecipe(setFolder(blankDraft(), folder), id))!;
    const draft = draftOf(rule);
    assert.ok(sameDraft(draft, rule));
    const named = setName(draft, '*.mov');
    assert.ok(!sameDraft(named, rule));
    assert.equal(rule.match.name, undefined);
  });

  test('kind, name and size each set only their part', () => {
    let draft = setKind(blankDraft(), 'video');
    assert.equal(kindOf(draft.match), 'video');
    draft = setName(draft, 'clip');
    const sized = setSize(draft, 'larger', '50', 'MB');
    assert.equal(sized.problem, null);
    assert.deepEqual(sized.draft.match, {
      kinds: ['video'],
      name: 'clip',
      minBytes: 50e6,
    });
    assert.equal(sizeLimitOf(sized.draft.match), 'larger');
    const smaller = setSize(sized.draft, 'smaller', '2', 'GB').draft;
    assert.deepEqual(smaller.match, {
      kinds: ['video'],
      name: 'clip',
      maxBytes: 2e9,
    });
    assert.equal(sizeLimitOf(smaller.match), 'smaller');
    const any = setSize(smaller, 'any', '', 'MB').draft;
    assert.equal(sizeLimitOf(any.match), 'any');
    assert.equal(kindOf(setKind(any, null).match), null);
    assert.deepEqual(setName(any, '').match, { kinds: ['video'] });
  });

  test('a size that can’t be one leaves the rule as it was, and says why', () => {
    const draft = setSize(blankDraft(), 'larger', '5', 'MB').draft;
    const bad = setSize(draft, 'larger', 'lots', 'MB');
    assert.equal(bad.draft, draft);
    assert.match(bad.problem ?? '', /Type a size/);
  });

  test('what becomes of the original', () => {
    const draft = blankDraft();
    assert.equal(originalChoice(draft.original), 'keep');
    assert.equal(originalChoice(setOriginal(draft, 'trash').original), 'trash');
    assert.equal(
      originalChoice(setOriginal(draft, { moveTo: folder }).original),
      'move',
    );
  });
});
