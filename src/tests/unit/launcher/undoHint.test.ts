// SPDX-License-Identifier: GPL-3.0-or-later
// Which run's card says "⌘Z to Undo": the one the core says ⌘Z would undo,
// only while the search field wouldn't take ⌘Z for itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { UNDO_KEY_MS, type UndoNext } from 'offlane-core/shared/launcher/undo';
import {
  UNDO_HINT,
  undoHint,
  type UndoHintFacts,
} from '../../../shared/launcher/undoHint';
import { NOTHING_TO_UNDO } from '../../../shared/launcher/undoNext';
import { pressFailed, runToUndo } from '../../../shared/launcher/undoneRun';
import { JobCards } from '../../../renderer/launcher/JobCards';

const T = 1_766_000_000_000;

/** The core's answer for a run that ended at `ended`. */
const runEnded = (runId: string, ended: number): UndoNext => ({
  what: 'run',
  runId,
  until: ended + UNDO_KEY_MS,
});

/** A panel shown a while, nothing typed in it this show. */
const facts = (more: Partial<UndoHintFacts>): UndoHintFacts => ({
  next: NOTHING_TO_UNDO,
  now: T,
  typed: false,
  lastEdit: 0,
  lastHide: null,
  keys: 'search',
  pressed: [],
  shown: ['run-1'],
  ...more,
});

describe('the card that says ⌘Z to Undo', () => {
  test('says it in the core’s words for the command', () => {
    assert.equal(UNDO_HINT, '⌘Z to Undo');
  });

  test('is the run the core names, until its time is up', () => {
    const next = runEnded('run-1', T);
    assert.deepEqual(undoHint(facts({ next })), {
      runId: 'run-1',
      recheckAt: T + UNDO_KEY_MS + 1,
    });
    assert.equal(
      undoHint(facts({ next, now: T + UNDO_KEY_MS })).runId,
      'run-1',
    );
    assert.deepEqual(undoHint(facts({ next, now: T + UNDO_KEY_MS + 1 })), {
      runId: null,
      recheckAt: null,
    });
  });

  test('is none while the core says ⌘Z would undo nothing, or no run', () => {
    for (const next of [
      NOTHING_TO_UNDO,
      { what: 'hide', until: T + 5000 },
      { what: 'quickAdd', until: T + 5000 },
    ] satisfies UndoNext[]) {
      assert.deepEqual(undoHint(facts({ next })), {
        runId: null,
        recheckAt: null,
      });
    }
  });

  test('is none where the run’s card isn’t drawn', () => {
    const next = runEnded('run-2', T);
    assert.equal(undoHint(facts({ next })).runId, null);
  });

  test('is none once ⌘Z was pressed for the run', () => {
    const next = runEnded('run-1', T);
    assert.equal(undoHint(facts({ next, pressed: ['run-1'] })).runId, null);
  });

  test('typing then a run: the field keeps ⌘Z for ten seconds after', () => {
    // Typed, then ↵ ran what was held and the field was emptied: ⌘Z would
    // bring the text back, so the card says nothing yet.
    const typedAt = T - 3000;
    const next = runEnded('run-1', T);
    const now = facts({ next, lastEdit: typedAt });
    assert.deepEqual(undoHint(now), {
      runId: null,
      recheckAt: typedAt + UNDO_KEY_MS + 1,
    });
    // The field lets go, and the core still names the run.
    assert.equal(
      undoHint({ ...now, now: typedAt + UNDO_KEY_MS + 1 }).runId,
      'run-1',
    );
    // With something still typed, the field never lets go of ⌘Z.
    const typed = { ...now, typed: true };
    assert.equal(
      undoHint({ ...typed, now: typedAt + UNDO_KEY_MS + 1 }).runId,
      null,
    );
  });

  test('a run then typing: the card stops saying it as typing starts', () => {
    const next = runEnded('run-1', T);
    assert.equal(undoHint(facts({ next, now: T + 1000 })).runId, 'run-1');
    const typing = facts({
      next,
      now: T + 2000,
      typed: true,
      lastEdit: T + 2000,
    });
    assert.deepEqual(undoHint(typing), {
      runId: null,
      recheckAt: T + UNDO_KEY_MS + 1,
    });
    // Typed away again: ⌘Z would bring the text back, so still nothing.
    assert.equal(
      undoHint({ ...typing, now: T + 3000, typed: false }).runId,
      null,
    );
  });

  test('a run then typing: a card with the keys still says it', () => {
    // ⌘Z in the cards is the launcher’s, whatever is typed.
    const next = runEnded('run-1', T);
    const typing = facts({
      next,
      now: T + 2000,
      typed: true,
      lastEdit: T + 2000,
      keys: 'cards',
    });
    assert.equal(undoHint(typing).runId, 'run-1');
  });

  test('is none while another field has the keys, as the ⌘K menu’s', () => {
    // ⌘Z there is that field’s own, and never reaches the core.
    const next = runEnded('run-1', T);
    assert.equal(undoHint(facts({ next, keys: 'elsewhere' })).runId, null);
    // Back in the search field, the card says it again.
    assert.equal(undoHint(facts({ next, keys: 'search' })).runId, 'run-1');
  });

  test('Quick Add then a run: only once the core names the run', () => {
    // Quick Add's is undone first, as the core takes it: the run's card
    // says nothing while the core says so.
    const quickAdd: UndoNext = { what: 'quickAdd', until: T + UNDO_KEY_MS };
    assert.equal(
      undoHint(facts({ next: quickAdd, now: T + 2000 })).runId,
      null,
    );
    // Undone, or its time up: the core names the run, and its card says so.
    const next = runEnded('run-1', T + 1000);
    assert.equal(undoHint(facts({ next, now: T + 3000 })).runId, 'run-1');
  });

  test('Quick Add then a run: ⌘Z for the Quick Add leaves the run’s card to say it', () => {
    // A run ends just after a Quick Add. ⌘Z takes back the Quick Add first,
    // as the core says it would, so the press isn't for the run: once the
    // core names the run, ⌘Z would undo it, and its card says so.
    const ended = { ...card('run-1'), endedAt: T + 1000 };
    const quickAdd: UndoNext = { what: 'quickAdd', until: T + UNDO_KEY_MS };
    const run = runToUndo([ended], [], T + 2000, quickAdd);
    const pressed = run ? [run.id] : [];
    const next = runEnded('run-1', T + 1000);
    assert.equal(
      undoHint(facts({ next, now: T + 3000, pressed })).runId,
      'run-1',
    );
    // Its time up, the next ⌘Z is for the run again.
    assert.equal(
      runToUndo([ended], [], T + UNDO_KEY_MS + 1, quickAdd)?.id,
      'run-1',
    );
    // Likewise just after Hide from Launcher.
    const hidden: UndoNext = { what: 'hide', until: T + UNDO_KEY_MS };
    assert.equal(runToUndo([ended], [], T + 2000, hidden), undefined);
    // And while the core names the run, or nothing, the press is for it.
    assert.equal(runToUndo([ended], [], T + 2000, next)?.id, 'run-1');
    assert.equal(
      runToUndo([ended], [], T + 2000, NOTHING_TO_UNDO)?.id,
      'run-1',
    );
  });

  test('Hide from Launcher then a run across a re-show', () => {
    // Hidden with text still typed: ⌘Z is the launcher’s, and the core
    // names the hidden row, so no card says it.
    const hidden: UndoNext = { what: 'hide', until: T + UNDO_KEY_MS };
    const before = facts({
      next: hidden,
      typed: true,
      lastEdit: T - 2000,
      lastHide: T,
    });
    assert.equal(undoHint(before).runId, null);
    // The panel hides and shows again: nothing typed, nothing hidden this
    // show, and the core names the run that ended since.
    const next = runEnded('run-1', T + 20_000);
    const shown = facts({ next, now: T + 21_000 });
    assert.deepEqual(undoHint(shown), {
      runId: 'run-1',
      recheckAt: T + 20_000 + UNDO_KEY_MS + 1,
    });
  });

  test('a run kept across a re-show still says it while its time lasts', () => {
    // The page keeps what the core last said as it hides, and the core
    // tells it again only as that changes.
    const next = runEnded('run-1', T);
    assert.equal(undoHint(facts({ next, now: T + 4000 })).runId, 'run-1');
    assert.equal(
      undoHint(facts({ next, now: T + UNDO_KEY_MS + 5 })).runId,
      null,
    );
  });

  test('the page looks again until the time has come by its clock', () => {
    // A timer can fire a moment before Date.now() reaches its time: the
    // answer is then the same, and a timer set only as `recheckAt` changes
    // would never be set again, leaving the card as it was.
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(app, /\[undoClock, setUndoClock\] = useState/);
    assert.match(app, /\}, \[hint\.recheckAt, undoClock\]\);/);
    // Just before its time, the answer and the time to look again are
    // those of a moment earlier.
    const next = runEnded('run-1', T);
    const early = undoHint(facts({ next, now: T + UNDO_KEY_MS }));
    assert.equal(early.recheckAt, T + UNDO_KEY_MS + 1);
    assert.equal(early.runId, 'run-1');
  });

  test('looks again as soon as a hidden row’s time runs out', () => {
    const next = runEnded('run-1', T + 5000);
    const hint = undoHint(facts({ next, now: T + 6000, lastHide: T }));
    assert.equal(hint.recheckAt, T + UNDO_KEY_MS + 1);
  });
});

const card = (id: string): QuickJob => ({
  id,
  toolId: 'mute-video',
  label: 'clip.mov',
  title: `Muted ${id}.mov`,
  detail: `Saved as ${id} muted.mov (4.2 MB).`,
  state: 'done',
  progress: null,
  made: 1,
  endedAt: T,
});

const draw = (undoHint?: string | null) =>
  renderToStaticMarkup(
    createElement(JobCards, {
      // Both drawn: the newest, and one under way. Older ended cards never
      // drawn this show are folded away, but the core names only a run
      // that ended while the panel showed, whose card was drawn while it
      // ran and so stays drawn.
      jobs: [card('run-1'), { ...card('run-2'), state: 'running' }],
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
      ...(undoHint !== undefined && { undoHint }),
    }),
  );

/** How many times the cards say it, and which card says it. */
const said = (html: string) => {
  const cards = html.split('data-job="').slice(1);
  return cards
    .filter((one) => one.includes(UNDO_HINT))
    .map((one) => one.slice(0, one.indexOf('"')));
};

describe('the cards drawn', () => {
  test('say ⌘Z to Undo on the run named, and on no other', () => {
    assert.deepEqual(said(draw('run-1')), ['run-1']);
    assert.deepEqual(said(draw('run-2')), ['run-2']);
  });

  test('say it nowhere while no run is named, or none drawn is', () => {
    assert.deepEqual(said(draw()), []);
    assert.deepEqual(said(draw(null)), []);
    assert.deepEqual(said(draw('run-3')), []);
  });
});

/** A run that saved a file with a long name: its "Saved as" line, which
 *  wraps rather than being cut, needs the width of the card's text. */
const longName: QuickJob = {
  ...card('run-1'),
  title: 'Converted Quarterly planning notes.md',
  detail: `Saved as ${'Quarterly planning notes for the whole team '.repeat(2)}final.txt (13 KB).`,
  opens: true,
};

const drawOne = (job: QuickJob, undoHint: string | null) =>
  renderToStaticMarkup(
    createElement(JobCards, {
      jobs: [job],
      inputRef: createRef<HTMLInputElement>(),
      onAction: () => {},
      onUndo: () => {},
      undoHint,
    }),
  );

/** The card as drawn, without the words and what they describe. */
const withoutHint = (html: string) =>
  html
    .replace(/<span id="[^"]*" data-undo-hint="true"[^>]*>[^<]*<\/span>/, '')
    .replace(/ aria-describedby="[^"]*"/g, '');

describe('a card that says ⌘Z to Undo', () => {
  test('says it on its title’s row, never narrowing a long saved name', () => {
    assert.ok(longName.detail.length > 90);
    const plain = drawOne(longName, null);
    const hinted = drawOne(longName, 'run-1');
    // The only change is the words and what they describe: the lines
    // under the title, and the buttons beside them, are drawn as before,
    // so the card's height can't change as they come and go.
    assert.equal(withoutHint(hinted), plain);
    // Right after the title, in its row, where the title gives way.
    assert.match(
      hinted,
      /Converted Quarterly planning notes\.md<\/button><span id="[^"]+" data-undo-hint="true" class="[^"]*\bshrink-0\b[^"]*">⌘Z to Undo<\/span><\/div>/,
    );
    // The title is cut short for it; the line under it, as wide as the
    // card's text, says the name as it was without the words.
    assert.match(
      hinted,
      /<button[^>]*data-title[^>]*class="[^"]*\bmin-w-0 truncate\b/,
    );
    assert.match(
      hinted,
      /<\/div><p class="break-words [^"]*"><span aria-hidden="true">Saved as /,
    );
  });

  test('is described by them on each of its buttons, title too', () => {
    const hinted = drawOne(longName, 'run-1');
    const id = /<span id="([^"]+)" data-undo-hint/.exec(hinted)?.[1];
    assert.ok(id);
    const buttons = [...hinted.matchAll(/<button[^>]*>/g)].map(([tag]) => tag);
    assert.ok(buttons.length > 1);
    for (const button of buttons) {
      assert.ok(button.includes(`aria-describedby="${id}"`), button);
    }
    // Without the words, nothing describes them.
    assert.doesNotMatch(drawOne(longName, null), /aria-describedby/);
  });
});

describe('an Undo that fails', () => {
  test('takes the run back out of those pressed for, so its card says so again', () => {
    const next = runEnded('run-1', T);
    // ⌘Z pressed for the run: its card says nothing while Undo is at work.
    const pressed = ['run-0', 'run-1'];
    assert.equal(undoHint(facts({ next, pressed })).runId, null);
    // Undo failed: nothing was undone, and ⌘Z would still undo the run.
    const after = pressFailed(pressed, 'run-1');
    assert.deepEqual(after, ['run-0']);
    assert.equal(undoHint(facts({ next, pressed: after })).runId, 'run-1');
    // Another run's press is left as it was.
    assert.deepEqual(pressFailed(pressed, 'run-2'), pressed);
  });

  test('is how the page answers a refused Undo', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    const failed =
      /\.undo\(\)[\s\S]*?\.catch\(\(error\) => \{([\s\S]*?)\n {6}\}\);/.exec(
        app,
      );
    assert.ok(failed, 'Undo’s refusal is caught');
    assert.match(
      failed[1]!,
      /pressedFor\.current = pressFailed\(pressedFor\.current, run\.id\)/,
    );
    assert.match(failed[1]!, /setUndoClock\(/);
  });
});
