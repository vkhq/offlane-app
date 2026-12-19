import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  backspaceStep,
  type EscapeState,
  escapeStep,
  tabStep,
  textAfterLetGo,
} from '../../shared/launcher/escape';
import { ESCAPE_KEY, escapeDoes } from 'offlane-core/shared/launcher/panel';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  checkRelease,
  heldAnnouncement,
  type HeldState,
  nothingMatches,
} from 'offlane-core/shared/launcher/held';

const nothing: EscapeState = {
  panel: false,
  view: false,
  inJobs: false,
  text: '',
  held: false,
};

/** Every Esc from `state` until the launcher hides, each one changing what
 *  it stepped back from. */
function ladder(state: EscapeState): string[] {
  const steps: string[] = [];
  let now = { ...state };
  for (;;) {
    const step = escapeStep(now);
    steps.push(step);
    if (step === 'hide') return steps;
    if (step === 'close-panel') now = { ...now, panel: false };
    if (step === 'back') now = { ...now, view: false };
    if (step === 'to-field') now = { ...now, inJobs: false };
    if (step === 'clear-text') now = { ...now, text: '' };
    if (step === 'stop-adding') now = { ...now, adding: false };
    if (step === 'let-go') now = { ...now, held: false };
  }
}

describe('Esc steps back one thing at a time', () => {
  test('with everything open: panel, text, view, what is held, launcher', () => {
    assert.deepEqual(
      ladder({ ...nothing, panel: true, view: true, text: 'x', held: true }),
      ['close-panel', 'clear-text', 'back', 'let-go', 'hide'],
    );
  });

  test('set to close, nothing is cleared: a view is left, then it hides', () => {
    const close = { ...nothing, key: 'close' as const };
    assert.deepEqual(ladder({ ...close, text: 'x', held: true }), ['hide']);
    assert.deepEqual(ladder({ ...close, view: true, text: 'x' }), [
      'back',
      'hide',
    ]);
    assert.deepEqual(
      ladder({ ...close, panel: true, inJobs: true, adding: true }),
      ['close-panel', 'hide'],
    );
    assert.deepEqual(ladder({ ...close, toolFirst: true }), ['hide']);
    // Said outright, clearing first is what it does unless told.
    assert.deepEqual(
      ladder({ ...nothing, key: 'clear-first', text: 'x', held: true }),
      ladder({ ...nothing, text: 'x', held: true }),
    );
  });

  test('agrees with the core, which decides it for every launcher', () => {
    const same: Record<string, string> = {
      'close-menu': 'close-panel',
      clear: 'clear-text',
      pop: 'back',
      release: 'let-go',
      hide: 'hide',
    };
    for (const key of ESCAPE_KEY) {
      for (const panel of [false, true]) {
        for (const view of [false, true]) {
          for (const text of ['', 'x']) {
            for (const held of [false, true]) {
              assert.equal(
                escapeStep({ ...nothing, key, panel, view, text, held }),
                same[
                  escapeDoes(key, {
                    menuOpen: panel,
                    views: view ? 1 : 0,
                    query: text,
                    held,
                  })
                ],
                JSON.stringify({ key, panel, view, text, held }),
              );
            }
          }
        }
      }
    }
  });

  test('with the keys on a job card, they come back to the field first', () => {
    assert.deepEqual(ladder({ ...nothing, inJobs: true, held: true }), [
      'to-field',
      'let-go',
      'hide',
    ]);
    assert.deepEqual(ladder({ ...nothing, inJobs: true, text: 'x' }), [
      'to-field',
      'clear-text',
      'hide',
    ]);
  });

  test('each rung alone, and none', () => {
    assert.deepEqual(ladder(nothing), ['hide']);
    assert.deepEqual(ladder({ ...nothing, text: ' ' }), ['clear-text', 'hide']);
    assert.deepEqual(ladder({ ...nothing, held: true }), ['let-go', 'hide']);
    assert.deepEqual(ladder({ ...nothing, panel: true }), [
      'close-panel',
      'hide',
    ]);
    assert.deepEqual(ladder({ ...nothing, view: true }), ['back', 'hide']);
  });

  test('adding files: the text, then back to what is held', () => {
    assert.deepEqual(
      ladder({ ...nothing, text: 'demo', held: true, adding: true }),
      ['clear-text', 'stop-adding', 'let-go', 'hide'],
    );
  });

  test('the text is never let go of with what is held', () => {
    assert.equal(
      escapeStep({ ...nothing, text: 'a', held: true }),
      'clear-text',
    );
  });
});

test('⌫ takes off the last file only with nothing typed, and not held down', () => {
  assert.equal(
    backspaceStep({ text: '', held: true, repeat: false }),
    'drop-last',
  );
  assert.equal(backspaceStep({ text: '', held: true, repeat: true }), null);
  assert.equal(backspaceStep({ text: 'a', held: true, repeat: false }), null);
  assert.equal(backspaceStep({ text: '', held: false, repeat: false }), null);
});

test('a request to let go is checked', () => {
  assert.equal(checkRelease({}), false);
  assert.equal(checkRelease({ last: true }), true);
  for (const bad of [null, 'x', [], { last: 1 }, { last: true, more: 1 }]) {
    assert.throws(() => checkRelease(bad), /Not a request/);
  }
});

test('what is said of what is held', () => {
  const state: HeldState = {
    id: 'h1',
    what: 'files',
    origin: 'finder',
    label: '3 videos',
    kind: 'video',
    count: 3,
    rows: Array.from({ length: 8 }, (_, i) => ({
      id: `held:h1:t${i}`,
      title: 'T',
      section: 'adjust',
      does: 'open',
    })),
  };
  assert.equal(heldAnnouncement(state), 'Holding 3 videos. 8 actions.');
  assert.equal(
    heldAnnouncement({ ...state, rows: state.rows.slice(0, 1), note: 'N.' }),
    'Holding 3 videos. N. 1 action.',
  );
  assert.equal(
    nothingMatches(' zz ', state),
    'Nothing matches “zz” for these files',
  );
  assert.equal(
    nothingMatches('zz', { ...state, count: 1 }),
    'Nothing matches “zz” for this file',
  );
});

describe('⇥ and ⇧⇥', () => {
  const row = (source: LauncherItem['source'], actions = ['open']) =>
    ({ id: `${source}:x`, source, title: 'x', actions }) as LauncherItem;
  const at = (item: LauncherItem | undefined, more = {}) =>
    tabStep({ shift: false, item, held: false, jobs: false, ...more });

  test('on a file or an output, ⇥ holds it', () => {
    assert.equal(at(row('file')), 'hold');
    assert.equal(at(row('output'), { jobs: true }), 'hold');
  });

  test('a quicklink is filled in, as before', () => {
    assert.equal(
      at(row('quicklink', ['open', 'fill']), { jobs: true }),
      'fill',
    );
  });

  test('on an app or a command, the job cards, or nothing', () => {
    assert.equal(at(row('app')), 'stay');
    assert.equal(at(row('command'), { jobs: true }), 'jobs');
    assert.equal(at(undefined), 'stay');
    // A row offered for what is held goes to the job cards too.
    assert.equal(at(row('held', ['do']), { held: true, jobs: true }), 'jobs');
  });

  test('a tool that takes files is picked first, with nothing held', () => {
    const takes = { takesFiles: true };
    assert.equal(at(row('tool'), takes), 'tool-first');
    assert.equal(at(row('tool'), { ...takes, held: true }), 'stay');
    assert.equal(at(row('tool'), { ...takes, toolFirst: true }), 'stay');
    // One that takes none goes to the job cards, or does nothing.
    assert.equal(at(row('tool')), 'stay');
    assert.equal(at(row('tool'), { jobs: true }), 'jobs');
  });

  test('a tool that takes its files only on its page says so', () => {
    const onPage = { filesOnPage: true };
    assert.equal(at(row('tool'), onPage), 'page-files');
    // The job cards are still reached from its row, as from any other.
    assert.equal(at(row('tool'), { ...onPage, jobs: true }), 'jobs');
    // Only where another tool would be picked first.
    assert.equal(at(row('tool'), { ...onPage, held: true }), 'stay');
    assert.equal(at(row('tool'), { ...onPage, toolFirst: true }), 'stay');
    assert.equal(at(row('app'), onPage), 'stay');
    // A tool that names its kinds is picked first, whatever else is said.
    assert.equal(
      at(row('tool'), { ...onPage, takesFiles: true }),
      'tool-first',
    );
    assert.equal(
      tabStep({
        shift: true,
        item: row('tool'),
        held: false,
        jobs: false,
        ...onPage,
      }),
      'stay',
    );
  });

  test('⇧⇥ lets go, and only of something held', () => {
    assert.equal(
      tabStep({ shift: true, item: row('file'), held: true, jobs: true }),
      'let-go',
    );
    assert.equal(
      tabStep({ shift: true, item: row('file'), held: false, jobs: true }),
      'stay',
    );
  });

  test('nothing typed is lost by letting go', () => {
    assert.equal(textAfterLetGo('', 'demo'), 'demo');
    assert.equal(textAfterLetGo(' ', 'demo'), 'demo');
    assert.equal(textAfterLetGo('comp', 'demo'), 'comp');
    assert.equal(textAfterLetGo('', ''), '');
  });
});
