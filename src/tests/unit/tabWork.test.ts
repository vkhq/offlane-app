import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type Finished,
  isEmptyPage,
  middleCut,
  outcomeOf,
  reusableTab,
  settleDots,
  tabName,
  workOf,
} from '../../renderer/components/tabWork';

describe('a tab named after its file', () => {
  test('a short name is kept whole', () => {
    assert.equal(middleCut('demo.mov'), 'demo.mov');
  });

  test('a long one is cut in the middle, keeping its extension', () => {
    const cut = middleCut('holiday-in-the-mountains-summer.mov', 20);
    assert.equal([...cut].length, 20);
    assert.ok(cut.startsWith('holiday'));
    assert.ok(cut.endsWith('.mov'));
    assert.ok(cut.includes('…'));
  });

  test('a name with no extension, or a long one, is cut all the same', () => {
    assert.equal([...middleCut('a'.repeat(40), 10)].length, 10);
    assert.equal([...middleCut(`clip.${'x'.repeat(30)}`, 10)].length, 10);
  });

  test('"demo.mov · Trim", its full name in the tooltip', () => {
    assert.deepEqual(tabName('demo.mov', 'Trim Video'), {
      label: 'demo.mov · Trim',
      title: 'demo.mov · Trim Video',
    });
  });

  test('from its first file, a link, or nothing', () => {
    assert.equal(
      workOf({ items: [{ name: 'a.mov' }, { name: 'b.mov' }] }),
      'a.mov',
    );
    assert.equal(workOf({ items: ['https://example.com/v'] }), 'example.com/v');
    assert.equal(workOf({ link: 'https://example.com/w' }), 'example.com/w');
    assert.equal(workOf({ items: [], link: '  ' }), null);
    assert.equal(workOf({}), null);
  });
});

describe('reusing an empty tab', () => {
  test('a page never touched, or as it first was, is empty', () => {
    assert.equal(isEmptyPage({}), true);
    assert.equal(
      isEmptyPage({
        items: [],
        link: '',
        jobs: [],
        steps: [],
        values: { quality: 80 },
        attachments: {},
        session: null,
        edited: false,
      }),
      true,
    );
  });

  test('files, a link, results, steps, changed options or a session aren’t', () => {
    for (const values of [
      { items: [{ name: 'a.mov' }] },
      { link: 'https://example.com' },
      { jobs: ['a'] },
      { steps: [{ id: 's' }] },
      { edited: true },
      { attachments: { audio: { name: 'a.m4a' } } },
      { session: '00000000-0000-0000-0000-000000000000' },
    ]) {
      assert.equal(isEmptyPage(values), false, JSON.stringify(values));
    }
  });

  const tabs = [
    { id: 'a', path: '/trim-video' },
    { id: 'b', path: '/trim-video' },
    { id: 'c', path: '/trim-video?session_id=x' },
  ];

  test('the one in front first, else the first in the strip', () => {
    assert.equal(
      reusableTab(tabs, '/trim-video', 'b', () => true),
      'b',
    );
    assert.equal(
      reusableTab(tabs, '/trim-video', 'home', () => true),
      'a',
    );
  });

  test('not one with work, nor one showing a session, nor another tool', () => {
    assert.equal(
      reusableTab(tabs, '/trim-video', 'a', (id) => id === 'c'),
      null,
    );
    assert.equal(
      reusableTab(tabs, '/mute-video', 'a', () => true),
      null,
    );
  });
});

describe('the dot on a tab whose run ended out of sight', () => {
  const settle = (
    over: Partial<Parameters<typeof settleDots>[0]> = {},
    outcome: Finished | null = 'done',
  ) =>
    settleDots({
      dots: new Map(),
      wasBusy: new Map([['a', ['job']]]),
      busyNow: new Set(),
      activeId: 'b',
      open: new Set(['a', 'b']),
      outcome: () => outcome,
      ...over,
    });

  test('a run that ends in a tab behind gives it a dot; red if it failed', () => {
    assert.deepEqual([...settle()], [['a', 'done']]);
    assert.deepEqual([...settle({}, 'failed')], [['a', 'failed']]);
  });

  test('not for the tab in front, nor runs all cancelled', () => {
    assert.equal(settle({ activeId: 'a' }).size, 0);
    assert.equal(settle({}, null).size, 0);
  });

  test('seen, at work again, or closed, it goes', () => {
    const dots = new Map<string, Finished>([['a', 'failed']]);
    const idle = { wasBusy: new Map(), dots };
    assert.equal(settle({ ...idle, activeId: 'a' }).size, 0);
    assert.equal(settle({ ...idle, busyNow: new Set(['a']) }).size, 0);
    assert.equal(settle({ ...idle, open: new Set(['b']) }).size, 0);
    assert.deepEqual([...settle(idle)], [['a', 'failed']]);
  });

  test('a failure stays red when another run then finishes', () => {
    const dots = new Map<string, Finished>([['a', 'failed']]);
    assert.deepEqual([...settle({ dots })], [['a', 'failed']]);
  });

  test('how runs ended, from tools’ and downloads’ statuses', () => {
    assert.equal(outcomeOf(['done', 'failed']), 'failed');
    assert.equal(outcomeOf(['completed']), 'done');
    assert.equal(outcomeOf(['cancelled', 'canceled']), null);
    assert.equal(outcomeOf([undefined]), null);
  });
});
