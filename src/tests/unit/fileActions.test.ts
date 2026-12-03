import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkItemId,
  checkRunRequest,
  describeActions,
} from 'offlane-core/shared/launcher/commands';
import { Confirm, CONFIRM_MS } from 'offlane-core/shared/launcher/confirm';
import { PreviewWatch } from '../../shared/launcher/preview';

const toolIds = new Set<string>();
const id = 'file:/Users/me/a.txt';
const known = new Set([id]);

describe('file run requests', () => {
  test('a file main handed out passes, with a file’s actions', () => {
    for (const action of [
      'open',
      'reveal',
      'quick-look',
      'copy-file',
      'copy-path',
      'copy-name',
      'trash',
    ]) {
      assert.deepEqual(
        checkRunRequest({ itemId: id, action, query: 'a' }, toolIds, known),
        { kind: 'file', itemId: id, action, query: 'a' },
      );
    }
  });

  test('any other file, or another kind’s action, is refused', () => {
    for (const request of [
      { itemId: 'file:/etc/passwd', action: 'trash', query: '' },
      { itemId: id, action: 'run', query: '' },
      { itemId: id, action: 'reset-ranking', query: '' },
    ]) {
      assert.equal(checkRunRequest(request, toolIds, known), null);
    }
    assert.equal(checkItemId(id, toolIds), null);
    // Trash is for files only.
    assert.equal(
      checkRunRequest(
        { itemId: 'app:x', action: 'trash', query: '' },
        toolIds,
        new Set(['app:x']),
      ),
      null,
    );
  });

  test('⌘K lists them, Trash last and marked destructive', () => {
    assert.deepEqual(
      describeActions({ kind: 'file', itemId: id }).map(
        ({ title, shortcut, destructive }) => [title, shortcut, destructive],
      ),
      [
        ['Open', '↵', undefined],
        ['Reveal in Finder', '⌘↵', undefined],
        ['Quick Look', '⌘Y', undefined],
        ['Copy File', '⌘C', undefined],
        ['Copy Path', undefined, undefined],
        ['Copy Name', undefined, undefined],
        ['Move to Trash', undefined, true],
      ],
    );
  });
});

describe('Confirm', () => {
  test('the second ask in time goes ahead; a third starts over', () => {
    let now = 0;
    const confirm = new Confirm(() => now);
    assert.equal(confirm.ask('a'), false);
    now += CONFIRM_MS;
    assert.equal(confirm.ask('a'), true);
    assert.equal(confirm.ask('a'), false);
  });

  test('too late, or something else in between, does not', () => {
    let now = 0;
    const confirm = new Confirm(() => now);
    confirm.ask('a');
    now += CONFIRM_MS + 1;
    assert.equal(confirm.ask('a'), false);
    assert.equal(confirm.ask('b'), false);
    assert.equal(confirm.ask('a'), false);
  });
});

describe('PreviewWatch', () => {
  const opening = { open: false, keyboard: true };
  const unfocused = { open: true, keyboard: false };
  const ours = { open: true, keyboard: true };

  test('takes the keyboard once open, and stays while it has it', () => {
    const watch = new PreviewWatch();
    assert.equal(watch.tick(opening), 'wait');
    assert.equal(watch.tick(unfocused), 'focus');
    assert.equal(watch.tick(unfocused), 'focus');
    for (let i = 0; i < 50; i++) assert.equal(watch.tick(ours), 'wait');
    assert.equal(watch.tick(opening), 'closed');
  });

  test('one slow to open still gets its tries at the keyboard', () => {
    const watch = new PreviewWatch();
    for (let i = 0; i < 25; i++) assert.equal(watch.tick(opening), 'wait');
    for (let i = 0; i < 10; i++) assert.equal(watch.tick(unfocused), 'focus');
    assert.equal(watch.tick(ours), 'wait');
  });

  test('the keyboard lost once more while opening is taken again', () => {
    // As measured: ql 1, 2, 1, 2, 2, 2…
    const watch = new PreviewWatch();
    assert.deepEqual(
      [unfocused, ours, unfocused, ours, ours].map((now) => watch.tick(now)),
      ['focus', 'wait', 'focus', 'wait', 'wait'],
    );
  });

  test('another app taking the keyboard hides the launcher, never stealing it back', () => {
    const watch = new PreviewWatch();
    for (let i = 0; i < 6; i++) watch.tick(ours);
    assert.deepEqual(
      [unfocused, unfocused, unfocused].map((now) => watch.tick(now)),
      ['wait', 'wait', 'hide'],
    );
  });

  test('a moment without it, between two windows of ours, is forgiven', () => {
    const watch = new PreviewWatch();
    for (let i = 0; i < 6; i++) watch.tick(ours);
    watch.tick(unfocused);
    watch.tick(unfocused);
    assert.equal(watch.tick(ours), 'wait');
    assert.equal(watch.tick(unfocused), 'wait');
  });

  test('one that never opens, or never gets the keyboard, ends', () => {
    const steps = (now: typeof ours) => {
      const watch = new PreviewWatch();
      return Array.from({ length: 60 }, () => watch.tick(now));
    };
    assert.ok(steps(opening).includes('closed'));
    assert.ok(steps(unfocused).includes('hide'));
  });
});
