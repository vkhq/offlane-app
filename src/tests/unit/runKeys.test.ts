import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  barStep,
  focusBackTo,
  focusResultNow,
  RESULT_FOCUS,
  resultFocusSpent,
  revealResultNow,
  focusRunOnOpen,
  isRunKey,
  type KeyPress,
  mustChoose,
} from '../../renderer/toolkit/runKeys';
import type { Options } from 'offlane-core/shared/tools';

const press = (over: Partial<KeyPress> = {}): KeyPress => ({
  key: 'Enter',
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  ...over,
});

describe('⌘↵ on a tool’s page', () => {
  test('runs it once, from anywhere', () => {
    assert.equal(isRunKey(press(), false), true);
  });

  test('not held down, nor with another key, nor plain ↵', () => {
    assert.equal(isRunKey(press({ repeat: true }), false), false);
    assert.equal(isRunKey(press({ shiftKey: true }), false), false);
    assert.equal(isRunKey(press({ altKey: true }), false), false);
    assert.equal(isRunKey(press({ ctrlKey: true }), false), false);
    assert.equal(isRunKey(press({ metaKey: false }), false), false);
    assert.equal(isRunKey(press({ key: 'k' }), false), false);
  });

  test('not while something is open over the page, or a field took it', () => {
    assert.equal(isRunKey(press(), true), false);
    assert.equal(isRunKey(press({ defaultPrevented: true }), false), false);
    assert.equal(isRunKey(press({ isComposing: true }), false), false);
  });
});

describe('the button takes the focus on opening', () => {
  const all = {
    opened: true,
    ready: true,
    locked: false,
    blocked: false,
    editor: false,
    choose: false,
  };

  test('opened with its files and nothing to choose', () => {
    assert.equal(focusRunOnOpen(all), true);
  });

  test('not otherwise', () => {
    for (const key of ['locked', 'blocked', 'editor', 'choose'] as const) {
      assert.equal(focusRunOnOpen({ ...all, [key]: true }), false, key);
    }
    for (const key of ['opened', 'ready'] as const) {
      assert.equal(focusRunOnOpen({ ...all, [key]: false }), false, key);
    }
  });

  test('a file an option asks for is to be chosen first', () => {
    const options: Options = {
      audio: { kind: 'file', label: 'Audio', accept: 'audio/*' },
      mix: { kind: 'toggle', label: 'Mix', value: false },
    };
    assert.equal(mustChoose(options, { audio: '', mix: false }), true);
    assert.equal(mustChoose(options, { audio: 'song.mp3', mix: false }), false);
    assert.equal(mustChoose({ mix: options.mix }, { mix: true }), false);
  });
});

describe('the keyboard on a tool’s page', () => {
  test('← and → move along the options bar, round from either end', () => {
    assert.equal(barStep('ArrowRight', 0, 3), 1);
    assert.equal(barStep('ArrowRight', 2, 3), 0);
    assert.equal(barStep('ArrowLeft', 0, 3), 2);
    assert.equal(barStep('Home', 2, 3), 0);
    assert.equal(barStep('End', 0, 3), 2);
  });

  test('other keys, and keys from outside the bar, are left alone', () => {
    assert.equal(barStep('ArrowDown', 0, 3), null);
    assert.equal(barStep('ArrowRight', -1, 3), null);
    assert.equal(barStep('ArrowRight', 0, 0), null);
  });

  test('the first result takes the focus once a run ends, if it is free', () => {
    const now = { pending: true, settled: true, focusFree: true };
    assert.equal(focusResultNow(now), true);
    assert.equal(focusResultNow({ ...now, settled: false }), false);
    // Someone put the focus somewhere: it stays there.
    assert.equal(focusResultNow({ ...now, focusFree: false }), false);
    assert.equal(focusResultNow({ ...now, pending: false }), false);
  });

  test('a run’s wait to move the focus ends with the run, moved or not', () => {
    // The focus was elsewhere as the run ended: it is not taken later,
    // the next time it is free, for an older run's card.
    assert.equal(resultFocusSpent({ pending: true, settled: true }), true);
    assert.equal(resultFocusSpent({ pending: true, settled: false }), false);
    assert.equal(resultFocusSpent({ pending: false, settled: true }), false);
  });

  test('a result’s menu and the page’s offer on it never take the focus', () => {
    // Play, then its own action, as before.
    assert.equal(RESULT_FOCUS[0], 'button[aria-label="Play"]');
    assert.match(RESULT_FOCUS[1], /^\[data-result-action\]/);
    const other = RESULT_FOCUS[RESULT_FOCUS.length - 1];
    assert.match(other, /:not\(\[data-result-menu\]\)/);
    assert.match(other, /:not\(\[data-result-help\]\)/);
    for (const selector of RESULT_FOCUS) {
      assert.doesNotMatch(selector, /More actions/);
    }
  });

  test('with nothing on its result to take it, the focus goes back', () => {
    const element = (
      connected: boolean,
      ...marks: string[]
    ): { isConnected: boolean; matches: (selector: string) => boolean } => ({
      isConnected: connected,
      matches: (selector) => marks.includes(selector),
    });
    // An option it was on, still there and enabled again.
    const field = element(true);
    assert.equal(focusBackTo(field, null), field);
    // The run button, gone as it ran: the one drawn anew in its place.
    const pressed = element(false, '[data-run-button]');
    const drawn = element(true, '[data-run-button]');
    assert.equal(focusBackTo(pressed, drawn), drawn);
    assert.equal(focusBackTo(pressed, null), null);
    // Anything else gone, or still disabled: left where it is.
    assert.equal(focusBackTo(element(false), drawn), null);
    assert.equal(focusBackTo(element(true, ':disabled'), drawn), null);
    // It was nowhere: it stays nowhere.
    assert.equal(focusBackTo(null, drawn), null);
  });

  test('the first result is brought into view once a run ends', () => {
    assert.equal(revealResultNow({ pending: true, settled: true }), true);
    // Still under way, or not a run started here: left where it is.
    assert.equal(revealResultNow({ pending: true, settled: false }), false);
    assert.equal(revealResultNow({ pending: false, settled: true }), false);
  });
});
