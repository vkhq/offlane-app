// SPDX-License-Identifier: GPL-3.0-or-later
// A run undone with ⌘Z keeps its card, saying what Undo did as a capture's
// card says it; a few are kept, newest first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { CARD_WORDS } from 'offlane-core/shared/capture/card';
import {
  type QuickJob,
  quickJobActions,
  quickJobTitles,
} from 'offlane-core/shared/launcher/quickJobs';
import { undoneNote } from 'offlane-core/shared/launcher/quickAdd';
import {
  type FinishedRun,
  finishedItem,
} from 'offlane-core/shared/launcher/finished';
import {
  UNDO_KEY_MS,
  type UndoNext,
  undoNote,
} from 'offlane-core/shared/launcher/undo';
import {
  keptUndone,
  lateRowOffersUndo,
  olderThan,
  notUndone,
  placeKept,
  type RunCard,
  runToUndo,
  TOO_LATE_FOR_KEY,
  TOO_LATE_TO_UNDO,
  tooLateToUndo,
  UNDONE_KEPT,
  undoableRun,
  undoAnswered,
  undoneAfter,
  undoneCard,
  undoneLine,
  undoNoteOf,
  undoneRow,
  type UndoneRow,
  withUndone,
} from '../../../shared/launcher/undoneRun';
import {
  type FooterNote,
  noteTime,
  saidAfresh,
  SLOW_NOTE_LEAST_MS,
} from '../../../shared/launcher/footerNote';
import { JobCards } from '../../../renderer/launcher/JobCards';
import { Check, Undo2 } from '../../../renderer/components/icons';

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

const draw = (jobs: RunCard[]) =>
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

  test('no card says ⌘Z undoes it by the page’s own clock: only as the core names the run', () => {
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
      'Undone: moved 2 files to the Trash. 1 file has changed since the run, so it was left.',
    );
    assert.equal(undoneLine(undoNote(2, 1)), CARD_WORDS.undone(2, 1));
    assert.equal(
      undoneLine(undoNote(1, 2)),
      'Undone: moved 1 file to the Trash. 2 files have changed since the run, so they were left.',
    );
  });

  test('says what was left in the core’s own words, its name too', () => {
    // The one file left is named as the core names it, never said again
    // another way here.
    const said = undoNote(2, 1, 'clip muted.mov');
    assert.equal(
      said,
      'Moved 2 files to the Trash. “clip muted.mov” has changed since the run, so it was left.',
    );
    assert.equal(
      undoneLine(said, job('a', { made: 3 })),
      'Undone: moved 2 files to the Trash. “clip muted.mov” has changed since the run, so it was left.',
    );
    // A name with a stop or quotes in it is still the core's line.
    assert.equal(
      undoneLine(undoNote(1, 1, 'Dr. “Who”.mov')),
      'Undone: moved 1 file to the Trash. “Dr. “Who”.mov” has changed since the run, so it was left.',
    );
  });

  test('is not said where Undo did something else, or nothing', () => {
    assert.equal(undoneLine(undoNote(0, 0)), null);
    assert.equal(undoneLine(undoNote(0, 2)), null);
    assert.equal(undoneLine(undoNote(0, 1, 'clip.mov')), null);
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

  test('a run started after the undo keeps its card on top', () => {
    const was = job('b');
    const older = job('a', { endedAt: NOW - 5_000 });
    // As ⌘Z is pressed, the core lists the run and one older than it.
    const below = olderThan([was, older], 'b');
    assert.deepEqual(below, ['a']);
    const card = undoneCard(was, 'Undone: moved to the Trash', below);
    // Undone: its card where the run's was, over the older one.
    assert.deepEqual(withUndone([older], [card]), [card, older]);
    // A run started since, under way and then ended: on top.
    const newer = job('n', { state: 'running', endedAt: undefined });
    assert.deepEqual(withUndone([newer, older], [card]), [newer, card, older]);
    const done = job('n', { endedAt: NOW + 3_000 });
    assert.deepEqual(withUndone([done, older], [card]), [done, card, older]);
    // With nothing older left, under every newer card.
    assert.deepEqual(withUndone([done], [card]), [done, card]);
  });

  test('a run under way as ⌘Z was pressed stays over the undone card', () => {
    // The core undoes the newest run to end; one started after it, still
    // running, is newer, and keeps its place on top.
    const running = job('r', { state: 'running', endedAt: undefined });
    const was = job('b');
    const older = job('a', { endedAt: NOW - 5_000 });
    const below = olderThan([running, was, older], 'b');
    assert.deepEqual(below, ['a']);
    const card = undoneCard(was, 'Undone: moved to the Trash', below);
    assert.deepEqual(withUndone([running, older], [card]), [
      running,
      card,
      older,
    ]);
    // Two undone in a row stay together, the last undone first, under it.
    const second = undoneCard(older, 'Undone: moved to the Trash', []);
    assert.deepEqual(
      withUndone([running], [second, card]).map(({ id }) => id),
      ['r', 'a', 'b'],
    );
    // A run the page never saw listed has nothing older: none.
    assert.deepEqual(olderThan([older], 'zz'), []);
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
    // Answered while the panel still shows: the run keeps its card, which
    // names the file it saved.
    assert.deepEqual(
      undoneAfter([], run, said, true).map(({ id, detail }) => [id, detail]),
      [['a', 'Undone: clip muted.mov moved to the Trash']],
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

  test('says which file went to the Trash, where the run saved one', () => {
    // Three runs of one tool on one picture, each card titled alike.
    const runs = [1, 2, 3].map((copy) =>
      job(`r${copy}`, {
        toolId: 'rotate-images',
        label: 'look-pic.png',
        title: 'Rotated look-pic.png',
        detail: `Saved as look-pic-rotated (${copy}).png (4.2 MB).`,
      }),
    );
    let undone: RunCard[] = [];
    for (const run of runs) {
      undone = [...undoneAfter(undone, run, undoNote(1, 0), true)];
    }
    assert.deepEqual(
      undone.map(({ detail }) => detail),
      [
        'Undone: look-pic-rotated (3).png moved to the Trash',
        'Undone: look-pic-rotated (2).png moved to the Trash',
        'Undone: look-pic-rotated (1).png moved to the Trash',
      ],
    );
  });

  test('says how many where it saved several, kept some, or names none', () => {
    const named = job('a', { detail: 'Saved as clip muted.mov (4.2 MB).' });
    // Several saved; one kept as it was changed since.
    assert.equal(
      undoneLine(
        undoNote(2, 0),
        job('b', { made: 2, detail: 'Saved as a.mov, b.mov (2 files, 1 MB).' }),
      ),
      CARD_WORDS.undone(2, 0),
    );
    assert.equal(
      undoneLine(undoNote(1, 1), { ...named, made: 2 }),
      CARD_WORDS.undone(1, 1),
    );
    // A note with no size marks no end to the name; and no run at all.
    assert.equal(
      undoneLine(undoNote(1, 0), job('c', { detail: 'Saved as clip.mov.' })),
      CARD_WORDS.undone(1, 0),
    );
    assert.equal(undoneLine(undoNote(1, 0)), CARD_WORDS.undone(1, 0));
    assert.equal(
      undoneLine(undoNote(1, 0), named),
      'Undone: clip muted.mov moved to the Trash',
    );
  });

  test('draws its line whole, never broken at a stop in the name', () => {
    const card = undoneCard(
      job('a'),
      undoneLine(
        undoNote(1, 0),
        job('a', { detail: 'Saved as Dr. Who.mov (61 MB).' }),
      )!,
    );
    const markup = draw([card]);
    assert.match(
      markup,
      /<p class="[^"]*">Undone: Dr\. Who\.mov moved to the Trash<\/p>/,
    );
  });

  test('shows a plain undo arrow, not the tick of a run that ended well', () => {
    const path = (icon: typeof Check) =>
      /<path d="([^"]+)"/.exec(
        renderToStaticMarkup(createElement(icon, {})),
      )![1];
    const glyph = (markup: string) =>
      /<svg [^>]*class="([^"]*)"[^>]*>\s*<path d="([^"]+)"/.exec(markup)!;
    const [, doneClass, donePath] = glyph(draw([job('b')]));
    assert.equal(donePath, path(Check));
    assert.match(doneClass, /\btext-launcher-done\b/);
    const card = undoneCard(job('b'), CARD_WORDS.undone(1, 0));
    assert.equal(card.undone, true);
    const [, undoneClass, undonePath] = glyph(draw([card]));
    assert.equal(undonePath, path(Undo2));
    assert.match(undoneClass, /\btext-launcher-soft\b/);
    assert.doesNotMatch(undoneClass, /\btext-launcher-done\b/);
    // The core's own cards are never drawn as undone.
    assert.equal(withUndone([job('a')], [card])[1].undone, undefined);
  });
});

describe('a run’s row under Just Finished, undone', () => {
  const row = (id: string, extra: Partial<FinishedRun> = {}) =>
    finishedItem({
      id: `${id}0000000-0000-4000-8000-000000000000`,
      title: 'Muted clip.mov',
      detail: 'Saved as clip muted.mov (4.2 MB).',
      state: 'done',
      made: 1,
      endedAt: NOW - 60_000,
      carded: false,
      seen: true,
      retry: false,
      undo: true,
      ...extra,
    });

  test('keeps a row saying what Undo did, as its card would', () => {
    const was = row('b');
    const kept = undoneRow(was, undoNote(1, 0));
    assert.ok(kept, 'a row is kept');
    assert.equal(kept.id, was.id);
    assert.equal(kept.source, 'run');
    assert.equal(kept.title, 'Muted clip.mov');
    assert.equal(kept.subtitle, 'Undone: clip muted.mov moved to the Trash');
    // It made nothing now: Dismiss alone, and it takes no selection.
    assert.deepEqual(kept.actions, ['dismiss']);
    assert.equal(kept.fresh, undefined);
    // Some left: the core's words of what was left and why, as a card's.
    assert.equal(
      undoneRow(
        row('c', { made: 2, detail: 'Saved as a.mov, b.mov (2 files, 1 MB).' }),
        undoNote(1, 1),
      )?.subtitle,
      CARD_WORDS.undone(1, 1),
    );
  });

  test('keeps none where Undo moved nothing, or for a row that isn’t a run’s', () => {
    assert.equal(undoneRow(row('b'), 'Nothing to undo'), null);
    assert.equal(
      undoneRow(row('b'), 'Didn’t undo: 1 file has changed since the run.'),
      null,
    );
    assert.equal(
      undoneRow({ ...row('b'), source: 'file' }, undoNote(1, 0)),
      null,
    );
  });

  test('takes the place of the core’s row, above the rows older than it', () => {
    const newer = row('c');
    const was = row('b');
    const older = row('a');
    const kept = undoneRow(
      was,
      undoNote(1, 0),
      olderThan([newer, was, older], was.id),
    )!;
    // The core has dropped it: it stays between the two.
    assert.deepEqual(
      placeKept<UndoneRow>([newer, older], [kept]).map(({ id }) => id),
      [newer.id, was.id, older.id],
    );
    // Drawn once, should the core still list it, and as the page keeps it.
    const drawn = placeKept<UndoneRow>([newer, was, older], [kept]);
    assert.equal(drawn.length, 3);
    assert.equal(drawn[1].subtitle, kept.subtitle);
    // A few, newest first, as cards are.
    assert.deepEqual(
      keptUndone([kept], undoneRow(newer, undoNote(1, 0))!).map(({ id }) => id),
      [newer.id, was.id],
    );
  });
});

describe('the footer’s note of what ⌘Z did', () => {
  test('where Undo refused, in the core’s own words, it takes reading', () => {
    for (const said of [
      undoNote(0, 0),
      undoNote(0, 1),
      undoNote(0, 2),
      undoNote(0, 1, 'clip muted.mov'),
      undoNote(1, 1),
      undoNote(2, 3),
      undoNote(1, 1, 'clip muted.mov'),
    ]) {
      const note = undoNoteOf(said);
      assert.deepEqual(note, { text: said, slow: true, whole: true }, said);
      assert.ok(noteTime(note) >= SLOW_NOTE_LEAST_MS, said);
    }
  });

  test('anything done whole is a short note: files moved, a row brought back', () => {
    for (const said of [
      undoNote(1, 0),
      undoNote(3, 0),
      // A hidden row shown again, or a command enabled again, as the core
      // answers ⌘Z for them; and what Quick Add added taken back.
      'Shown again',
      'Enabled again',
      undoneNote('reminder'),
      undoneNote('note'),
    ]) {
      assert.deepEqual(undoNoteOf(said), { text: said }, said);
    }
  });

  test('a refusal said again, as by a second ⌘Z, says there is nothing to undo', () => {
    const nothing = { text: 'Nothing to undo', slow: true, whole: true };
    assert.equal(undoNote(0, 0), nothing.text);
    for (const said of [
      undoNote(0, 1),
      undoNote(0, 1, 'photo-rotated (2).jpg'),
      undoNote(0, 3),
    ]) {
      const first = undoNoteOf(said);
      assert.equal(first.text, said);
      // The second ⌘Z, as the first's note still shows: never the same
      // note again, which the footer and VoiceOver would leave unsaid.
      assert.deepEqual(undoNoteOf(said, first), nothing, said);
      // Once that note has gone, the refusal is said in full again.
      assert.deepEqual(undoNoteOf(said, null), first, said);
      assert.deepEqual(undoNoteOf(said, { text: 'Copied' }), first, said);
    }
    // Undo answering nothing at all says so too.
    assert.deepEqual(undoNoteOf(''), nothing);
    assert.deepEqual(undoNoteOf('  ', { text: 'Copied' }), nothing);
    // What was done is said as it is, whatever note shows.
    assert.deepEqual(undoNoteOf(undoNote(1, 0), { text: undoNote(1, 0) }), {
      text: undoNote(1, 0),
    });
  });

  test('a second ⌘Z after “Nothing to undo” changes what the footer shows', () => {
    // As the page says each answer: against the note shown, afresh.
    const answer = (said: string, shown: FooterNote | null) =>
      saidAfresh(undoNoteOf(said, shown), shown);
    const first = answer(undoNote(0, 1), null);
    const second = answer(undoNote(0, 1), first);
    const third = answer(undoNote(0, 0), second);
    assert.equal(second.text, 'Nothing to undo');
    assert.equal(third.text, 'Nothing to undo');
    // The same words, but never the same note: each is drawn and read anew.
    assert.notDeepEqual(third, second);
    assert.notEqual(third.count, second.count);
    assert.equal(answer(undoNote(0, 0), third).count, (third.count ?? 0) + 1);
  });

  test('is what the page shows as ⌘Z answers, or fails', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const undo = app.slice(
      app.indexOf('const undoLatest = () =>'),
      app.indexOf('const cancelRun = () =>'),
    );
    assert.match(
      undo,
      /setNote\(\(shown\) => undoAnswered\(said, shown, late, lateOnRow\)\)/,
    );
    // A failure is an answer too: the same one again is said afresh.
    assert.match(
      undo,
      /const failed: FooterNote = \{[^}]*slow: true,\s*whole: true,?\s*\};\s*setNote\(\(shown\) => saidAfresh\(failed, shown\)\)/,
    );
    assert.doesNotMatch(undo, /setNote\(\{/);
    assert.doesNotMatch(undo, /setToast\(/);
  });
});

describe('⌘Z after the newest run’s time has passed', () => {
  const ended = job('a');
  const until = ended.endedAt! + UNDO_KEY_MS;
  const named: UndoNext = { what: 'run', runId: 'a', until };

  test('is too late, not nothing: there was a run to undo', () => {
    assert.equal(tooLateToUndo([ended], [], until), false);
    assert.equal(tooLateToUndo([ended], [], until + 1), true);
    // Whatever the core last said of it.
    assert.equal(tooLateToUndo([ended], [], until + 1, named), true);
  });

  test('is nothing to undo where there never was anything', () => {
    assert.equal(tooLateToUndo([], [], NOW), false);
    assert.equal(
      tooLateToUndo([job('b', { state: 'running' })], [], NOW),
      false,
    );
    // The newest run saved nothing, or failed: ⌘Z never undid it.
    const late = NOW + UNDO_KEY_MS * 2;
    assert.equal(
      tooLateToUndo([job('b', { made: 0 }), ended], [], late),
      false,
    );
    const older = job('c', { endedAt: NOW - 60_000 });
    assert.equal(
      tooLateToUndo([job('b', { state: 'failed' }), older], [], late),
      false,
    );
  });

  test('is not said of a run already undone, or being undone', () => {
    assert.equal(tooLateToUndo([ended], ['a'], until + 1), false);
    assert.equal(tooLateToUndo([ended], ['a'], until + 1, named, true), false);
  });

  test('is not said while the core still offers something to undo', () => {
    const hidden: UndoNext = { what: 'hide', until: until + 5000 };
    assert.equal(tooLateToUndo([ended], [], until + 1, hidden), false);
    // Once that has passed too, the run is what ⌘Z was too late for.
    assert.equal(tooLateToUndo([ended], [], until + 5001, hidden), true);
  });

  test('is said for a run whose card has gone while its row is listed', () => {
    assert.equal(tooLateToUndo([], [], until + 1, named, true), true);
    // Its row gone too, there is nothing left to point to.
    assert.equal(tooLateToUndo([], [], until + 1, named, false), false);
    assert.equal(tooLateToUndo([], [], until, named, true), false);
  });

  test('is said for such a run once the core has said ⌘Z undoes nothing', () => {
    // The core says so as the run's time ends, so the page no longer has
    // the run named: its row, the newest listed, still offers Undo.
    const nothing: UndoNext = { what: null, until: null };
    const id = '11111111-2222-4333-8444-555555555555';
    const ran: FinishedRun = {
      id,
      title: 'Muted clip.mov',
      detail: '',
      state: 'done',
      made: 1,
      endedAt: NOW - 60_000,
      carded: false,
      seen: true,
      retry: false,
      undo: true,
    };
    const row = finishedItem(ran);
    const late = (jobs: QuickJob[], pressed: string[], rows = [row]) =>
      tooLateToUndo(jobs, pressed, NOW, nothing, false, rows);
    assert.equal(late([], []), true);
    // Never of one ⌘Z was pressed for, nor one with nothing to undo: it
    // failed, saved nothing, or was undone from its row already.
    assert.equal(late([], [id]), false);
    for (const other of [
      { ...ran, state: 'failed' as const },
      { ...ran, made: 0, undo: false, nothing: true },
      { ...ran, undo: false },
    ]) {
      assert.equal(late([], [], [finishedItem(other)]), false);
    }
    // Only the newest row is the run ⌘Z was for.
    const failed = finishedItem({
      ...ran,
      id: id.replace(/1/g, '9'),
      state: 'failed',
    });
    assert.equal(late([], [], [failed, row]), false);
    // A card that has ended is newer than any row, and is what counts.
    assert.equal(late([job('b', { state: 'failed' })], []), false);
    assert.equal(late([job('b', { endedAt: NOW - 60_000 })], []), true);
    // One still running has not ended: the row is the newest that has.
    assert.equal(late([job('b', { state: 'running' })], []), true);
    assert.equal(late([], [], []), false);
  });

  test('is not said of a run dismissed: there is nothing left to undo', () => {
    // Dismiss, on a run's card or its row, has the core let go of the run:
    // it is listed neither as a card nor as a row from then on, in this
    // show of the panel or the next.
    const nothing: UndoNext = { what: null, until: null };
    const late = until + 1;
    assert.equal(tooLateToUndo([], [], late, nothing, false, []), false);
    // Whatever the core last said of it, should that not have changed yet.
    assert.equal(tooLateToUndo([], [], late, named, false, []), false);
    assert.equal(
      undoNoteOf(undoNote(0, 0), null, false).text,
      'Nothing to undo',
    );
    // Dismissed within its time, there is nothing to undo either.
    assert.equal(tooLateToUndo([], [], until, nothing, false, []), false);
    assert.equal(runToUndo([], [], until, nothing), undefined);
    // An older run still shown is then the newest: it is too late for
    // that one, by its card or by its row.
    const older = job('c', { endedAt: ended.endedAt! - 60_000 });
    assert.equal(tooLateToUndo([older], [], late, nothing, false, []), true);
    const row = finishedItem({
      id: '11111111-2222-4333-8444-555555555555',
      title: 'Muted clip.mov',
      detail: '',
      state: 'done',
      made: 1,
      endedAt: ended.endedAt! - 60_000,
      carded: false,
      seen: true,
      retry: false,
      undo: true,
    });
    assert.equal(tooLateToUndo([], [], late, nothing, false, [row]), true);
  });

  test('a dismissed run is the core’s to let go of, not the page’s to keep', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const action = app.slice(
      app.indexOf('const jobAction = ('),
      app.indexOf('const undoLatest = () =>'),
    );
    // Only the page's own card of an undone run is dismissed here; any
    // other is the core's, which lists the run no more.
    assert.match(
      action,
      /if \(undoneIds\.includes\(id\)\) \{[\s\S]*?return Promise\.resolve\(\);\s*\}\s*return \(\s*window\.launcher\s*\.jobAction\(id, action\)/,
    );
    // And ⌘Z is judged by what the core lists now, nothing kept aside.
    const undo = app.slice(
      app.indexOf('const undoLatest = () =>'),
      app.indexOf('const cancelRun = () =>'),
    );
    assert.match(
      undo,
      /const late = tooLateToUndo\(\s*coreJobs,[\s\S]{0,300}coreFinished,\s*\);/,
    );
  });

  test('the footer says so, and how the result is still reached', () => {
    assert.equal(
      TOO_LATE_TO_UNDO,
      'Too late to undo. Use Show in Finder on the result.',
    );
    assert.ok(TOO_LATE_TO_UNDO.includes(quickJobTitles.reveal));
    const late = { text: TOO_LATE_TO_UNDO, slow: true, whole: true };
    assert.deepEqual(undoNoteOf(undoNote(0, 0), null, true), late);
    assert.deepEqual(undoNoteOf('', null, true), late);
    // Said again, by a second ⌘Z, in the same words: never "Nothing".
    assert.deepEqual(undoNoteOf(undoNote(0, 0), late, true), late);
    assert.ok(noteTime(late) >= SLOW_NOTE_LEAST_MS);
    // Where there never was anything, it is nothing to undo, as before.
    assert.equal(undoNoteOf(undoNote(0, 0), null, false).text, undoNote(0, 0));
    assert.equal(undoNoteOf(undoNote(0, 0)).text, 'Nothing to undo');
  });

  test('anything Undo did, or refused for another reason, is said as it is', () => {
    for (const said of [
      undoNote(1, 0),
      undoNote(0, 1),
      undoNote(1, 1),
      'Shown again',
    ]) {
      assert.deepEqual(undoNoteOf(said, null, true), undoNoteOf(said), said);
    }
  });

  test('is how the launcher answers ⌘Z', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    // Judged as ⌘Z is pressed, before the press is noted for its run.
    assert.match(
      app,
      /const late = tooLateToUndo\([\s\S]{0,400}\);\s+if \(run\) pressedFor\.current\.push\(run\.id\);/,
    );
    assert.match(app, /undoAnswered\(said, shown, late, lateOnRow\)/);
    // Whether its row still offers Undo is judged with the same rows.
    assert.match(
      app,
      /const lateOnRow =\s+late &&\s+lateRowOffersUndo\([^;]*,\s+coreFinished,\s+\);/,
    );
    // With the rows under Just Finished, as the core lists them.
    assert.match(
      app,
      /const late = tooLateToUndo\([^;]*,\s+coreFinished,\s+\);/,
    );
  });
});

describe('⌘Z too late for a run whose row still offers Undo', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const ran: FinishedRun = {
    id,
    title: 'Rotated tarn.png',
    detail: '',
    state: 'done',
    made: 1,
    endedAt: NOW - 60_000,
    carded: false,
    seen: true,
    retry: false,
    undo: true,
  };
  const row = finishedItem(ran);
  const nothing: UndoNext = { what: null, until: null };
  const named: UndoNext = { what: 'run', runId: id, until: NOW - 1 };

  test('the note says where Undo still is, not to go to Finder', () => {
    assert.equal(
      TOO_LATE_FOR_KEY,
      'Too late for ⌘Z. Undo is still under ⌘K on the row.',
    );
    const late = { text: TOO_LATE_FOR_KEY, slow: true, whole: true };
    assert.deepEqual(undoNoteOf(undoNote(0, 0), null, true, true), late);
    assert.deepEqual(undoNoteOf('', null, true, true), late);
    assert.ok(noteTime(late) >= SLOW_NOTE_LEAST_MS);
    // Said again by a second ⌘Z, in the same words.
    assert.deepEqual(undoNoteOf(undoNote(0, 0), late, true, true), late);
  });

  test('today’s words stay where the row offers no Undo', () => {
    assert.equal(
      undoNoteOf(undoNote(0, 0), null, true, false).text,
      TOO_LATE_TO_UNDO,
    );
    assert.equal(undoNoteOf(undoNote(0, 0), null, true).text, TOO_LATE_TO_UNDO);
    // And it is only ever said when ⌘Z was too late.
    assert.equal(
      undoNoteOf(undoNote(0, 0), null, false, true).text,
      'Nothing to undo',
    );
    assert.equal(
      undoNoteOf(undoNote(1, 0), null, true, true).text,
      undoNote(1, 0),
    );
  });

  test('the row is the one ⌘Z was too late for, while it lists Undo', () => {
    assert.ok(row.actions.includes('undo'));
    // The newest row, once the core names no run; or the run it named.
    assert.equal(lateRowOffersUndo([], [], nothing, [row]), true);
    assert.equal(lateRowOffersUndo([], [], named, [row]), true);
    // Agreeing with what makes it too late at all.
    assert.equal(tooLateToUndo([], [], NOW, nothing, false, [row]), true);
  });

  test('not a row with no Undo left, nor a run ⌘Z was pressed for', () => {
    const without = finishedItem({ ...ran, undo: false });
    assert.ok(!without.actions.includes('undo'));
    assert.equal(lateRowOffersUndo([], [], nothing, [without]), false);
    assert.equal(lateRowOffersUndo([], [], named, [without]), false);
    assert.equal(lateRowOffersUndo([], [id], nothing, [row]), false);
    assert.equal(lateRowOffersUndo([], [id], named, [row]), false);
    assert.equal(lateRowOffersUndo([], [], nothing, []), false);
  });

  test('not a run shown as a card, which has no row and no Undo of its own', () => {
    // The newest card is the run ⌘Z was for, whatever rows are older.
    const card = job('b', { endedAt: NOW - 30_000 });
    assert.equal(lateRowOffersUndo([card], [], nothing, [row]), false);
    assert.equal(tooLateToUndo([card], [], NOW, nothing, false, [row]), true);
    // A card still running has not ended: the row is the newest that has.
    assert.equal(
      lateRowOffersUndo([job('b', { state: 'running' })], [], nothing, [row]),
      true,
    );
  });
});

describe('⌘Z pressed twice quickly', () => {
  test('keeps the note of what the first moved to the Trash', () => {
    for (const moved of [undoNote(1, 0), undoNote(2, 0), undoNote(1, 1)]) {
      const first = undoAnswered(moved, null);
      assert.equal(first.text, moved);
      // The second finds nothing more: the core says so, or says nothing.
      for (const second of [undoNote(0, 0), '']) {
        assert.equal(undoNoteOf(second, first).text, moved, moved);
        // The very note, not said afresh: nothing more was moved.
        assert.equal(undoAnswered(second, first), first);
      }
    }
  });

  test('even where an older run’s time has passed', () => {
    const first = undoAnswered(undoNote(1, 0), null);
    assert.equal(undoAnswered(undoNote(0, 0), first, true), first);
    assert.equal(undoAnswered(undoNote(0, 0), first, true, true), first);
  });

  test('only that note: after any other, or none, it is nothing to undo', () => {
    assert.equal(undoNoteOf(undoNote(0, 0), null).text, 'Nothing to undo');
    for (const shown of [
      { text: 'Copied' },
      { text: 'Shown again' },
      { text: undoNote(0, 0), slow: true, whole: true },
      { text: undoNote(0, 1), slow: true, whole: true },
    ]) {
      assert.equal(
        undoNoteOf(undoNote(0, 0), shown).text,
        'Nothing to undo',
        shown.text,
      );
    }
  });

  test('a second ⌘Z that undoes another run says so afresh', () => {
    const first = undoAnswered(undoNote(1, 0), null);
    const second = undoAnswered(undoNote(1, 0), first);
    assert.equal(second.text, undoNote(1, 0));
    assert.notEqual(second, first);
    assert.equal(second.count, (first.count ?? 0) + 1);
  });

  test('every other answer is still said afresh', () => {
    const first = undoAnswered(undoNote(0, 0), null);
    const again = undoAnswered(undoNote(0, 0), first);
    assert.equal(again.text, 'Nothing to undo');
    assert.equal(again.count, (first.count ?? 0) + 1);
  });
});

describe('a run undone in part, whichever way the core says why', () => {
  // Every form of the core's own answer: what changed, what is another
  // run's too, and both, each by count and by name.
  const partly = [
    undoNote(1, 1),
    undoNote(2, 3),
    undoNote(2, 1, 'clip.mov'),
    undoNote(1, 1, undefined, { count: 1 }),
    undoNote(2, 3, undefined, { count: 3 }),
    undoNote(2, 1, undefined, { count: 1, name: 'Dr. “Who”.mov' }),
    undoNote(1, 2, undefined, { count: 1 }),
    undoNote(3, 5, undefined, { count: 2 }),
    undoNote(1, 2, 'clip.mov', { count: 1 }),
    undoNote(1, 2, undefined, { count: 1, name: 'b.mov' }),
    undoNote(1, 2, 'clip.mov', { count: 1, name: 'b.mov' }),
    undoNote(1, 4, 'clip.mov', { count: 3 }),
    undoNote(1, 4, undefined, { count: 1, name: 'b.mov' }),
  ];

  test('each form is one of its own', () => {
    assert.equal(new Set(partly).size, partly.length);
  });

  test('keeps the card and the row, in the core’s own words', () => {
    const run = job('a', { made: 3 });
    const row = finishedItem({
      id: 'a0000000-0000-4000-8000-000000000000',
      title: 'Muted clip.mov',
      detail: 'Saved as clip muted.mov (4.2 MB).',
      state: 'done',
      made: 3,
      endedAt: NOW - 60_000,
      carded: false,
      seen: true,
      retry: false,
      undo: true,
    });
    for (const said of partly) {
      const line = `Undone: ${said.replace(/^Moved/, 'moved')}`;
      assert.equal(undoneLine(said, run), line, said);
      assert.equal(undoneAfter([], run, said, true)[0]?.detail, line, said);
      assert.equal(undoneRow(row, said)?.subtitle, line, said);
    }
    // As a capture's card says the same thing.
    assert.equal(
      undoneLine(undoNote(1, 2, undefined, { count: 1 })),
      CARD_WORDS.undone(1, 2, 1),
    );
  });

  test('its note takes reading, and is kept through a quick second ⌘Z', () => {
    for (const said of partly) {
      const first = undoAnswered(said, null);
      assert.deepEqual(
        undoNoteOf(said),
        { text: said, slow: true, whole: true },
        said,
      );
      for (const second of [undoNote(0, 0), '']) {
        assert.equal(undoAnswered(second, first), first, said);
      }
    }
  });

  test('a refusal over another run’s file is still a refusal', () => {
    for (const said of [
      undoNote(0, 1, undefined, { count: 1, name: 'b.mov' }),
      undoNote(0, 2, undefined, { count: 2 }),
      undoNote(0, 2, 'clip.mov', { count: 1, name: 'b.mov' }),
    ]) {
      assert.equal(undoneLine(said), null, said);
      const first = undoNoteOf(said);
      assert.deepEqual(first, { text: said, slow: true, whole: true }, said);
      // Nothing was moved, so a second ⌘Z isn't answered with it again.
      assert.equal(undoNoteOf(undoNote(0, 0), first).text, undoNote(0, 0));
    }
  });

  test('nothing beyond the core’s own words is taken for them', () => {
    for (const said of partly) {
      for (const other of [
        `${said} More.`,
        `So: ${said}`,
        said.replace(/, so .+$/, ''),
        said.replace('to the Trash', 'to the Bin'),
        // A reason the core doesn't give.
        'Moved 1 file to the Trash. 1 file is in use, so it was left.',
      ]) {
        assert.equal(undoneLine(other), null, other);
        assert.deepEqual(undoNoteOf(other), { text: other }, other);
      }
    }
  });
});
