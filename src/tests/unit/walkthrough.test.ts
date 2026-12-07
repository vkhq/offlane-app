import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  afterStep,
  afterTry,
  newWalkthrough,
  skipped,
  startingWalkthrough,
  WALK_STEPS,
  walkthroughView,
} from 'offlane-core/shared/launcher/walkthrough';
import {
  cardKeyStep,
  hotkeyAnswer,
  hotkeyPatch,
  pageKeyStep,
  walkPlace,
} from '../../shared/launcher/walkthrough';

const facts = { hidden: false, hotkey: 'Alt+Space', accessibility: 'unasked' };
/** The step drawn for what is kept, as the core says it. */
const viewOf = (
  kept: ReturnType<typeof newWalkthrough>,
  more: Partial<typeof facts> = {},
) => walkthroughView({ kept, ...facts, ...more } as never);

describe('the walkthrough the page is given', () => {
  test('is shown once: after its last button, never again', () => {
    let kept = newWalkthrough();
    const shown: string[] = [];
    for (const step of WALK_STEPS) {
      shown.push(viewOf(kept)?.step ?? 'none');
      kept = afterStep(kept, step);
    }
    assert.deepEqual(shown, ['hotkey', 'accessibility', 'try']);
    assert.equal(viewOf(kept), null);
    // Nothing done later brings it back.
    assert.equal(viewOf(afterTry(kept, 'app')), null);
    assert.equal(viewOf(afterStep(kept, 'hotkey')), null);
  });

  test('skipping marks it done, at whichever step', () => {
    for (const step of WALK_STEPS) {
      const kept = skipped({ ...newWalkthrough(), step });
      assert.equal(kept.done, true);
      assert.equal(viewOf(kept), null);
    }
  });

  test('is never shown in the tests’ hidden mode', () => {
    assert.equal(viewOf(newWalkthrough(), { hidden: true }), null);
    assert.equal(
      viewOf({ ...newWalkthrough(), step: 'try' }, { hidden: true }),
      null,
    );
  });

  test('is not shown to someone who used the launcher before it existed', () => {
    assert.equal(viewOf(startingWalkthrough(4)), null);
    assert.equal(viewOf(startingWalkthrough(0))?.step, 'hotkey');
  });

  test('each step carries what the page draws, and nothing of another’s', () => {
    const hotkey = viewOf(newWalkthrough());
    assert.equal(hotkey?.hotkey?.shown, '⌥Space');
    assert.ok((hotkey?.hotkey?.freeing.steps.length ?? 0) > 0);
    assert.equal(hotkey?.accessibility, undefined);
    assert.equal(hotkey?.tries, undefined);
    const access = viewOf({ ...newWalkthrough(), step: 'accessibility' });
    assert.equal(access?.accessibility, 'unasked');
    assert.equal(access?.hotkey, undefined);
    const tries = viewOf({
      ...newWalkthrough(),
      step: 'try',
      tried: ['sum'],
    });
    assert.deepEqual(
      tries?.tries?.map(({ id, done }) => [id, done]),
      [
        ['app', false],
        ['sum', true],
        ['tool', false],
      ],
    );
    assert.equal(tries?.next, 'Done');
  });
});

describe('where a step is drawn', () => {
  const at = (step: string, view = false, held = false) =>
    walkPlace({ walkthrough: { step } as never, view, held });

  test('nowhere once it is done', () => {
    assert.equal(
      walkPlace({ walkthrough: null, view: false, held: false }),
      null,
    );
  });

  test('the hotkey and Accessibility take the panel; trying is a card', () => {
    assert.equal(at('hotkey'), 'page');
    assert.equal(at('accessibility'), 'page');
    assert.equal(at('try'), 'card');
  });

  test('a view over the search hides it', () => {
    for (const step of WALK_STEPS) assert.equal(at(step, true), null, step);
    assert.equal(at('try', true, true), null);
  });

  test('something held is seen instead of a step that has the panel', () => {
    assert.equal(at('hotkey', false, true), null);
    assert.equal(at('accessibility', false, true), null);
    // The card stays: a tool used on the file is ticked on it.
    assert.equal(at('try', false, true), 'card');
  });
});

describe('a hotkey pressed in the walkthrough', () => {
  test('is the only setting it changes', () => {
    assert.deepEqual(hotkeyPatch('Command+Space'), { hotkey: 'Command+Space' });
    assert.deepEqual(Object.keys(hotkeyPatch('F5')), ['hotkey']);
  });

  test('anything that isn’t a hotkey is refused', () => {
    for (const sent of [
      'Space',
      'Shift+A',
      'Alt+Command+L',
      'Command+Command+L',
      'Command+',
      '',
      `Command+${'A'.repeat(64)}`,
      { hotkey: 'Command+Space' },
      { enabled: false },
      ['Command+Space'],
      null,
      undefined,
      7,
      true,
    ]) {
      assert.throws(() => hotkeyPatch(sent), /Not a hotkey/, String(sent));
    }
  });

  test('the page is told it was set, and nothing more of the settings', () => {
    const state = {
      hotkey: 'Command+Space',
      enabled: true,
      scriptsFolder: '/Users/someone/Scripts',
    };
    assert.deepEqual(hotkeyAnswer(state), { set: true });
  });

  test('one that couldn’t be had is named, with the one that still works', () => {
    assert.deepEqual(
      hotkeyAnswer({ hotkey: 'Control+Alt+Space', rejected: 'Command+Space' }),
      {
        set: false,
        note: '⌘Space is in use by another app, or macOS refused it. ⌃⌥Space still works.',
      },
    );
  });
});

describe('keys while a step has the panel', () => {
  const press = (key: string, more: object = {}) =>
    pageKeyStep({
      key,
      plain: true,
      repeat: false,
      recording: false,
      onButton: false,
      ...more,
    });

  test('↵ moves on, and Esc hides the launcher', () => {
    assert.equal(press('Enter'), 'next');
    assert.equal(press('Escape'), 'hide');
    assert.equal(press('a'), null);
    assert.equal(press('Tab'), null);
  });

  test('↵ on a button is that button’s', () => {
    assert.equal(press('Enter', { onButton: true }), null);
    assert.equal(press('Escape', { onButton: true }), 'hide');
  });

  test('while a hotkey is waited for, Esc only stops the wait', () => {
    assert.equal(press('Escape', { recording: true }), 'stop-recording');
    assert.equal(press('Enter', { recording: true }), null);
  });

  test('held down, or with a modifier, a key does nothing', () => {
    assert.equal(press('Enter', { repeat: true }), null);
    assert.equal(press('Escape', { repeat: true }), null);
    assert.equal(press('Enter', { plain: false }), null);
    assert.equal(press('Escape', { plain: false }), null);
  });
});

describe('keys on the card’s buttons', () => {
  const press = (key: string, more: object = {}) =>
    cardKeyStep({
      key,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      ...more,
    });

  test('arrows go between the buttons, up, and back to the field', () => {
    assert.equal(press('ArrowLeft'), 'left');
    assert.equal(press('ArrowRight'), 'right');
    assert.equal(press('ArrowUp'), 'above');
    assert.equal(press('ArrowDown'), 'to-field');
    assert.equal(press('Escape'), 'to-field');
  });

  test('typing lands in the search field', () => {
    assert.equal(press('a'), 'type');
    assert.equal(press('7'), 'type');
    assert.equal(press('Backspace'), 'type');
  });

  test('↵ and Space press the button, and Tab is left alone', () => {
    assert.equal(press('Enter'), null);
    assert.equal(press(' '), null);
    assert.equal(press('Tab'), null);
    assert.equal(press('Shift'), null);
  });

  test('a shortcut is not typing', () => {
    assert.equal(press('k', { metaKey: true }), null);
    assert.equal(press('ArrowUp', { altKey: true }), null);
    assert.equal(press('n', { ctrlKey: true }), null);
  });
});
