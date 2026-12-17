import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import artBoxes from '../../renderer/launcher/artBoxes.json';
import { keptArt } from '../../renderer/launcher/captureArt';
import { measureArt } from '../../renderer/launcher/measureArt';
import {
  artTables,
  badges,
  boxOf,
  commandArt,
  fallbackArt,
  fileArt,
  folderArt,
  heldFileArt,
  otherArt,
  phraseArt,
  phraseArtOf,
  projectArt,
  reminderArt,
  type RowArt,
  toolArt,
} from '../../renderer/launcher/rowArt';
import { catalog } from 'offlane-core/shared';
import { FILE_KINDS } from 'offlane-core/shared/fileKinds';
import { offeredCatalog } from '../../renderer/tools/appTools';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { fallbackItems } from 'offlane-core/shared/launcher/fallbacks';
import { FOLDER_COMMANDS } from 'offlane-core/shared/folder/launcherCommands';
import {
  WINDOW_COMMANDS,
  WINDOW_MORE_COMMANDS,
} from 'offlane-core/shared/windows/commands';

describe('the pictures of the launcher’s rows', () => {
  test('every tool the app lists has one, and no tool that is gone', () => {
    const ids = offeredCatalog(catalog).map(({ manifest }) => manifest.id);
    assert.deepEqual(Object.keys(toolArt).sort(), ids.sort());
  });

  test('a tool’s action looks the same in every kind of tool it is in', () => {
    const same = [
      ['trim-video', 'trim-audio'],
      ['convert-video', 'convert-audio', 'convert-images'],
      ['merge-videos', 'merge-pdfs'],
      ['compress-video', 'compress-images', 'compress-pdf'],
      ['crop-video', 'crop-pdf'],
      ['rotate-video', 'rotate-images'],
      ['resize-video', 'resize-images'],
      ['remove-metadata', 'remove-pdf-metadata'],
    ];
    for (const [first, ...others] of same) {
      for (const other of others) {
        // One drawing, not a copy of it; only the tile tells them apart.
        assert.equal(toolArt[other].marks, toolArt[first].marks, other);
      }
    }
    assert.notEqual(toolArt['crop-pdf'].tile, toolArt['crop-video'].tile);
  });

  test('no tool shows a badge', () => {
    for (const [id, { badge }] of Object.entries(toolArt)) {
      assert.equal(badge, undefined, id);
    }
  });

  test('every command and fallback has one', () => {
    for (const { id } of APP_COMMANDS) assert.ok(commandArt[id], id);
    for (const { id } of fallbackItems) assert.ok(fallbackArt[id], id);
  });

  test('a phrase’s rows have their card’s, or else the terminal’s', () => {
    assert.equal(
      phraseArtOf('phrase:dont-sleep:dial'),
      phraseArt['dont-sleep'],
    );
    assert.equal(
      phraseArtOf('phrase:free-port:end-3000'),
      phraseArt['free-port'],
    );
    assert.equal(phraseArtOf('phrase:unknown:row'), otherArt.phrase);
    // Neither an id that isn't a phrase row's nor a card named after what
    // every object has finds a picture that isn't one.
    assert.equal(phraseArtOf('command:system-sleep'), otherArt.phrase);
    assert.equal(phraseArtOf('phrase:constructor:row'), otherArt.phrase);
  });

  test('every kind of file has its own', () => {
    assert.deepEqual(Object.keys(fileArt).sort(), [...FILE_KINDS].sort());
    const looks = FILE_KINDS.map((kind) => JSON.stringify(fileArt[kind]));
    assert.equal(new Set(looks).size, looks.length);
  });

  test('no two window commands look the same', () => {
    const looks = [...WINDOW_COMMANDS, ...WINDOW_MORE_COMMANDS].map(({ id }) =>
      JSON.stringify(commandArt[id]),
    );
    assert.equal(new Set(looks).size, looks.length);
  });

  test('the Offlane folder’s commands are folders, each its own', () => {
    const ids = [
      ...FOLDER_COMMANDS.map(({ id }) => id),
      'command:show-save-folder',
    ] as const;
    for (const id of ids) assert.equal(commandArt[id].tile, 'folder', id);
    const looks = ids.map((id) => JSON.stringify(commandArt[id]));
    assert.equal(new Set(looks).size, looks.length);
  });

  test('each is path data, with nothing left unfilled', () => {
    const all: RowArt[] = [
      ...Object.values(commandArt),
      ...Object.values(toolArt),
      ...Object.values(fileArt),
      ...Object.values(heldFileArt),
      ...Object.values(fallbackArt),
      ...Object.values(otherArt),
      ...Object.values(phraseArt),
      folderArt,
    ];
    for (const { marks, badge } of all) {
      assert.ok(marks.length > 0);
      for (const [, shape] of marks) {
        assert.match(shape, /^M[\d\s.,a-zA-Z-]+$/);
        assert.doesNotMatch(shape, /NaN|undefined/);
      }
      if (badge) assert.ok(badges[badge]);
    }
  });
});

describe('the boxes the pictures are fitted to their tiles by', () => {
  const every = Object.entries(artTables).flatMap(([table, rows]) =>
    Object.entries(rows).map(([key, art]) => ({
      name: `${table}/${key}`,
      art,
    })),
  );

  test('cover every table of pictures', () => {
    const tables = Object.values(artTables);
    for (const table of [
      toolArt,
      commandArt,
      phraseArt,
      otherArt,
      fallbackArt,
      heldFileArt,
      keptArt,
    ]) {
      assert.ok(tables.includes(table));
    }
    const pictures = new Set(every.map(({ art }) => art));
    for (const art of [
      ...Object.values(fileArt),
      folderArt,
      projectArt,
      reminderArt,
    ]) {
      assert.ok(pictures.has(art));
    }
  });

  test('are kept for every picture', () => {
    for (const { name, art } of every) assert.ok(boxOf(art), name);
  });

  test('are each what its picture measures', () => {
    // Run `npm run art-boxes` after drawing a picture, to measure it.
    for (const { name, art } of every) {
      assert.deepEqual(boxOf(art), measureArt(art.marks), name);
    }
  });

  test('are kept for no picture that is gone', () => {
    assert.deepEqual(
      Object.keys(artBoxes).sort(),
      every.map(({ name }) => name).sort(),
    );
  });
});
