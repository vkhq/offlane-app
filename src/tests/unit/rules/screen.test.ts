// The Folder Rules tab as it renders: each rule as its sentence, with how
// it stands in words; the editor's sentence set part by part, which can be
// turned on only once its dry run was shown; what a rule would do now; and
// what rules did, with Undo. Each says plainly that a rule's results aren't
// copied or shown, and each is drawn in the theme, usable by keyboard and
// VoiceOver, and fits the window at its narrowest.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { RecipeSummary } from 'offlane-core/shared/recipes/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  canUndo,
  DryRunList,
  RuleEditor,
  RuleLog,
  RuleRows,
  undoWords,
} from '../../../renderer/recipes/FolderRules';
import { blankDraft } from '../../../shared/rules/editor';
import type {
  PageDraft,
  PageDryRun,
  PageRule,
  PageRuleAction,
  PageRulesList,
} from '../../../shared/rules/ipc';
import { RULE_RESULTS_NOTE } from '../../../shared/rules/sentence';
import { fitsNarrowest, keyboardReady, themeOnly } from '../recipes/markup';

const nothing = () => {};
const id = '0123456789abcdef0123456789abcdef';
const folder = { folder: 'token-1', label: '~/Downloads' };

const recipes: RecipeSummary[] = [
  {
    id,
    name: 'Video for Email',
    accepts: ['video'],
    tools: ['compress-video'],
    used: 0,
    updated: 0,
    problem: null,
  },
];

const kept: PageRule = {
  ...blankDraft(),
  folder,
  id,
  on: true,
  recipeId: id,
  match: { kinds: ['video'], minBytes: 50e6 },
};

/** Markup as it is read: entities as the characters they stand for. */
const plain = (html: string) =>
  html
    .replace(/&#x27;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

const rows = (list: PageRulesList | null) =>
  plain(
    renderToStaticMarkup(
      createElement(RuleRows, {
        list,
        recipes,
        note: null,
        onNew: nothing,
        onEdit: nothing,
        onOff: nothing,
        onDelete: nothing,
        onPause: nothing,
        onOpenSettings: nothing,
      }),
    ),
  );

const editor = (draft: PageDraft, canTurnOn: boolean) =>
  plain(
    renderToStaticMarkup(
      createElement(RuleEditor, {
        draft,
        recipes,
        changed: true,
        saving: false,
        problem: null,
        done: null,
        onChange: nothing,
        onChooseFolder: nothing,
        onChooseMoveTo: nothing,
        onSave: nothing,
        onTurnOn: nothing,
        onTurnOff: nothing,
        onBack: nothing,
        canTurnOn,
        dryRun: null,
      }),
    ),
  );

const dryRun = (dry: PageDryRun | null, here = false) =>
  plain(
    renderToStaticMarkup(
      createElement(DryRunList, {
        dry,
        folder: '~/Downloads',
        chosen: new Set(['Clip.mov']),
        onChoose: nothing,
        ...(here && { onRunHere: nothing }),
      }),
    ),
  );

const action = (patch: Partial<PageRuleAction> = {}): PageRuleAction => ({
  id,
  ruleId: id,
  at: Date.UTC(2026, 0, 2, 12),
  file: 'Clip.mov',
  outcome: 'done',
  results: ['Clip-small.mp4'],
  original: 'kept',
  ...patch,
});

const log = (actions: PageRuleAction[], more = false) =>
  plain(
    renderToStaticMarkup(
      createElement(RuleLog, {
        actions,
        more,
        folderOf: () => '~/Downloads',
        now: Date.UTC(2026, 0, 2, 13),
        onUndo: nothing,
        onMore: nothing,
      }),
    ),
  );

const checked = (html: string) => {
  themeOnly(html);
  keyboardReady(html);
  fitsNarrowest(html);
};

describe('the rules', () => {
  test('each is its sentence, with how it stands in words', () => {
    const html = rows({
      paused: false,
      rules: [
        { rule: kept, state: 'watching', pending: 3, running: 1 },
        {
          rule: { ...kept, id: id.replace('0', '1'), on: false },
          state: 'refused',
          note: 'Offlane isn’t allowed to read this folder.',
          pending: 0,
          running: 0,
        },
      ],
    });
    assert.match(
      html,
      /When a video larger than 50 MB arrives in Downloads, run Video for Email and keep the original\./,
    );
    assert.match(html, /Watching · Running on 1 file, 3 waiting/);
    assert.match(html, /Can’t Read Folder/);
    assert.match(html, /Open System Settings/);
    assert.match(html, /Turn Off the Rule for Downloads/);
    assert.match(html, /Turn On…/);
    assert.match(html, /Pause All Rules/);
    assert.ok(html.includes(RULE_RESULTS_NOTE));
    assert.doesNotMatch(html, /token-1/);
    checked(html);
  });

  test('none yet, or all paused, are said so', () => {
    const empty = rows({ paused: false, rules: [] });
    assert.match(empty, /No folder rules yet/);
    assert.doesNotMatch(empty, /Pause All Rules/);
    checked(empty);
    const paused = rows({
      paused: true,
      rules: [{ rule: kept, state: 'waiting', pending: 0, running: 0 }],
    });
    assert.match(paused, /Resume All Rules/);
    assert.match(paused, /All rules are paused/);
    checked(rows(null));
  });
});

describe('the rule editor', () => {
  test('sets the sentence part by part, and says it whole', () => {
    const html = editor(kept, false);
    for (const label of [
      'Kind of File',
      'Size',
      'Size Amount',
      'Size Unit',
      'Recipe',
      'The Original',
    ]) {
      assert.match(html, new RegExp(`aria-label="${label}"`));
    }
    assert.match(html, />Downloads</);
    assert.match(html, /When a video larger than 50 MB arrives in Downloads/);
    assert.ok(html.includes(RULE_RESULTS_NOTE));
    checked(html);
  });

  test('can be turned on only once its dry run was shown', () => {
    const off = { ...kept, on: false };
    assert.match(editor(off, false), /<button[^>]*disabled=""[^>]*>Turn On</);
    assert.doesNotMatch(
      editor(off, true),
      /<button[^>]*disabled=""[^>]*>Turn On</,
    );
    assert.match(editor(kept, false), />Turn Off</);
  });

  test('a rule still to make asks for its folder and recipe', () => {
    const html = editor(blankDraft(), false);
    assert.match(html, /New Folder Rule/);
    assert.match(html, /Choose a Folder…/);
    assert.match(html, /When a file arrives in a folder, run a recipe/);
    assert.match(html, /<button type="submit" disabled=""/);
    checked(html);
  });

  test('says why the core refused it', () => {
    const html = plain(
      renderToStaticMarkup(
        createElement(RuleEditor, {
          draft: kept,
          recipes,
          changed: true,
          saving: false,
          problem: 'That folder is already watched by another rule.',
          done: null,
          onChange: nothing,
          onChooseFolder: nothing,
          onChooseMoveTo: nothing,
          onSave: nothing,
          onTurnOn: nothing,
          onTurnOff: nothing,
          onBack: nothing,
          canTurnOn: false,
          dryRun: null,
        }),
      ),
    );
    assert.match(
      html,
      /role="alert"[^>]*>That folder is already watched by another rule\./,
    );
  });
});

describe('what a rule would do now', () => {
  test('lists each file, and why some are passed over', () => {
    const html = dryRun({
      ok: true,
      files: [
        { name: 'Clip.mov', will: 'run' },
        { name: 'notes.txt', will: 'skip', why: 'Not a video' },
      ],
      more: 2,
    });
    assert.match(html, /In Downloads Now/);
    assert.match(html, /Would Run/);
    assert.match(html, /Not a video/);
    assert.match(html, /And 2 more not listed/);
    assert.match(html, /only files that arrive once it’s on/);
    assert.doesNotMatch(html, /type="checkbox"/);
    checked(html);
  });

  test('a kept rule can be run on what is there, by choice', () => {
    const html = dryRun(
      { ok: true, files: [{ name: 'Clip.mov', will: 'run' }], more: 0 },
      true,
    );
    assert.match(html, /type="checkbox"/);
    assert.match(html, />Run on 1 File</);
    checked(html);
  });

  test('while asked, and when it can’t look, says so', () => {
    assert.match(dryRun(null), /Looking in Downloads…/);
    assert.match(
      dryRun({ ok: false, problem: 'Offlane isn’t allowed to read it.' }),
      /role="alert"[^>]*>Offlane isn’t allowed to read it\./,
    );
  });
});

describe('what rules did', () => {
  test('each file by name, how it went and what became of it', () => {
    const html = log(
      [
        action({ original: 'moved', movedTo: '~/Movies/Done' }),
        action({
          id: id.replace('0', '2'),
          outcome: 'failed',
          results: [],
          error: 'The disk is full',
        }),
      ],
      true,
    );
    assert.match(html, /Saved Clip-small\.mp4\./);
    assert.match(html, /The original was moved to ~\/Movies\/Done\./);
    assert.match(html, /Failed\./);
    assert.match(html, /The disk is full/);
    assert.match(html, /aria-label="Undo Clip.mov"/);
    assert.match(html, />Show More</);
    checked(html);
    assert.equal(log([]), '');
  });

  test('offers Undo only where there is something to undo', () => {
    assert.ok(canUndo(action()));
    assert.ok(canUndo(action({ results: [], original: 'moved' })));
    assert.ok(!canUndo(action({ results: [] })));
    assert.ok(!canUndo(action({ undone: true })));
    assert.ok(!canUndo(action({ outcome: 'failed' })));
  });

  test('says what Undo did', () => {
    assert.equal(
      undoWords({ moved: 2, left: 1, restored: true, inTrash: false }),
      '2 results moved to the Trash. 1 result changed since, so left as they are. The original was put back.',
    );
    assert.match(
      undoWords({ moved: 0, left: 0, restored: false, inTrash: true }),
      /Put Back in Finder/,
    );
    assert.equal(
      undoWords({ moved: 0, left: 0, restored: false, inTrash: false }),
      'There was nothing to undo.',
    );
  });

  test('says why Undo left results: changed since, or another run’s', () => {
    const said = { restored: false, inTrash: false };
    assert.equal(
      undoWords({ ...said, moved: 2, left: 0 }),
      '2 results moved to the Trash.',
    );
    assert.equal(
      undoWords({ ...said, moved: 0, left: 2 }),
      '2 results changed since, so left as they are.',
    );
    assert.equal(
      undoWords({ ...said, moved: 1, left: 1, theirs: 1 }),
      '1 result moved to the Trash. 1 result is also another run’s, so it was left.',
    );
    assert.equal(
      undoWords({ ...said, moved: 0, left: 2, theirs: 2, restored: true }),
      '2 results are also another run’s, so they were left. The original was put back.',
    );
    assert.equal(
      undoWords({ ...said, moved: 1, left: 3, theirs: 2 }),
      '1 result moved to the Trash. 1 result changed since, so left as they are. 2 results are also another run’s, so they were left.',
    );
  });
});
