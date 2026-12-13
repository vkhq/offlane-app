// What main checks of what the Folder Rules tab sends, and what it hands
// back: ids and names only, folders by tokens this page was given, and
// never a path, in a rule, the log or an error's words.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FolderRule, RuleAction } from 'offlane-core/shared/rules/types';
import {
  actionForPage,
  actionParams,
  hereParams,
  LOG_PAGE,
  logParams,
  MAX_HERE_NAMES,
  MAX_PAGE_RULE,
  pauseParams,
  plainError,
  ruleFromPage,
  ruleForPage,
  ruleIdParams,
} from '../../../shared/rules/ipc';

const id = '0123456789abcdef0123456789abcdef';
const home = '/Users/sam';
const labelOf = (folder: string) => folder.replace(home, '~');

const rule: FolderRule = {
  v: 1,
  id,
  on: true,
  folder: `${home}/Downloads`,
  match: { kinds: ['video'] },
  recipeId: id,
  original: { moveTo: `${home}/Movies/Done` },
};

describe('what the page sends', () => {
  test('ids, pauses and pages of the log are checked', () => {
    assert.deepEqual(ruleIdParams(id), { id });
    assert.deepEqual(actionParams(id), { action: id });
    assert.deepEqual(pauseParams(true), { paused: true });
    assert.deepEqual(logParams(undefined), { limit: LOG_PAGE });
    assert.deepEqual(logParams(id), { before: id, limit: LOG_PAGE });
    for (const bad of [1, 'x', `${id}0`, id.toUpperCase(), null, {}]) {
      assert.throws(() => ruleIdParams(bad), /Invalid request/);
      assert.throws(() => actionParams(bad), /Invalid request/);
    }
    assert.throws(() => pauseParams('yes'), /Invalid request/);
    assert.throws(() => logParams(5), /Invalid request/);
  });

  test('Run on What’s Here takes names alone, each once', () => {
    assert.deepEqual(hereParams(id, ['a.mov', 'a.mov', 'b.mov']), {
      id,
      names: ['a.mov', 'b.mov'],
    });
    for (const names of [
      [],
      ['../x'],
      ['a/b'],
      ['..'],
      ['.'],
      [''],
      ['a\0b'],
      ['x'.repeat(256)],
      [1],
      'a.mov',
      Array.from({ length: MAX_HERE_NAMES + 1 }, (_, at) => `${at}`),
    ]) {
      assert.throws(() => hereParams(id, names), /Invalid request/);
    }
    assert.throws(() => hereParams('x', ['a.mov']), /Invalid request/);
  });

  test('a rule’s folders are swapped from tokens this page was given', () => {
    const folders: Record<string, string> = {
      t1: `${home}/Downloads`,
      t2: `${home}/Movies/Done`,
    };
    const folderOf = (token: unknown) =>
      typeof token === 'string' ? (folders[token] ?? null) : null;
    const page = {
      ...rule,
      folder: { folder: 't1', label: 'anything' },
      original: { moveTo: { folder: 't2', label: 'anything' } },
    };
    assert.deepEqual(ruleFromPage(page, folderOf), rule);
    assert.deepEqual(ruleFromPage({ ...page, original: 'trash' }, folderOf), {
      ...rule,
      original: 'trash',
    });
  });

  test('a path, or a token not given, names no folder', () => {
    const folderOf = (token: unknown) =>
      token === 't1' ? `${home}/Downloads` : null;
    const page = { ...rule, folder: { folder: 't1', label: '' } };
    assert.throws(
      () => ruleFromPage({ ...rule, folder: `${home}/Downloads` }, folderOf),
      /Choose a folder to watch/,
    );
    assert.throws(
      () =>
        ruleFromPage(
          { ...page, folder: { folder: `${home}/Downloads` } },
          folderOf,
        ),
      /Choose the folder to watch again/,
    );
    assert.throws(
      () =>
        ruleFromPage(
          { ...page, original: { moveTo: `${home}/Movies` } },
          folderOf,
        ),
      /move files to again/,
    );
    assert.throws(
      () =>
        ruleFromPage(
          { ...page, original: { moveTo: { folder: 't9' } } },
          folderOf,
        ),
      /move files to again/,
    );
  });

  test('a rule too large, or not an object, is refused', () => {
    const folderOf = () => `${home}/Downloads`;
    for (const bad of [null, 'rule', [rule], 5]) {
      assert.throws(() => ruleFromPage(bad, folderOf), /Invalid request/);
    }
    assert.throws(
      () =>
        ruleFromPage(
          {
            ...rule,
            folder: { folder: 't' },
            match: { name: 'x'.repeat(MAX_PAGE_RULE) },
          },
          folderOf,
        ),
      /too large/,
    );
  });
});

describe('what the page is given', () => {
  test('a rule’s folders as tokens, with words', () => {
    const tokens = new Map([
      [`${home}/Downloads`, 't1'],
      [`${home}/Movies/Done`, 't2'],
    ]);
    const page = ruleForPage(rule, (folder) => tokens.get(folder)!, labelOf);
    assert.deepEqual(page.folder, {
      folder: 't1',
      label: '~/Downloads',
    });
    assert.deepEqual(page.original, {
      moveTo: { folder: 't2', label: '~/Movies/Done' },
    });
    assert.ok(!JSON.stringify(page).includes(home));
  });

  test('what a rule did, by names alone', () => {
    const action: RuleAction = {
      id,
      ruleId: id,
      at: 1,
      file: `${home}/Downloads/Clip.mov`,
      outcome: 'failed',
      results: [`${home}/Downloads/Clip-small.mp4`],
      original: 'moved',
      movedTo: `${home}/Movies/Done/Clip.mov`,
      error: `Couldn’t read ${home}/Downloads/Clip.mov`,
    };
    const page = actionForPage(action, labelOf);
    assert.equal(page.file, 'Clip.mov');
    assert.deepEqual(page.results, ['Clip-small.mp4']);
    assert.equal(page.movedTo, '~/Movies/Done');
    assert.equal(page.error, 'Couldn’t read Clip.mov');
    assert.ok(!JSON.stringify(page).includes(home));
  });

  test('an error naming any other place says only that it failed', () => {
    const file = `${home}/Downloads/Clip.mov`;
    assert.equal(
      plainError(`Can’t write to ${home}/Movies`, file),
      'It couldn’t be done',
    );
    assert.equal(
      plainError('Can’t write to “/Volumes/Card”', file),
      'It couldn’t be done',
    );
    assert.equal(plainError('The disk is full', file), 'The disk is full');
    assert.equal(plainError('x'.repeat(400), file).length, 300);
  });
});
