import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { QuicklinkSummary } from 'offlane-core/shared/launcher/quicklinks';
import type { RankContext } from 'offlane-core/shared/launcher/rank';
import { taggedRows } from '../../shared/launcher/tagged';

const link = (
  name: string,
  tags?: string[],
  alias?: string,
): QuicklinkSummary => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  ...(alias && { alias }),
  arguments: [],
  icon: 'globe',
  ...(tags && { tags }),
});

const links = [
  link('Jira Board', ['Work', 'tickets'], 'jb'),
  link('Wiki', ['work']),
  link('Cinema Times', ['home']),
  link('Bank', ['home', 'workshop']),
  link('YouTube', undefined, 'yt'),
];

const context: RankContext = { frecency: {}, affinity: {}, now: 0 };
const titles = (query: string, limit = 60) =>
  taggedRows(query, links, context, limit)?.map(({ title }) => title) ?? null;

describe('quicklinks by tag', () => {
  test('a tag lists those that have it, by name, however capitalised', () => {
    assert.deepEqual(titles('#home'), ['Bank', 'Cinema Times']);
    assert.deepEqual(titles('#WORK'), ['Bank', 'Jira Board', 'Wiki']);
    assert.deepEqual(titles('  #tick '), ['Jira Board']);
  });

  test('a # alone lists every one that has a tag, and no other', () => {
    assert.deepEqual(titles('#'), [
      'Bank',
      'Cinema Times',
      'Jira Board',
      'Wiki',
    ]);
  });

  test('words after the tag narrow them, best first', () => {
    assert.deepEqual(titles('#work jira'), ['Jira Board']);
    assert.deepEqual(titles('#work wi'), ['Wiki']);
    // By the alias too, as anywhere else.
    assert.deepEqual(titles('#work jb'), ['Jira Board']);
  });

  test('the rows are the quicklinks’ own, to run as any other', () => {
    const [row] = taggedRows('#tickets', links, context, 60) ?? [];
    assert.equal(row.id, 'quicklink:jira-board');
    assert.equal(row.source, 'quicklink');
    assert.equal(row.actions[0], 'open');
  });

  test('no more are listed than there is room for', () => {
    assert.deepEqual(titles('#', 2), ['Bank', 'Cinema Times']);
  });

  test('what isn’t a tag is left to the usual search', () => {
    assert.equal(titles('work'), null);
    assert.equal(titles('c# tutorial'), null);
    assert.equal(titles(''), null);
  });

  test('a tag nothing has is left to the usual search', () => {
    assert.equal(titles('#nothing'), null);
    assert.equal(titles('#ff0000'), null);
    // Tagged, but none of them is what follows.
    assert.equal(titles('#work cinema'), null);
    assert.equal(taggedRows('#work', [], context, 60), null);
  });
});
