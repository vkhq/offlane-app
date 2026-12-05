import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorCodes } from 'offlane-core/shared/core/errors';
import type { SessionSummary } from 'offlane-core/shared/types';
import { HISTORY_LIMIT, historyList } from '../../../main/ipc/historyList';

const summary = (id: string): SessionSummary => ({
  id,
  toolId: 'convert-video',
  title: id,
  summary: '',
  meta: {},
  createdAt: 0,
  updatedAt: 0,
});

/** A core holding `ids`, newest first, handing them out `size` a page. */
function pagedCore(ids: string[], size: number) {
  const asked: unknown[] = [];
  const call = async (method: string, params?: unknown) => {
    asked.push(params);
    assert.equal(method, 'sessions.page');
    const after = (params as { after?: string }).after;
    const from = after ? Number(after) : 0;
    const to = from + size;
    return {
      sessions: ids.slice(from, to).map(summary),
      next: to < ids.length ? String(to) : null,
    };
  };
  return { call, asked };
}

const codeOf = (error: unknown) => (error as { coreCode?: number }).coreCode;

test('History is every page put together, newest first', async () => {
  const ids = Array.from({ length: 7 }, (_, at) => `s${at}`);
  const core = pagedCore(ids, 3);
  const list = await historyList(core.call, codeOf);
  assert.deepEqual(
    list.map((each) => each.id),
    ids,
  );
  // The first page is asked for with no cursor, then each with the last's.
  assert.deepEqual(core.asked, [{}, { after: '3' }, { after: '6' }]);
});

test('an empty History is asked for once', async () => {
  const core = pagedCore([], 3);
  assert.deepEqual(await historyList(core.call, codeOf), []);
  assert.equal(core.asked.length, 1);
});

test('History stops at its limit, as the whole list did', async () => {
  const ids = Array.from({ length: HISTORY_LIMIT + 40 }, (_, at) => `s${at}`);
  const list = await historyList(pagedCore(ids, 90).call, codeOf);
  assert.equal(list.length, HISTORY_LIMIT);
  assert.equal(list.at(-1)?.id, `s${HISTORY_LIMIT - 1}`);
});

test('a session that comes twice is kept once', async () => {
  const pages = [
    { sessions: [summary('a'), summary('b')], next: '2' },
    { sessions: [summary('b'), summary('c')], next: null },
  ];
  let at = 0;
  const list = await historyList(async () => pages[at++], codeOf);
  assert.deepEqual(
    list.map((each) => each.id),
    ['a', 'b', 'c'],
  );
});

test('a core with no pages yet is asked for its whole list', async () => {
  const methods: string[] = [];
  const list = await historyList(async (method) => {
    methods.push(method);
    if (method === 'sessions.page') {
      throw Object.assign(new Error('No such method'), {
        coreCode: errorCodes.noMethod,
      });
    }
    return [summary('old')];
  }, codeOf);
  assert.deepEqual(methods, ['sessions.page', 'sessions.list']);
  assert.deepEqual(
    list.map((each) => each.id),
    ['old'],
  );
});

test('any other failure is the page’s to show', async () => {
  const methods: string[] = [];
  await assert.rejects(
    historyList(async (method) => {
      methods.push(method);
      throw Object.assign(new Error('The answer was too large to send.'), {
        coreCode: errorCodes.failed,
      });
    }, codeOf),
    /too large/,
  );
  assert.deepEqual(methods, ['sessions.page']);
});
