// SPDX-License-Identifier: GPL-3.0-or-later
// A run undone with ⌘Z keeps its card, saying what Undo did as a capture's
// card says it; a few are kept, newest first.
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
  runToUndo,
  UNDONE_KEPT,
  undoableRun,
  undoneAfter,
  undoneCard,
  undoneLine,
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

const draw = (jobs: QuickJob[]) =>
  renderToStaticMarkup(
    createElement(JobCards, {
      jobs,
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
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

  test('no card says ⌘Z undoes it: ⌘Z is the field’s or the launcher’s as before', () => {
    // Drawn by the clock, as the page is, with a run ⌘Z would undo.
    const now = Date.now();
    const markup = draw([
      job('b', { endedAt: now - 1_000 }),
      job('a', { endedAt: now - 5_000 }),
    ]);
    assert.doesNotMatch(markup, /⌘Z/);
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

  test('its card says so, and ⌘Z undoes the run before it next', () => {
    const card = undoneCard(job('b'), 'Undone: moved to the Trash');
    const older = job('a', {
      endedAt: Date.now() - 3_000,
      detail: 'Saved as older.mov (1 MB).',
    });
    const markup = draw(withUndone([older], [card]));
    assert.match(markup, /Undone: moved to the Trash/);
    assert.doesNotMatch(markup, /Saved as clip muted/);
    // The core now undoes the one before it, still in its time.
    assert.equal(
      undoableRun(notUndone([older], [card.id]), Date.now())?.job.id,
      'a',
    );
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

  test('drawn together, each undone card says so', () => {
    const first = undoneCard(job('c'), CARD_WORDS.undone(1, 0));
    const second = undoneCard(job('b'), CARD_WORDS.undone(2, 0));
    const markup = draw(withUndone([], [second, first]));
    assert.match(markup, new RegExp(CARD_WORDS.undone(1, 0)));
    assert.match(markup, new RegExp(CARD_WORDS.undone(2, 0)));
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

  test('a second ⌘Z before the page hears of the first is for the run before', () => {
    const newer = job('b', { endedAt: NOW - 1_000 });
    const older = job('a', { endedAt: NOW - 3_000 });
    // ⌘Z for the newer run; the core undoes it and drops its card, but the
    // page still lists it when ⌘Z is pressed again.
    const pressedFor: string[] = [];
    const first = runToUndo([newer, older], pressedFor, NOW);
    assert.equal(first?.id, 'b');
    pressedFor.push('b');
    // The core now takes the older run: so does the page, so that the card
    // saying "Undone" is the one of the run the core moved to the Trash.
    assert.equal(runToUndo([newer, older], pressedFor, NOW)?.id, 'a');
    assert.equal(runToUndo([older], pressedFor, NOW)?.id, 'a');
  });
});
