// SPDX-License-Identifier: GPL-3.0-or-later
// The launcher's list of captures: its rows and their words, what it says
// with none, what each row offers, and main's answers with a fake core:
// what is listed and may be named, what is asked before deleting and when
// a delete is the answer to it, and what the page is told afterwards.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import type { Capture } from 'offlane-core/shared/capture/types';
import type { RunResult } from 'offlane-core/shared/launcher/types';
import type { ListView, ViewPatch } from 'offlane-core/shared/launcher/views';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  KeptList,
  type Square,
  squareOf,
} from '../../../main/capture/keptList';
import { ConfirmDialog } from '../../../renderer/launcher/ConfirmDialog';
import { rowActionTitle } from '../../../shared/launcher/rowAction';
import {
  ALREADY_GONE,
  ASK_MS,
  CAPTURES_COMMAND,
  CAPTURES_VIEW_ID,
  DELETE_ALL_ID,
  deleteAllQuestion,
  deleteOneQuestion,
  deletedText,
  isKeptItem,
  keptActions,
  keptCapturesOf,
  keptPictureKey,
  keptPictureOf,
  keptRow,
  keptRowId,
  keptRowOf,
  keptRowSpoken,
  keptSentOn,
  keptView,
  lastsFor,
  NO_CAPTURES_KEPT,
  keptName,
  takenDay,
} from '../../../shared/capture/keptList';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

const FOR_PICTURES = 'a'.repeat(32);
const FOR_VIDEO = 'b'.repeat(32);

/** Recipes as the core lists them: one takes pictures, one recordings. */
const RECIPES = [
  {
    id: FOR_PICTURES,
    name: 'Picture for Email',
    accepts: ['image'],
    used: 3,
    problem: null,
  },
  {
    id: FOR_VIDEO,
    name: 'Video for Email',
    accepts: ['video'],
    used: 9,
    problem: null,
  },
];

/** 14:05 on 16 December 2026, by this machine's clock. */
const NOW = new Date(2026, 11, 16, 14, 5).getTime();

const picture = (id: string, at = NOW - 60_000): Capture => ({
  id,
  kind: 'picture',
  width: 2880,
  height: 1800,
  scale: 2,
  app: 'Safari',
  at,
});
const recording = (id: string): Capture => ({
  id,
  kind: 'recording',
  width: 1920,
  height: 1080,
  scale: 1,
  at: new Date(2026, 11, 15, 9, 12).getTime(),
  seconds: 65,
});

describe('the rows', () => {
  test('a picture’s row: what it is of, when, its size and its picture', () => {
    const row = keptRow(picture(A), NOW);
    assert.equal(row.id, keptRowId(A));
    assert.equal(row.title, 'Capture of Safari, 14:04');
    assert.equal(row.subtitle, 'Today');
    assert.equal(row.label, '2880 × 1800');
    assert.deepEqual(row.icon, { type: 'cached', key: keptPictureKey(A) });
    assert.deepEqual(row.actions, ['open', 'reveal', 'hold', 'delete']);
  });

  test('a row and its question name a picture by what was taken', () => {
    const [area, window] = keptCapturesOf({
      captures: [
        { ...picture(A), taken: 'area' },
        { ...picture(B), taken: 'window' },
      ],
    });
    const row = keptRow(area, NOW);
    assert.equal(row.title, 'Capture of an area, 14:04');
    assert.equal(
      keptRowSpoken(row),
      'Capture of an area, 14:04, Today, 2880 by 1800',
    );
    assert.equal(keptRow(window, NOW).title, 'Capture of Safari window, 14:04');
    assert.equal(
      deleteOneQuestion(area, NOW),
      'Delete the capture of an area from 14:04? It can’t be undone.',
    );
    assert.equal(
      deleteOneQuestion({ ...picture(A), taken: 'screen' }, NOW),
      'Delete the capture of the screen from 14:04? It can’t be undone.',
    );
  });

  test('a recording’s row has no picture, and says how long it lasts', () => {
    const row = keptRow(recording(B), NOW);
    assert.equal(row.title, 'Recording, 09:12');
    assert.equal(row.subtitle, 'Yesterday');
    assert.equal(row.label, '1:05, 1920 × 1080');
    assert.equal(row.icon, undefined);
  });

  test('a row says its file’s size, where main read it', () => {
    assert.equal(
      keptRow(picture(A), NOW, 2_412_345).label,
      '2880 × 1800, 2.4 MB',
    );
    assert.equal(
      keptRow(picture(A), NOW, 850_000).label,
      '2880 × 1800, 850 KB',
    );
    assert.equal(
      keptRow(recording(B), NOW, 31_000_000).label,
      '1:05, 1920 × 1080, 31 MB',
    );
    assert.equal(
      keptRowSpoken(keptRow(picture(A), NOW, 2_412_345)),
      'Capture of Safari, 14:04, Today, 2880 by 1800, 2.4 MB',
    );
    const view = keptView(
      [picture(A), recording(B)],
      NOW,
      new Map([[A, 4_000]]),
    );
    assert.deepEqual(
      view.sections[0].items.map(({ label }) => label),
      ['2880 × 1800, 4.0 KB', '1:05, 1920 × 1080'],
    );
  });

  test('every Captures row’s ↵ is said in the bar by its own words', () => {
    const view = keptView([picture(A), recording(B)], NOW);
    const said = view.sections
      .flatMap(({ items }) => items)
      .map((item) => [item.title, rowActionTitle(item.actions[0], item)]);
    assert.deepEqual(said, [
      ['Capture of Safari, 14:04', 'Open'],
      ['Recording, 09:12', 'Open'],
      ['Delete All Captures…', 'Delete All Captures…'],
    ]);
    // The command that opens the list, as other commands are.
    assert.equal(
      rowActionTitle('run', {
        id: CAPTURES_COMMAND.id,
        source: 'command',
        actions: ['run'],
      }),
      'Run Command',
    );
  });

  test('older ones say the day', () => {
    const at = new Date(2026, 11, 10, 8, 30).getTime();
    assert.equal(takenDay(at, NOW), 'Thu 10 Dec');
    assert.equal(
      keptRow(picture(A, at), NOW).title,
      'Capture of Safari, 08:30',
    );
    // One in the future, from a clock put back, counts as today's.
    assert.equal(takenDay(NOW + 3_600_000, NOW), 'Today');
  });

  test('a name says the time, so two of one app are told apart', () => {
    const one = picture(A, new Date(2026, 11, 16, 14, 7).getTime());
    const two = picture(B, new Date(2026, 11, 16, 14, 9).getTime());
    assert.equal(keptName(one), 'Capture of Safari, 14:07');
    assert.notEqual(keptName(one), keptName(two));
    // The ⌘K panel is named by the row's title.
    assert.equal(
      `Actions for ${keptRow({ ...one, app: 'TextEdit' }, NOW).title}`,
      'Actions for Capture of TextEdit, 14:07',
    );
  });

  test('how long a recording lasts', () => {
    assert.equal(lastsFor(0), '0:00');
    assert.equal(lastsFor(42.4), '0:42');
    assert.equal(lastsFor(725), '12:05');
    assert.equal(lastsFor(3729), '1:02:09');
  });

  test('each row is read as one, with × read as “by”', () => {
    assert.equal(
      keptRowSpoken(keptRow(picture(A), NOW)),
      'Capture of Safari, 14:04, Today, 2880 by 1800',
    );
    assert.equal(
      keptRowSpoken({ id: DELETE_ALL_ID, title: 'Delete All Captures…' }),
      'Delete All Captures',
    );
    // Any other row is read as it is drawn.
    assert.equal(
      keptRowSpoken({ id: 'tool:compress-video', title: 'Compress Video' }),
      undefined,
    );
  });

  test('the list: newest first as given, then Delete All Captures… on its own', () => {
    const view = keptView([picture(A), recording(B)], NOW);
    assert.equal(view.title, 'Captures');
    assert.deepEqual(
      view.sections.map(({ items }) => items.map(({ id }) => id)),
      [[keptRowId(A), keptRowId(B)], [DELETE_ALL_ID]],
    );
    const all = view.sections[1].items[0];
    assert.equal(all.title, 'Delete All Captures…');
    assert.deepEqual(all.actions, ['delete']);
  });

  test('with no captures, the list has no rows and says why', () => {
    const view = keptView([], NOW);
    assert.deepEqual(view.sections, []);
    assert.equal(view.empty, NO_CAPTURES_KEPT);
    assert.equal(
      NO_CAPTURES_KEPT,
      'No captures kept. Captures are kept for 7 days.',
    );
  });

  test('each action has a name to be read by', () => {
    assert.deepEqual(
      keptActions(A).map(({ id, title }) => [id, title]),
      [
        ['open', 'Open'],
        ['reveal', 'Show in Finder'],
        ['hold', 'Send to a Tool'],
        ['delete', 'Delete Capture'],
      ],
    );
    assert.equal(keptActions(A).at(-1)?.destructive, true);
    // The recipes that take it come after Send to a Tool, in a sub-menu,
    // each with its own name and choice.
    const withRecipes = keptActions(A, [{ id: FOR_PICTURES, name: 'Small' }]);
    assert.deepEqual(
      withRecipes.map(({ id, title }) => [id, title]),
      [
        ['open', 'Open'],
        ['reveal', 'Show in Finder'],
        ['hold', 'Send to a Tool'],
        ['run', 'Run Recipe'],
        ['delete', 'Delete Capture'],
      ],
    );
    assert.deepEqual(withRecipes[3].submenu, [
      {
        id: 'run',
        title: 'Small',
        group: 'tools',
        choice: `recipe:${FOR_PICTURES}`,
      },
    ]);
    assert.deepEqual(
      keptActions('all').map(({ title }) => title),
      ['Delete All Captures'],
    );
  });
});

describe('ids and the core’s answer', () => {
  test('rows and pictures are named by capture ids only', () => {
    assert.equal(keptRowOf(keptRowId(A)), A);
    assert.equal(keptRowOf(DELETE_ALL_ID), 'all');
    assert.equal(keptRowOf('kept-capture:../etc'), null);
    assert.equal(keptRowOf('tool:compress-video'), null);
    assert.equal(keptRowOf(42), null);
    assert.equal(keptPictureOf(keptPictureKey(A)), A);
    assert.equal(keptPictureOf('kept-capture-picture:x'), null);
    assert.ok(isKeptItem(CAPTURES_COMMAND.id));
    assert.ok(isKeptItem(DELETE_ALL_ID));
    assert.ok(!isKeptItem('command:history'));
  });

  test('what the core lists is checked, one by one', () => {
    assert.deepEqual(keptCapturesOf(null), []);
    assert.deepEqual(keptCapturesOf({ captures: 'all' }), []);
    const listed = keptCapturesOf({
      captures: [
        picture(A),
        { ...picture(B), id: 'not an id' },
        picture(A),
        { ...recording(C), seconds: -1 },
        { ...recording(B), file: '/secret/path.mov' },
      ],
    });
    assert.deepEqual(
      listed.map(({ id }) => id),
      [A, C, B],
    );
    // How long is kept only where it makes sense; nothing else comes along.
    assert.equal(listed[1].seconds, undefined);
    assert.equal(listed[2].seconds, 65);
    assert.equal('file' in listed[2], false);
  });
});

describe('the questions', () => {
  test('one, and every one with how many', () => {
    assert.equal(
      deleteOneQuestion(picture(A), NOW),
      'Delete the capture of Safari from 14:04? It can’t be undone.',
    );
    assert.equal(
      deleteOneQuestion(recording(B), NOW),
      'Delete the recording from yesterday at 09:12? It can’t be undone.',
    );
    assert.equal(
      deleteOneQuestion(
        { ...recording(B), app: 'Keynote' },
        new Date(2026, 11, 20, 10, 0).getTime(),
      ),
      'Delete the recording of Keynote from Tue 15 Dec at 09:12? It can’t be undone.',
    );
    assert.equal(deleteAllQuestion(1), 'Delete 1 capture? It can’t be undone.');
    assert.equal(
      deleteAllQuestion(1200),
      'Delete all 1,200 captures? They can’t be undone.',
    );
  });

  test('what is said once done', () => {
    assert.equal(deletedText(1, 0), 'Capture deleted');
    assert.equal(deletedText(3, 0), '3 captures deleted');
    assert.equal(
      deletedText(2, 1),
      '2 captures deleted. 1 capture couldn’t be deleted',
    );
    assert.equal(deletedText(0, 2), '2 captures couldn’t be deleted');
  });
});

describe('the dialog that asks', () => {
  const html = renderToStaticMarkup(
    createElement(ConfirmDialog, {
      question: deleteOneQuestion(picture(A), NOW),
      confirm: 'Delete',
      onConfirm: () => {},
      onCancel: () => {},
    }),
  );

  test('is an alert, named by its question', () => {
    assert.match(html, /role="alertdialog"/);
    assert.match(html, /aria-modal="true"/);
    const labelled = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    assert.ok(labelled);
    assert.ok(html.includes(`id="${labelled}"`));
    assert.ok(
      html.includes(
        'Delete the capture of Safari from 14:04? It can’t be undone.',
      ),
    );
  });

  test('has Cancel first, with the keys, then the button that does it', () => {
    const buttons = [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)];
    assert.deepEqual(
      buttons.map(([, , text]) => text),
      ['Cancel', 'Delete'],
    );
    assert.match(buttons[0][1], /autofocus/i);
    assert.doesNotMatch(buttons[1][1], /autofocus/i);
  });
});

describe('a picture’s square', () => {
  test('made in its proportions, its middle cut out', () => {
    assert.deepEqual(squareOf(2880, 1800, 128), {
      made: { width: 205, height: 128 },
      cut: { x: 38, y: 0, width: 128, height: 128 },
    });
    assert.deepEqual(squareOf(400, 1000, 128).cut, {
      x: 0,
      y: 96,
      width: 128,
      height: 128,
    });
  });

  test('never larger than the picture', () => {
    assert.deepEqual(squareOf(40, 20, 128), {
      made: { width: 40, height: 20 },
      cut: { x: 10, y: 0, width: 20, height: 20 },
    });
  });
});

// ---- Main's answers, with a fake core

class FakeCore {
  captures: Capture[] = [];
  calls: [string, unknown][] = [];
  failRemove = new Set<string>();
  /** Captures still kept whose file can't be had. */
  noFile = new Set<string>();
  recipes: unknown[] = RECIPES;
  /** What a recipe's run answers. */
  ran: unknown = {
    value: { kind: 'done', hide: true, toast: 'Recipe ran' },
    effects: [{ kind: 'hide' }],
  };
  async call(method: string, params?: unknown) {
    this.calls.push([method, params]);
    const id = (params as { id?: string } | undefined)?.id;
    const capture = this.captures.find((one) => one.id === id);
    switch (method) {
      case 'capture.list':
        return { captures: this.captures };
      case 'capture.remove':
        if (id && this.failRemove.has(id)) throw new Error('Couldn’t');
        if (!capture) throw new Error('That capture isn’t there');
        this.captures = this.captures.filter((one) => one.id !== id);
        return {};
      case 'capture.file':
        return {
          path:
            capture && !this.noFile.has(capture.id)
              ? `/Captures/${id}.${capture.kind === 'picture' ? 'png' : 'mov'}`
              : null,
        };
      case 'recipes.list':
        return { recipes: this.recipes };
      case 'launcher.run':
        return this.ran;
      default:
        throw new Error(`Unknown ${method}`);
    }
  }
  removed() {
    return this.calls
      .filter(([method]) => method === 'capture.remove')
      .map(([, params]) => (params as { id: string }).id);
  }
}

describe('main’s list', () => {
  let core: FakeCore;
  let now: number;
  let patches: ViewPatch[];
  let held: string[][];
  let pictured: [string, Square][];
  /** The files whose sizes were read, and each one's size; a file with
   *  none can't be read. */
  let sized: string[];
  let bytes: Map<string, number>;
  let kept: KeptList;

  const run = (itemId: string, action: string, choice?: string) =>
    kept.run({ itemId, action, query: '', ...(choice && { choice }) });
  const value = async (itemId: string, action: string) =>
    (await run(itemId, action)).value as RunResult;
  const open = async () => {
    const result = await value(CAPTURES_COMMAND.id, 'run');
    assert.equal(result.kind, 'push');
    return result as Extract<RunResult, { kind: 'push' }>;
  };

  beforeEach(() => {
    core = new FakeCore();
    core.captures = [picture(A), recording(B), picture(C)];
    now = NOW;
    patches = [];
    held = [];
    pictured = [];
    sized = [];
    bytes = new Map([
      [`/Captures/${A}.png`, 2_400_000],
      [`/Captures/${B}.mov`, 31_000_000],
    ]);
    kept = new KeptList({
      call: (method, params) => core.call(method, params),
      picture: async (file, square) => {
        pictured.push([file, square]);
        return 'data:image/png;base64,AA==';
      },
      size: async (file) => {
        sized.push(file);
        return bytes.get(file) ?? null;
      },
      hold: async (paths) => void held.push(paths),
      patch: (patch) => void patches.push(patch),
      now: () => now,
    });
  });

  test('the command opens the list, as the core keeps it', async () => {
    const result = await open();
    assert.equal(result.viewId, CAPTURES_VIEW_ID);
    const view = result.view as ListView;
    assert.deepEqual(
      view.sections[0].items.map(({ id }) => id),
      [keptRowId(A), keptRowId(B), keptRowId(C)],
    );
  });

  test('each row says its file’s size, read once, and never its file', async () => {
    const view = (await open()).view as ListView;
    assert.deepEqual(
      view.sections[0].items.map(({ label }) => label),
      ['2880 × 1800, 2.4 MB', '1:05, 1920 × 1080, 31 MB', '2880 × 1800'],
    );
    assert.ok(!JSON.stringify(view).includes('/Captures/'));
    assert.deepEqual(
      new Set(sized),
      new Set(bytes.keys()).add(`/Captures/${C}.png`),
    );
    // Listed again after a delete: the sizes known aren't read again.
    sized = [];
    await run(keptRowId(A), 'delete');
    await run(keptRowId(A), 'delete');
    const sections = (patches.at(-1) as { payload: ListView['sections'] })
      .payload;
    assert.deepEqual(
      sections[0].items.map(({ label }) => label),
      ['1:05, 1920 × 1080, 31 MB', '2880 × 1800'],
    );
    assert.deepEqual(sized, [`/Captures/${C}.png`]);
  });

  test('a capture whose file can’t be had shows no size, and still deletes', async () => {
    // The core still keeps it, but its file has gone: reading the sizes
    // mustn't drop it from what the page may name, or its Delete would
    // only ever say it had gone, and Delete All would leave it.
    core.noFile.add(A);
    core.noFile.add(B);
    const view = (await open()).view as ListView;
    assert.equal(view.sections[0].items[1].label, '1:05, 1920 × 1080');
    assert.deepEqual(await kept.pictures([keptPictureKey(A)]), {});
    assert.deepEqual(await value(keptRowId(A), 'delete'), {
      kind: 'done',
      hide: false,
      confirm: true,
      toast: 'Delete the capture of Safari from 14:04? It can’t be undone.',
    });
    await run(keptRowId(A), 'delete');
    assert.deepEqual(await value(keptRowId(B), 'delete'), {
      kind: 'done',
      hide: false,
      confirm: true,
      toast:
        'Delete the recording from yesterday at 09:12? It can’t be undone.',
    });
    await run(keptRowId(B), 'delete');
    assert.deepEqual(core.removed(), [A, B]);
    await run(DELETE_ALL_ID, 'delete');
    await run(DELETE_ALL_ID, 'delete');
    assert.deepEqual(core.captures, []);
  });

  test('with none kept, the list says so', async () => {
    core.captures = [];
    const view = (await open()).view as ListView;
    assert.deepEqual(view.sections, []);
    assert.equal(view.empty, NO_CAPTURES_KEPT);
  });

  test('open and Show in Finder hide the panel and show the file', async () => {
    await open();
    assert.deepEqual(await run(keptRowId(A), 'open'), {
      value: { kind: 'done', hide: true },
      effects: [{ kind: 'hide' }, { kind: 'open', path: `/Captures/${A}.png` }],
    });
    assert.deepEqual((await run(keptRowId(A), 'reveal')).effects, [
      { kind: 'hide' },
      { kind: 'reveal', paths: [`/Captures/${A}.png`] },
    ]);
  });

  test('Send to a Tool holds the file in the launcher, leaving the list', async () => {
    await open();
    assert.deepEqual(await value(keptRowId(A), 'hold'), {
      kind: 'done',
      hide: false,
      pop: true,
    });
    assert.deepEqual(held, [[`/Captures/${A}.png`]]);
    // The page clears what was typed to open the list.
    const sent = await value(keptRowId(A), 'hold');
    assert.equal(keptSentOn(keptRowId(A), 'hold', sent), true);
  });

  test('only a capture’s row sent on clears what was typed', () => {
    const popped: RunResult = { kind: 'done', hide: false, pop: true };
    assert.equal(keptSentOn(keptRowId(A), 'run', popped), true);
    assert.equal(keptSentOn(keptRowId(A), 'open', popped), false);
    assert.equal(keptSentOn(DELETE_ALL_ID, 'hold', popped), false);
    assert.equal(keptSentOn('tool:rotate-image', 'hold', popped), false);
    assert.equal(
      keptSentOn(keptRowId(A), 'hold', { kind: 'done', hide: false }),
      false,
    );
    assert.equal(
      keptSentOn(keptRowId(A), 'hold', { kind: 'done', hide: true, pop: true }),
      true,
    );
  });

  test('a row is taken only once listed, and until the list is dropped', async () => {
    await assert.rejects(run(keptRowId(A), 'open'), /isn’t there any more/);
    await open();
    await run(keptRowId(A), 'open');
    await assert.rejects(run(keptRowId(A), 'trash'), /can’t be done/);
    await assert.rejects(run(CAPTURES_COMMAND.id, 'delete'), /can’t be done/);
    kept.forget();
    await assert.rejects(run(keptRowId(A), 'open'), /isn’t there any more/);
    await assert.rejects(kept.run('rm -rf'), /Invalid request/);
    await assert.rejects(
      kept.run({ itemId: 'x'.repeat(500), action: 'open' }),
      /Invalid request/,
    );
    // None of them deleted or showed anything.
    assert.deepEqual(core.removed(), []);
  });

  test('a delete is asked about first, and done once it is asked again', async () => {
    await open();
    assert.deepEqual(await value(keptRowId(A), 'delete'), {
      kind: 'done',
      hide: false,
      confirm: true,
      toast: 'Delete the capture of Safari from 14:04? It can’t be undone.',
    });
    assert.deepEqual(core.removed(), []);
    now += 5_000;
    assert.deepEqual(await value(keptRowId(A), 'delete'), {
      kind: 'done',
      hide: false,
      toast: 'Capture deleted',
    });
    assert.deepEqual(core.removed(), [A]);
    // The page's list follows, and the row deleted can't be named again.
    assert.equal(patches.length, 1);
    assert.equal(patches[0].viewId, CAPTURES_VIEW_ID);
    assert.equal(patches[0].op, 'set-items');
    const sections = (patches[0] as { payload: ListView['sections'] }).payload;
    assert.deepEqual(
      sections[0].items.map(({ id }) => id),
      [keptRowId(B), keptRowId(C)],
    );
    await assert.rejects(run(keptRowId(A), 'open'), /isn’t there any more/);
  });

  test('a question answered No, gone stale or about another row deletes nothing', async () => {
    await open();
    await run(keptRowId(A), 'delete');
    await run(keptRowId(A), 'dismiss');
    assert.equal((await value(keptRowId(A), 'delete')).kind, 'done');
    assert.deepEqual(core.removed(), []);
    // Asked about A; B is asked about in turn, not deleted.
    const other = await value(keptRowId(B), 'delete');
    assert.equal((other as { confirm?: boolean }).confirm, true);
    assert.deepEqual(core.removed(), []);
    // Asked too long ago: asked again.
    now += ASK_MS + 1;
    const stale = await value(keptRowId(B), 'delete');
    assert.equal((stale as { confirm?: boolean }).confirm, true);
    assert.deepEqual(core.removed(), []);
    // The panel hid meanwhile: the question went with it.
    kept.forget();
    await open();
    const after = await value(keptRowId(B), 'delete');
    assert.equal((after as { confirm?: boolean }).confirm, true);
    assert.deepEqual(core.removed(), []);
  });

  test('Delete All asks with the count, and deletes those counted only', async () => {
    await open();
    assert.deepEqual(await value(DELETE_ALL_ID, 'delete'), {
      kind: 'done',
      hide: false,
      confirm: true,
      toast: 'Delete all 3 captures? They can’t be undone.',
    });
    // One taken meanwhile isn't one the person counted.
    const D = '44444444-4444-4444-8444-444444444444';
    core.captures = [picture(D, NOW), ...core.captures];
    assert.deepEqual(await value(DELETE_ALL_ID, 'delete'), {
      kind: 'done',
      hide: false,
      toast: '3 captures deleted',
    });
    assert.deepEqual(core.removed(), [A, B, C]);
    assert.deepEqual(
      core.captures.map(({ id }) => id),
      [D],
    );
  });

  test('Delete All says what couldn’t be deleted', async () => {
    core.failRemove.add(B);
    await open();
    await run(DELETE_ALL_ID, 'delete');
    assert.deepEqual(await value(DELETE_ALL_ID, 'delete'), {
      kind: 'done',
      hide: false,
      toast: '2 captures deleted. 1 capture couldn’t be deleted',
    });
    const sections = (patches.at(-1) as { payload: ListView['sections'] })
      .payload;
    assert.deepEqual(
      sections[0].items.map(({ id }) => id),
      [keptRowId(B)],
    );
  });

  test('Delete All with nothing listed asks nothing', async () => {
    core.captures = [];
    await open();
    assert.deepEqual(await value(DELETE_ALL_ID, 'delete'), {
      kind: 'done',
      hide: false,
      toast: NO_CAPTURES_KEPT,
    });
  });

  test('a capture gone meanwhile leaves the list, and says so', async () => {
    await open();
    core.captures = core.captures.filter(({ id }) => id !== A);
    await assert.rejects(run(keptRowId(A), 'open'), /isn’t there any more/);
    // Its row, left on the page, is deleted without a question: the list
    // is shown again without it.
    assert.deepEqual(await value(keptRowId(A), 'delete'), {
      kind: 'done',
      hide: false,
      toast: ALREADY_GONE,
    });
    const sections = (patches.at(-1) as { payload: ListView['sections'] })
      .payload;
    assert.deepEqual(
      sections[0].items.map(({ id }) => id),
      [keptRowId(B), keptRowId(C)],
    );
    assert.deepEqual(core.removed(), []);
  });

  test('a capture gone while its delete was asked about is said to be gone', async () => {
    await open();
    await run(keptRowId(A), 'delete');
    core.captures = core.captures.filter(({ id }) => id !== A);
    assert.deepEqual(await value(keptRowId(A), 'delete'), {
      kind: 'done',
      hide: false,
      toast: ALREADY_GONE,
    });
    const sections = (patches.at(-1) as { payload: ListView['sections'] })
      .payload;
    assert.deepEqual(
      sections[0].items.map(({ id }) => id),
      [keptRowId(B), keptRowId(C)],
    );
  });

  test('a delete the core refuses, of one still there, fails', async () => {
    core.failRemove.add(A);
    await open();
    await run(keptRowId(A), 'delete');
    await assert.rejects(run(keptRowId(A), 'delete'), /Couldn’t/);
  });

  test('Delete All counts one gone already as deleted', async () => {
    await open();
    await run(DELETE_ALL_ID, 'delete');
    core.captures = core.captures.filter(({ id }) => id !== C);
    assert.deepEqual(await value(DELETE_ALL_ID, 'delete'), {
      kind: 'done',
      hide: false,
      toast: '3 captures deleted',
    });
    assert.deepEqual(core.captures, []);
  });

  test('the rows outlive a hide, until the page drops the list', async () => {
    // As with a place kept until the panel shows again, or for a while:
    // the panel hides and shows with the list on the page, and main has
    // forgotten nothing.
    await open();
    kept.hidden();
    assert.equal((await run(keptRowId(A), 'open')).value.kind, 'done');
    assert.equal((await run(keptRowId(A), 'reveal')).value.kind, 'done');
    assert.deepEqual(
      (await kept.actions({ itemId: keptRowId(A) })).map(({ id }) => id),
      ['open', 'reveal', 'hold', 'run', 'delete'],
    );
    assert.deepEqual(Object.keys(await kept.pictures([keptPictureKey(A)])), [
      keptPictureKey(A),
    ]);
    await run(keptRowId(A), 'delete');
    assert.equal((await value(keptRowId(A), 'delete')).kind, 'done');
    assert.deepEqual(core.removed(), [A]);
    // The time is up, or a show isn't kept: the page drops the list, and
    // its rows can't be named again until it is opened anew.
    kept.forget();
    await assert.rejects(run(keptRowId(B), 'open'), /isn’t there any more/);
    assert.deepEqual(await kept.actions({ itemId: keptRowId(B) }), []);
    assert.deepEqual(await kept.pictures([keptPictureKey(C)]), {});
    await open();
    assert.equal((await run(keptRowId(B), 'open')).value.kind, 'done');
  });

  test('a hide drops the question asked, but not the rows', async () => {
    await open();
    await run(keptRowId(A), 'delete');
    kept.hidden();
    const again = await value(keptRowId(A), 'delete');
    assert.equal((again as { confirm?: boolean }).confirm, true);
    assert.deepEqual(core.removed(), []);
    assert.equal((await run(keptRowId(B), 'open')).value.kind, 'done');
  });

  test('opening the list anew drops a question asked before', async () => {
    await open();
    await run(keptRowId(A), 'delete');
    await open();
    const again = await value(keptRowId(A), 'delete');
    assert.equal((again as { confirm?: boolean }).confirm, true);
    assert.deepEqual(core.removed(), []);
  });

  test('Run Recipe offers the recipes that take the capture', async () => {
    await open();
    const recipesOf = async (id: string) =>
      (await kept.actions({ itemId: keptRowId(id) }))
        .find(({ title }) => title === 'Run Recipe')
        ?.submenu?.map(({ title, choice }) => [title, choice]);
    assert.deepEqual(await recipesOf(A), [
      ['Picture for Email', `recipe:${FOR_PICTURES}`],
    ]);
    assert.deepEqual(await recipesOf(B), [
      ['Video for Email', `recipe:${FOR_VIDEO}`],
    ]);
    // With none that takes it, or none to be had, there is no Run Recipe.
    core.recipes = [RECIPES[1]];
    assert.equal(await recipesOf(A), undefined);
    core.recipes = ['not a recipe'];
    assert.equal(await recipesOf(A), undefined);
  });

  test('a recipe picked runs on the capture held', async () => {
    await open();
    assert.deepEqual(await run(keptRowId(A), 'run', `recipe:${FOR_PICTURES}`), {
      value: { kind: 'done', hide: true, toast: 'Recipe ran' },
      effects: [{ kind: 'hide' }],
    });
    assert.deepEqual(held, [[`/Captures/${A}.png`]]);
    assert.deepEqual(core.calls.at(-1), [
      'launcher.run',
      { itemId: `recipe:${FOR_PICTURES}`, action: 'run', query: '' },
    ]);
  });

  test('a recipe’s run that leaves the panel open goes back to the main view', async () => {
    await open();
    core.ran = { value: { kind: 'done', hide: false, job: 'j1' }, effects: [] };
    const ran = await run(keptRowId(A), 'run', `recipe:${FOR_PICTURES}`);
    assert.deepEqual(ran, {
      value: { kind: 'done', hide: false, job: 'j1', pop: true },
      effects: [],
    });
    assert.equal(keptSentOn(keptRowId(A), 'run', ran.value), true);
    // One asked again, refused, or asking its options first stays.
    for (const value of [
      { kind: 'done', hide: false, confirm: true },
      { kind: 'done', hide: false, refused: 'Not allowed' },
      { kind: 'push', viewId: 'form', view: { type: 'list', sections: [] } },
    ]) {
      core.ran = { value, effects: [] };
      const again = await run(keptRowId(A), 'run', `recipe:${FOR_PICTURES}`);
      assert.deepEqual(again.value, value);
      assert.equal(keptSentOn(keptRowId(A), 'run', again.value), false);
    }
  });

  test('a recipe not offered for the capture isn’t run', async () => {
    await open();
    for (const choice of [
      `recipe:${FOR_VIDEO}`,
      'recipe:../x',
      'send:compress-video',
      undefined,
    ]) {
      await assert.rejects(
        run(keptRowId(A), 'run', choice),
        /can’t be done/,
        String(choice),
      );
    }
    await assert.rejects(
      kept.run({
        itemId: keptRowId(A),
        action: 'run',
        choice: 'x'.repeat(500),
      }),
      /Invalid request/,
    );
    assert.deepEqual(held, []);
    assert.ok(!core.calls.some(([method]) => method === 'launcher.run'));
  });

  test('actions are offered only for rows listed', async () => {
    assert.deepEqual(await kept.actions({ itemId: keptRowId(A) }), []);
    await open();
    assert.deepEqual(
      (await kept.actions({ itemId: keptRowId(A) })).map(({ id }) => id),
      ['open', 'reveal', 'hold', 'run', 'delete'],
    );
    assert.deepEqual(
      (await kept.actions({ itemId: DELETE_ALL_ID })).map(({ id }) => id),
      ['delete'],
    );
    assert.deepEqual(
      (await kept.actions({ itemId: CAPTURES_COMMAND.id })).map(({ id }) => id),
      ['run'],
    );
    assert.deepEqual(await kept.actions(null), []);
  });

  test('pictures are made only of pictures listed, in squares', async () => {
    const keys = [keptPictureKey(A), keptPictureKey(B), 'app:Finder'];
    assert.deepEqual(await kept.pictures(keys), {});
    await open();
    assert.deepEqual(await kept.pictures(keys), {
      [keptPictureKey(A)]: 'data:image/png;base64,AA==',
    });
    assert.deepEqual(pictured, [
      [`/Captures/${A}.png`, squareOf(2880, 1800, 128)],
    ]);
  });
});
