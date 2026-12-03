// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { Held } from '../../main/launcher/service/held';
import {
  actionsFor,
  checkGiven,
  type WindowActionsDeps,
} from '../../main/launcher/service/windowActions';
import {
  dialogKey,
  dropToolOf,
  moveSelection,
} from '../../renderer/components/dropActions';
import type { FileKind } from 'offlane-core/shared/fileKinds';
import { rowsForFiles } from 'offlane-core/shared/launcher/fileRows';
import {
  type ToolInfo,
  toolsForKinds,
} from 'offlane-core/shared/launcher/fileTools';
import type { HeldRow } from 'offlane-core/shared/launcher/held';
import type { Launch } from 'offlane-core/shared/launcher/launch';
import { rowFiles, windowStep } from 'offlane-core/shared/launcher/window';

const tools: ToolInfo[] = [
  { id: 'compress-video', name: 'Compress Video', accepts: ['video'] },
  { id: 'mute-video', name: 'Mute Video', accepts: ['video'] },
  { id: 'trim-video', name: 'Trim Video', accepts: ['video'], oneFile: true },
  { id: 'merge-videos', name: 'Merge Videos', accepts: ['video'] },
  { id: 'convert-audio', name: 'Convert Audio', accepts: ['audio'] },
];
const words = { doing: 'Doing', done: 'Done' };
const launches = new Map<string, Launch>([
  ['compress-video', { kind: 'instant', action: 'Compress', words }],
  [
    'mute-video',
    {
      kind: 'instant',
      action: 'Mute Video',
      words,
      refuses: ({ audioTracks }) =>
        audioTracks === 0 ? 'This video has no sound' : null,
    },
  ],
  ['trim-video', { kind: 'editor', action: 'Trim' }],
  ['merge-videos', { kind: 'combine', action: 'Merge' }],
  [
    'convert-audio',
    {
      kind: 'choice',
      action: 'Convert',
      words,
      choices: ['MP3', 'WAV'].map((format) => ({
        id: format.toLowerCase(),
        title: `Convert to ${format}`,
        values: { format },
      })),
    },
  ],
]);
const rowDeps = {
  toolsFor: (kinds: FileKind[]) => toolsForKinds(kinds, tools, [], {}, 0),
  launchOf: (toolId: string) => launches.get(toolId),
  usedFor: (kind: FileKind) =>
    kind === 'video' ? { 'mute-video': 3 } : ({} as Record<string, number>),
  lastFor: () => undefined,
};

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-window-')));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string) => {
  const at = path.join(dir, name);
  writeFileSync(at, 'x');
  return at;
};

/** The deps a request is answered with, its tokens main's own. */
function deps(
  tokens: Record<string, string> = {},
  more: Partial<WindowActionsDeps> = {},
): WindowActionsDeps {
  return {
    rows: rowDeps,
    filePath: (token) => tokens[token] ?? null,
    valuesOf: (row) =>
      row.choice ? { format: row.choice.toUpperCase() } : undefined,
    kindsOf: async (paths) =>
      paths.map((one) => (one.endsWith('.mov') ? 'video' : 'audio')),
    ...more,
  };
}

/** A row's id without its hold, which differs each time. */
const keyOf = (row: HeldRow) => row.id.split(':').slice(2).join(':');
const shape = <T extends HeldRow>(rows: readonly T[]) =>
  rows.map(({ id: _id, ...rest }, at) => ({ key: keyOf(rows[at]), ...rest }));

describe('what Home and History offer for files', () => {
  test('the same rows as the launcher holding the same files', async () => {
    const paths = [file('a.mov'), file('b.mov'), file('c.mp3')];
    const held = new Held({ ...rowDeps, push: () => {} });
    held.hold(paths, 'drop', { kinds: ['video', 'video', 'audio'] });
    const launcher = (held.state()?.rows ?? []).filter(
      (row) => row.section !== 'file',
    );
    const window = await actionsFor(
      paths.map((one) => ({ path: one })),
      deps(),
    );
    assert.ok(launcher.length > 0);
    assert.deepEqual(
      shape(window.rows).map(
        ({ values: _v, files: _f, byName: _b, ...rest }) => rest,
      ),
      shape(launcher),
    );
    // And both are one function's.
    assert.deepEqual(
      shape(window.rows).map(({ key }) => key),
      shape(rowsForFiles('h', ['video', 'video', 'audio'], [], rowDeps)).map(
        ({ key }) => key,
      ),
    );
  });

  test('each row says which files it opens with, and its values', async () => {
    const paths = [file('one.mov'), file('two.mov'), file('song.mp3')];
    const found = await actionsFor(
      paths.map((one) => ({ path: one })),
      deps(),
    );
    const compress = found.rows.find((row) =>
      keyOf(row).startsWith('compress-video@'),
    );
    assert.deepEqual(compress?.files, [0, 1]);
    const merge = found.rows.find((row) => row.toolId === 'merge-videos');
    assert.equal(merge?.byName, true);
    const mp3 = found.rows.find(
      (row) => keyOf(row) === 'convert-audio:mp3@audio',
    );
    assert.deepEqual(mp3?.values, { format: 'MP3' });
    assert.deepEqual(mp3?.files, [2]);
  });

  test('what is learnt in time dims a row, as in the launcher', async () => {
    const silent = file('silent.mov');
    const found = await actionsFor(
      [{ path: silent }],
      deps(
        {},
        {
          learn: async (files) =>
            files.map((one) => ({
              name: path.basename(one.path),
              ext: 'mov',
              kind: one.kind,
              count: 1,
              audioTracks: 0,
            })),
        },
      ),
    );
    const mute = found.rows.find((row) => row.toolId === 'mute-video');
    assert.equal(mute?.blocked?.reason, 'This video has no sound');
    assert.deepEqual(windowStep(mute ?? { blocked: undefined }), {
      step: 'say',
      note: 'This video has no sound',
    });
  });

  test('saved files go by their tokens, which main handed out', async () => {
    const pasted = file('pasted.mov');
    const found = await actionsFor([{ token: 'T1' }], deps({ T1: pasted }));
    assert.equal(found.label, 'pasted.mov');
    await assert.rejects(
      actionsFor([{ token: 'forged' }], deps({ T1: pasted })),
      /no longer known/,
    );
  });

  test('what a run made goes by its job, as main recorded it', async () => {
    const made = file('made.mov');
    const ref = { source: 'tool', jobId: 'j', index: 0 };
    const found = await actionsFor(
      [{ output: ref }],
      deps(
        {},
        {
          outputPath: (asked) => {
            assert.deepEqual(asked, ref);
            return made;
          },
        },
      ),
    );
    assert.equal(found.label, 'made.mov');
    await assert.rejects(
      actionsFor(
        [{ output: { source: 'tool', jobId: 'other', index: 0 } }],
        deps(
          {},
          {
            outputPath: () => {
              throw new Error('That file is no longer available.');
            },
          },
        ),
      ),
      /no longer available/,
    );
    // Not without main's records to look it up in.
    await assert.rejects(actionsFor([{ output: ref }], deps()), /Not a file/);
  });

  test('a file that isn’t there, or a folder, is refused', async () => {
    await assert.rejects(
      actionsFor([{ path: path.join(dir, 'gone.mov') }], deps()),
      /Couldn’t find gone\.mov/,
    );
    await assert.rejects(actionsFor([{ path: dir }], deps()), /Couldn’t find/);
  });

  test('nothing but files is taken from the page', () => {
    for (const bad of [
      [],
      'a.mov',
      [{ path: 'relative.mov' }],
      [{ path: '/a\0b' }],
      [{ token: '' }],
      [{ token: 'x'.repeat(65) }],
      [{}],
      [null],
      Array.from({ length: 1001 }, () => ({ path: '/a.mov' })),
    ]) {
      assert.throws(
        () => checkGiven(bad),
        String(JSON.stringify(bad)).slice(0, 40),
      );
    }
    assert.deepEqual(checkGiven([{ path: '/a/../b.mov' }]), [
      { path: '/b.mov' },
    ]);
  });

  test('no path reaches the page', async () => {
    const paths = [file('x.mov'), file('y.mp3')];
    const found = await actionsFor(
      paths.map((one) => ({ path: one })),
      deps(),
    );
    assert.ok(!JSON.stringify(found).includes('/'));
  });
});

describe('the dialog of what can be done', () => {
  test('a row opens with its files, joined ones by name', () => {
    const given = ['clip 10.mov', 'clip 2.mov', 'song.mp3'];
    assert.deepEqual(
      rowFiles({ files: [0, 1], byName: true }, given, (name) => name),
      ['clip 2.mov', 'clip 10.mov'],
    );
    assert.deepEqual(
      rowFiles({}, given, (name) => name),
      given,
    );
    // A place it wasn't given is left out.
    assert.deepEqual(
      rowFiles({ files: [2, 7] }, given, (name) => name),
      ['song.mp3'],
    );
  });

  test('a toolkit missing still opens its tool, where it is installed', () => {
    assert.deepEqual(
      windowStep({
        blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
      }),
      { step: 'open' },
    );
    assert.deepEqual(windowStep({}), { step: 'open' });
  });

  test('a drop on a tool’s card or link is for that tool', () => {
    const ids = new Set(['trim-video']);
    assert.equal(
      dropToolOf('/main_window/trim-video', '/main_window', ids),
      'trim-video',
    );
    assert.equal(dropToolOf('/main_window/history', '/main_window', ids), null);
    assert.equal(
      dropToolOf('/main_window/settings/x', '/main_window', ids),
      null,
    );
    assert.equal(dropToolOf('https://x/trim-video', '/main_window', ids), null);
    assert.equal(dropToolOf(null, '/main_window', ids), null);
  });

  test('Esc and ⌘W close it alone; arrows and ↵ choose', () => {
    const press = (key: string, code: string, more = {}) =>
      dialogKey({
        key,
        code,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        ...more,
      });
    assert.equal(press('Escape', 'Escape'), 'close');
    assert.equal(press('w', 'KeyW', { metaKey: true }), 'close');
    assert.equal(press('w', 'KeyW'), null);
    assert.equal(press('W', 'KeyW', { metaKey: true, shiftKey: true }), null);
    assert.equal(press('ArrowDown', 'ArrowDown'), 'down');
    assert.equal(press('ArrowUp', 'ArrowUp'), 'up');
    assert.equal(press('Enter', 'Enter'), 'pick');
    assert.equal(press('Enter', 'Enter', { metaKey: true }), null);
    assert.equal(press('a', 'KeyA'), null);
    assert.equal(moveSelection(0, -1, 3), 2);
    assert.equal(moveSelection(2, 1, 3), 0);
    assert.equal(moveSelection(0, 1, 0), 0);
  });
});
