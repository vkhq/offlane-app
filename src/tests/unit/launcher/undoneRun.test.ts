// SPDX-License-Identifier: GPL-3.0-or-later
// A run undone with ⌘Z keeps its card, saying what Undo did as a capture's
// card says it, and the card of the run ⌘Z would undo says so first.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { CARD_WORDS } from 'offlane-core/shared/capture/card';
import {
  type QuickJob,
  quickJobActions,
} from 'offlane-core/shared/launcher/quickJobs';
import { UNDO_KEY_MS, undoNote } from 'offlane-core/shared/launcher/undo';
import {
  keptUndone,
  notUndone,
  UNDO_HINT,
  UNDONE_KEPT,
  undoableRun,
  undoneAfter,
  undoneCard,
  undoneLine,
  type UndoMarks,
  whoseUndo,
  withUndone,
} from '../../../shared/launcher/undoneRun';
import { JobCards } from '../../../renderer/launcher/JobCards';

const NOW = 1_766_000_000_000;

const job = (id: string, extra: Partial<QuickJob> = {}): QuickJob => ({
  id,
  toolId: 'mute-video',
  label: 'clip.mov',
  title: 'Muted clip.mov',
  detail: 'Saved as clip muted.mov (4.2 MB).',
  state: 'done',
  progress: null,
  made: 1,
  endedAt: NOW - 2_000,
  opens: true,
  retry: true,
  ...extra,
});

const draw = (
  jobs: QuickJob[],
  undone: readonly string[] = [],
  undoMarks?: UndoMarks,
) =>
  renderToStaticMarkup(
    createElement(JobCards, {
      jobs,
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
      undone,
      ...(undoMarks && { undoMarks }),
    }),
  );

describe('the run ⌘Z undoes', () => {
  test('is the one that ended last, while ⌘Z still undoes it', () => {
    const older = job('a', { endedAt: NOW - 5_000 });
    const newer = job('b', { endedAt: NOW - 1_000 });
    const running = job('c', { state: 'running', endedAt: undefined });
    assert.deepEqual(undoableRun([newer, older, running], NOW), {
      job: newer,
      until: newer.endedAt! + UNDO_KEY_MS,
    });
    // Past its time, ⌘Z undoes nothing.
    assert.equal(undoableRun([newer], newer.endedAt! + UNDO_KEY_MS + 1), null);
    assert.equal(undoableRun([running], NOW), null);
  });

  test('is none where the last to end saved nothing, or failed', () => {
    // The core undoes the last to end, whatever it was, so an older one
    // isn't named in its place.
    const older = job('a', { endedAt: NOW - 5_000 });
    assert.equal(undoableRun([job('b', { made: 0 }), older], NOW), null);
    assert.equal(
      undoableRun([job('b', { state: 'failed' }), older], NOW),
      null,
    );
  });

  test('its card says ⌘Z undoes it, and no other card does', () => {
    // Drawn by the clock, as the page is.
    const now = Date.now();
    const markup = draw([
      job('b', { endedAt: now - 1_000 }),
      job('a', { endedAt: now - 5_000 }),
    ]);
    assert.equal(markup.split(UNDO_HINT).length - 1, 1);
    const card = markup.slice(markup.indexOf('data-job="b"'));
    assert.ok(card.indexOf(UNDO_HINT) < card.indexOf('data-job="a"'));
    // Long ended: nothing is said.
    assert.doesNotMatch(
      draw([job('b', { endedAt: Date.now() - UNDO_KEY_MS - 1_000 })]),
      new RegExp(UNDO_HINT),
    );
  });
});

describe('a run undone', () => {
  test('says what Undo did in the words a capture’s card uses', () => {
    assert.equal(undoneLine(undoNote(1, 0)), 'Undone: moved to the Trash');
    assert.equal(undoneLine(undoNote(3, 0)), CARD_WORDS.undone(3, 0));
    assert.equal(
      undoneLine(undoNote(2, 1)),
      'Undone: moved 2 files to the Trash. Left 1 file changed since',
    );
    assert.equal(undoneLine(undoNote(2, 1)), CARD_WORDS.undone(2, 1));
  });

  test('is not said where Undo did something else, or nothing', () => {
    assert.equal(undoneLine(undoNote(0, 0)), null);
    assert.equal(undoneLine(undoNote(0, 2)), null);
    // Pad's and the calendar's own undo, and a row brought back.
    assert.equal(undoneLine('Moved to Pad’s Bin'), null);
    assert.equal(undoneLine('Removed from Calendar'), null);
    assert.equal(undoneLine('Brought back'), null);
  });

  test('keeps its card on top, offering only Dismiss', () => {
    const was = job('b');
    const card = undoneCard(was, 'Undone: moved to the Trash');
    assert.equal(card.title, was.title);
    assert.equal(card.detail, 'Undone: moved to the Trash');
    assert.deepEqual(quickJobActions(card), ['dismiss']);
    assert.equal(card.opens, undefined);
    // The core has dropped it; an older card stays under it.
    const older = job('a', { endedAt: NOW - 5_000 });
    assert.deepEqual(withUndone([older], [card]), [card, older]);
    // Drawn once, should the core still list it.
    assert.deepEqual(withUndone([was, older], [card]), [card, older]);
    assert.deepEqual(withUndone([older], []), [older]);
  });

  test('its card says so, and asks ⌘Z of the run before it', () => {
    const card = undoneCard(job('b'), 'Undone: moved to the Trash');
    const older = job('a', {
      endedAt: Date.now() - 3_000,
      detail: 'Saved as older.mov (1 MB).',
    });
    const markup = draw(withUndone([older], [card]), [card.id]);
    assert.match(markup, /Undone: moved to the Trash/);
    assert.doesNotMatch(markup, /Saved as clip muted/);
    // The core now undoes the one before it, still in its time.
    const before = markup.slice(markup.indexOf('data-job="a"'));
    assert.match(before, new RegExp(UNDO_HINT));
    assert.equal(markup.split(UNDO_HINT).length - 1, 1);
  });

  test('a second ⌘Z keeps the first one’s card, under its own', () => {
    const first = job('c', { endedAt: NOW - 1_000 });
    const second = job('b', { endedAt: NOW - 2_000 });
    const third = job('a', { endedAt: NOW - 3_000 });
    const core = [first, second, third];
    // ⌘Z undoes the newest; the core drops its card.
    let undone = keptUndone([], undoneCard(first, CARD_WORDS.undone(1, 0)));
    let ids = undone.map(({ id }) => id);
    assert.equal(undoableRun(notUndone(core, ids), NOW)?.job.id, 'b');
    // Again: the run before it, and both cards stay, newest on top.
    undone = keptUndone(undone, undoneCard(second, CARD_WORDS.undone(2, 0)));
    ids = undone.map(({ id }) => id);
    assert.deepEqual(ids, ['b', 'c']);
    assert.deepEqual(
      withUndone([third], undone).map(({ id, detail }) => [id, detail]),
      [
        ['b', CARD_WORDS.undone(2, 0)],
        ['c', CARD_WORDS.undone(1, 0)],
        ['a', third.detail],
      ],
    );
    assert.equal(undoableRun(notUndone(core, ids), NOW)?.job.id, 'a');
  });

  test('only the last few are kept, and a run undone twice shows once', () => {
    let undone: QuickJob[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      undone = keptUndone(undone, undoneCard(job(id), 'Undone'));
    }
    assert.equal(UNDONE_KEPT, 3);
    assert.deepEqual(
      undone.map(({ id }) => id),
      ['e', 'd', 'c'],
    );
    undone = keptUndone(undone, undoneCard(job('c'), 'Undone again'));
    assert.deepEqual(
      undone.map(({ id, detail }) => [id, detail]),
      [
        ['c', 'Undone again'],
        ['e', 'Undone'],
        ['d', 'Undone'],
      ],
    );
  });

  test('drawn together, each undone card says so and none asks ⌘Z', () => {
    const first = undoneCard(job('c'), CARD_WORDS.undone(1, 0));
    const second = undoneCard(job('b'), CARD_WORDS.undone(2, 0));
    const markup = draw(withUndone([], [second, first]), ['b', 'c']);
    assert.match(markup, new RegExp(CARD_WORDS.undone(1, 0)));
    assert.match(markup, new RegExp(CARD_WORDS.undone(2, 0)));
    assert.equal(markup.split(UNDO_HINT).length - 1, 0);
  });

  test('an Undo that answers after the panel hid adds no card', () => {
    const run = job('a');
    const said = undoNote(1, 0);
    // Answered while the panel still shows: the run keeps its card.
    assert.deepEqual(
      undoneAfter([], run, said, true).map(({ id, detail }) => [id, detail]),
      [['a', CARD_WORDS.undone(1, 0)]],
    );
    // The panel hid meanwhile and forgot its cards: none comes back with
    // the next show.
    assert.deepEqual(undoneAfter([], run, said, false), []);
    // Nothing undone, or no run it was pressed for: nothing changes.
    const kept = [undoneCard(job('b'), CARD_WORDS.undone(1, 0))];
    assert.equal(undoneAfter(kept, run, undoNote(0, 0), true), kept);
    assert.equal(undoneAfter(kept, undefined, said, true), kept);
  });
});

describe('whose ⌘Z it is, and the card saying so', () => {
  const marks = (over: Partial<UndoMarks> = {}): UndoMarks => ({
    typed: false,
    editedAt: 0,
    hiddenAt: null,
    ...over,
  });

  test('a run that ended after the last keystroke: ⌘Z undoes it, and its card says so', () => {
    // "mp3" typed, ↵, and the run ended 2 s later.
    const typedAt = 1_000_000;
    const now = typedAt + 4_000;
    const run = job('r1', { endedAt: typedAt + 2_000 });
    const facts = marks({ editedAt: typedAt });
    const whose = whoseUndo([run], facts, now);
    assert.equal(whose.is, 'run');
    assert.equal(whose.job?.id, 'r1');
    // The hint and the key agree, as one function decides both.
    assert.equal(undoableRun([run], now) !== null, whose.is === 'run');
    // So with the text still in the field.
    assert.equal(whoseUndo([run], { ...facts, typed: true }, now).is, 'run');
  });

  test('typing after the run ended: ⌘Z is the field’s, and the card says nothing', () => {
    const run = job('r1', { endedAt: NOW - 3_000 });
    const typed = marks({ typed: true, editedAt: NOW - 1_000 });
    assert.equal(whoseUndo([run], typed, NOW).is, 'field');
    // The field emptied again: still the field's, for its time.
    assert.equal(whoseUndo([run], { ...typed, typed: false }, NOW).is, 'field');
    const at = Date.now();
    const markup = draw(
      [job('r1', { endedAt: at - 3_000 })],
      [],
      marks({ typed: true, editedAt: at - 1_000 }),
    );
    assert.doesNotMatch(markup, new RegExp(UNDO_HINT));
  });

  test('a row hidden after the run ended: ⌘Z brings the row back, and the card says nothing', () => {
    const run = job('r1', { endedAt: NOW - 3_000 });
    const hidden = marks({
      typed: true,
      editedAt: NOW - 5_000,
      hiddenAt: NOW - 1_000,
    });
    const whose = whoseUndo([run], hidden, NOW);
    assert.equal(whose.is, 'launcher');
    assert.equal(whose.job, null);
    const at = Date.now();
    const markup = draw(
      [job('r1', { endedAt: at - 3_000 })],
      [],
      marks({ typed: true, editedAt: at - 5_000, hiddenAt: at - 1_000 }),
    );
    assert.doesNotMatch(markup, new RegExp(UNDO_HINT));
  });

  test('a run that ended after a row hidden: the core brings the row back first, while it can', () => {
    const hiddenAt = NOW - 2_000;
    const run = job('r1', { endedAt: NOW - 1_000 });
    const facts = marks({ editedAt: NOW - 20_000, hiddenAt });
    const whose = whoseUndo([run], facts, NOW);
    assert.equal(whose.is, 'launcher');
    // Then the hide's time is up, and the run's isn't: ⌘Z undoes the run.
    assert.equal(whose.changesAt, hiddenAt + UNDO_KEY_MS + 1);
    const later = whoseUndo([run], facts, hiddenAt + UNDO_KEY_MS + 1);
    assert.equal(later.is, 'run');
    assert.equal(later.changesAt, NOW - 1_000 + UNDO_KEY_MS + 1);
    // Or ⌘Z brought the row back: the hide is gone, and the run is next.
    assert.equal(whoseUndo([run], { ...facts, hiddenAt: null }, NOW).is, 'run');
  });

  test('says when it next changes: as the run’s time runs out', () => {
    const run = job('r1', { endedAt: NOW - 2_000 });
    const whose = whoseUndo([run], marks(), NOW);
    assert.equal(whose.is, 'run');
    assert.equal(whose.changesAt, NOW - 2_000 + UNDO_KEY_MS + 1);
    const after = whoseUndo([run], marks(), NOW - 2_000 + UNDO_KEY_MS + 1);
    assert.equal(after.is, 'launcher');
    assert.equal(after.changesAt, null);
  });

  test('the card says ⌘Z undoes it exactly when the key would', () => {
    const at = Date.now();
    const cases: UndoMarks[] = [
      marks(),
      marks({ typed: true, editedAt: at - 4_000 }),
      marks({ typed: true, editedAt: at - 500 }),
      marks({ hiddenAt: at - 500 }),
      marks({ hiddenAt: at - 2_500 }),
    ];
    const jobs = [job('r1', { endedAt: at - 2_000 })];
    for (const facts of cases) {
      const hinted = new RegExp(UNDO_HINT).test(draw(jobs, [], facts));
      assert.equal(hinted, whoseUndo(jobs, facts, Date.now()).is === 'run');
    }
  });
});
