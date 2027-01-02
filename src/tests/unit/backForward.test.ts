// SPDX-License-Identifier: GPL-3.0-or-later
// Back and Forward beside the traffic lights are dimmed where the tab has
// nowhere to go, as in one just opened from a card on Home.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { openWindow, rest } from './tabsShell';

let shell: Awaited<ReturnType<typeof openWindow>>;
beforeEach(async () => {
  shell = await openWindow([{ id: 'a', entries: ['/trim', '/crop'] }]);
});
afterEach(() => shell.close());

describe('Back and Forward', () => {
  const dimmed = () =>
    ['Back', 'Forward'].map((name) =>
      shell.box
        .querySelector(`[aria-label="${name}"]`)!
        .getAttribute('aria-disabled'),
    );
  const step = (name: string) =>
    shell.press(shell.box.querySelector(`[aria-label="${name}"]`)!);

  test('are dimmed only where the tab has nowhere to go', async () => {
    assert.deepEqual(dimmed(), ['true', 'false']);
    await step('Forward');
    assert.deepEqual(dimmed(), ['false', 'true']);
    await step('Forward');
    assert.deepEqual(shell.tabs(), { a: ['/trim', '>/crop'] });
    await step('Back');
    assert.deepEqual(dimmed(), ['true', 'false']);
  });

  test('are both dimmed in a tab opened from a card', async () => {
    shell.key('KeyH');
    await rest();
    assert.deepEqual(dimmed(), ['true', 'true']);
    shell.link('/mute');
    await rest();
    assert.equal(shell.shown().page, 'Mute');
    assert.deepEqual(dimmed(), ['true', 'true']);
  });
});
