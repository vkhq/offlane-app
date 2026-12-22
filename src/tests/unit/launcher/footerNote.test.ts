// The launcher footer's note of what an action did: how long it stays, and
// See Why's reason, which the core asks to be drawn whole, wrapping in a
// small card rather than cut with "…". Drawn to markup, as the page would
// draw it before any effect runs.
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  NOTE_MS,
  noteOf,
  noteTime,
  pageFilesSaid,
  SLOW_NOTE_LEAST_MS,
  SLOW_NOTE_MS,
} from '../../../shared/launcher/footerNote';
import { undoNoteOf } from '../../../shared/launcher/undoneRun';
import { undoNote } from 'offlane-core/shared/launcher/undo';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here; the
// footer needs only the word Compress Video's ↵ is said by.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = {
  toolEntries: new Map(),
  toolLaunches: new Map([['compress-video', { action: 'Compress' }]]),
};
require.cache[toolsPath] = tools;

const { Footer } =
  require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');

const done = { kind: 'done', hide: false } as const;

const reason =
  'Word needs text to work with, and every page of this PDF is a picture: run Extract Text on it first.';

describe('the note of a result', () => {
  test('is its toast, with how the core asks it to be shown', () => {
    assert.deepEqual(noteOf({ ...done, toast: 'Copied' }), { text: 'Copied' });
    assert.deepEqual(noteOf({ ...done, toast: 'Moved', slow: true }), {
      text: 'Moved',
      slow: true,
    });
    assert.deepEqual(
      noteOf({ ...done, toast: reason, slow: true, whole: true }),
      { text: reason, slow: true, whole: true },
    );
  });

  test('is none when there is nothing to say', () => {
    assert.equal(noteOf(done), null);
    assert.equal(noteOf({ ...done, toast: '', whole: true }), null);
  });

  test('stays longer when it takes reading, or is a reason drawn whole', () => {
    assert.equal(noteTime({ text: 'Copied' }), NOTE_MS);
    assert.equal(noteTime({ text: 'Moved', slow: true }), SLOW_NOTE_MS);
    assert.equal(noteTime({ text: reason, whole: true }), SLOW_NOTE_MS);
    assert.ok(SLOW_NOTE_MS > NOTE_MS);
    // As long as See Why's reason, and never under about 4 s.
    assert.ok(SLOW_NOTE_MS >= SLOW_NOTE_LEAST_MS);
    assert.ok(SLOW_NOTE_LEAST_MS >= 4000);
  });
});

describe('the footer’s note', () => {
  const row: LauncherItem = {
    id: 'held:h1:compress-video',
    source: 'held',
    title: 'Compress Video',
    actions: ['do', 'adjust'],
    does: 'run',
  };
  const footer = (props: Partial<Parameters<typeof Footer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Footer, { item: row, toast: null, ...props }),
    );
  /** The note's own box and what is written in it. */
  const noteOfMarkup = (markup: string) =>
    /<span role="status"[^>]*><span class="([^"]*)"><span class="([^"]*)">([^<]*)<\/span>/.exec(
      markup,
    );

  test('is cut with "…" on the bar’s one line as it always was', () => {
    const found = noteOfMarkup(footer({ toast: reason }));
    assert.ok(found);
    assert.match(found[1], /\bh-launcher-bar\b/);
    assert.match(found[1], /\brounded-launcher-pill-css\b/);
    assert.match(found[2], /\btruncate\b/);
  });

  test('⇥’s note for a tool that takes files on its page is drawn whole', () => {
    // Longer than the pill beside what ↵ does has room for, about 44
    // letters, so as a short note its end, which says what to do, was cut.
    for (const tool of ['Create Archive', 'Extract Archive']) {
      const said = pageFilesSaid(tool);
      assert.equal(
        said.text,
        `Press ↵ to open ${tool}, then add its files there`,
      );
      assert.ok(said.text.length > 44);
      assert.equal(said.whole, true);
      // It stays long enough to read.
      assert.equal(noteTime(said), SLOW_NOTE_MS);
      const toolRow: LauncherItem = {
        id: 'tool:create-archive',
        source: 'tool',
        title: tool,
        actions: ['open'],
      };
      const found = noteOfMarkup(
        footer({ item: toolRow, toast: said.text, whole: said.whole }),
      );
      assert.ok(found);
      assert.equal(found[3], said.text);
      assert.doesNotMatch(found[2], /\btruncate\b/);
      assert.match(found[2], /\bwhitespace-normal\b/);
      assert.match(found[1], /\bmin-h-launcher-bar\b/);
    }
  });

  test('See Why’s reason wraps whole in a small card, never cut', () => {
    const found = noteOfMarkup(footer({ toast: reason, whole: true }));
    assert.ok(found);
    assert.equal(found[3], reason);
    assert.doesNotMatch(found[2], /\btruncate\b/);
    assert.match(found[2], /\bwhitespace-normal\b/);
    // As tall as the bar at least, and taller as it wraps.
    assert.match(found[1], /\bmin-h-launcher-bar\b/);
    assert.doesNotMatch(found[1], /(^|\s)h-launcher-bar\b/);
    // A card's corners, which a launcher token names, with the squircle.
    assert.match(found[1], /\brounded-launcher-card-css\b/);
    assert.match(found[1], /\bsquircle\b/);
  });

  test('Undo’s refusal wraps whole, its reason after a long name never cut', () => {
    const said = undoNote(
      0,
      1,
      'photo-rotated (2) from the trip to the coast last summer.jpg',
    );
    const note = undoNoteOf(said);
    assert.ok(noteTime(note) >= SLOW_NOTE_LEAST_MS);
    const found = noteOfMarkup(
      footer({ toast: note.text, whole: note.whole === true }),
    );
    assert.ok(found);
    assert.equal(found[3], said);
    assert.match(found[3], /has changed since the run\.$/);
    assert.doesNotMatch(found[2], /\btruncate\b/);
    assert.match(found[2], /\bwhitespace-normal\b/);
    assert.match(found[1], /\brounded-launcher-card-css\b/);
  });

  test('is drawn whole beside a run card’s button and several files too', () => {
    for (const markup of [
      footer({ toast: reason, whole: true, card: 'Stop' }),
      footer({ toast: reason, whole: true, ticked: 3 }),
    ]) {
      const found = noteOfMarkup(markup);
      assert.ok(found);
      assert.match(found[2], /\bwhitespace-normal\b/);
    }
  });

  test('what ↵ does stays on the bar’s line beside a taller note', () => {
    const markup = footer({ toast: reason, whole: true });
    assert.match(markup, /^<div class="[^"]*\bflex items-end /);
  });

  test('a note drawn whole lifts the list’s end rather than cover its last row', () => {
    // In the panel's column, over the list's end by the bar's own height
    // as before: what is taller than that pushes the list's end up.
    for (const markup of [
      footer({ toast: reason, whole: true }),
      footer({ toast: reason, whole: true, card: 'Stop' }),
      footer({ toast: reason, whole: true, ticked: 3 }),
    ]) {
      const classes = /^<div class="([^"]*)"/.exec(markup)?.[1].split(' ');
      assert.ok(classes, markup);
      assert.ok(classes.includes('relative'), classes.join(' '));
      assert.ok(classes.includes('-mt-launcher-footer'), classes.join(' '));
      assert.ok(classes.includes('shrink-0'), classes.join(' '));
      assert.ok(!classes.includes('absolute'), classes.join(' '));
    }
    // A plain note stays over the list's end, as the list keeps clear.
    for (const markup of [
      footer({ toast: 'Copied' }),
      footer({ toast: reason, whole: false }),
      footer({ whole: true, details: '1 file · 2 MB' }),
    ]) {
      assert.match(markup, /^<div class="absolute inset-x-0 bottom-0 flex /);
    }
  });

  test('where a run would save gives way while the reason is shown whole', () => {
    const line = 'Saves beside the original';
    assert.doesNotMatch(
      footer({ toast: reason, whole: true, savesTo: line }),
      /launcher-saves-to/,
    );
    // So it does with the ⌘K panel open, when it is else drawn here.
    assert.doesNotMatch(
      footer({ toast: reason, whole: true, savesTo: line, panel: true }),
      /launcher-saves-to/,
    );
    // A plain note keeps it beside, while the panel lies over the rows.
    assert.match(
      footer({ toast: 'Copied', savesTo: line, panel: true }),
      /launcher-saves-to/,
    );
  });

  test('with no note, what is known of what is held is never drawn as a card', () => {
    const markup = footer({ whole: true, details: '1 file · 2 MB' });
    assert.doesNotMatch(markup, /rounded-launcher-card-css/);
    assert.match(markup, /\btruncate\b/);
  });
});
