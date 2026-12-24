// SPDX-License-Identifier: GPL-3.0-or-later
// Removing a row from History takes the button that was pressed away. The
// focus goes to the next row's, or the one before's, so whoever is at the
// keyboard goes on from there, never from the top of the window.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import type { SessionSummary } from 'offlane-core/shared/types';
import { openWindow, rest } from './tabsShell';
import { page, quiet, view } from './toolPages';

let kept: SessionSummary[] = [];
let changed = () => {};
let refuse = false;
/** Whether main says so at once, or a test does when it likes. */
let tell = true;
view.sessions = quiet({
  list: async () => kept,
  onChanged: (heard: () => void) => {
    changed = heard;
    return () => {};
  },
  remove: async (id: string) => {
    if (refuse) throw new Error('No.');
    kept = kept.filter((one) => one.id !== id);
    if (tell) changed();
  },
});

const row = (id: string, day = 0, toolId = 'trim') =>
  ({
    id,
    toolId,
    title: id,
    summary: '',
    meta: { doing: 'Trimming', done: 'Trimmed' },
    createdAt: 0,
    updatedAt: Date.UTC(2026, 0, 20 - day, 12),
  }) as SessionSummary;

let shell: Awaited<ReturnType<typeof openWindow>>;
async function history(rows: SessionSummary[]) {
  kept = rows;
  shell = await openWindow([
    { id: 'a', entries: ['/history'] },
    { id: 'b', entries: ['/crop'] },
  ]);
  changed();
  await rest();
}
const button = (title: string) => {
  const found = shell.box.querySelector(`button[data-remove="${title}"]`);
  assert.ok(found, `no row ${title}`);
  return found;
};
async function remove(title: string) {
  button(title).focus();
  await shell.press(button(title));
}
const focused = () =>
  page.activeElement.getAttribute('aria-label') ??
  page.activeElement.textContent;

afterEach(async () => {
  refuse = false;
  tell = true;
  await shell.close();
});

test('the next row’s Remove takes the focus, over the days between too', async () => {
  await history([row('one'), row('two'), row('three', 1)]);
  await remove('one');
  assert.equal(focused(), 'Remove two from History');
  await remove('two');
  assert.equal(focused(), 'Remove three from History');
});

test('the last row’s gives it to the one before', async () => {
  await history([row('one'), row('two', 1), row('three', 2)]);
  await remove('three');
  assert.equal(focused(), 'Remove two from History');
});

test('with no row left to show, Clear History takes it', async () => {
  // A tool this app doesn't have has no row, though it is in History.
  await history([row('one'), row('gone', 0, 'no-such-tool')]);
  await remove('one');
  assert.equal(focused(), 'Clear History…');
});

test('with nothing left at all, the words that say so do', async () => {
  await history([row('one')]);
  await remove('one');
  assert.equal(focused(), 'Nothing here yet');
});

test('it is never taken from where someone has put it since', async () => {
  await history([row('one'), row('two'), row('three')]);
  tell = false;
  await remove('one');
  button('three').focus();
  changed();
  await rest();
  assert.equal(focused(), 'Remove three from History');
});

test('a row that couldn’t be removed keeps it, and nothing moves later', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await history([row('one'), row('two')]);
  refuse = true;
  await remove('one');
  assert.equal(focused(), 'Remove one from History');
  // Gone later by some other way, with the focus nowhere.
  page.activeElement.blur();
  kept = kept.slice(1);
  changed();
  await rest();
  assert.equal(page.activeElement, page.body);
});
