import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  expandPaths,
  type PasteSource,
  PastedImages,
  readPaste,
} from '../../main/pageFiles';
import {
  addItems,
  dropAction,
  pageTakes,
  pasteIsPage,
  ROW_DRAG,
} from '../../renderer/toolkit/pageDrops';
import {
  filesInFolder,
  isPackageName,
  leftOutNote,
  MAX_PASTED_IMAGE_BYTES,
  pastedImageName,
} from 'offlane-core/shared/pageInput';

describe('a drop or paste on a tool page', () => {
  test('files are taken; text, links and rows put in order are left be', () => {
    assert.equal(dropAction({ types: ['Files'], overlay: false }), 'take');
    assert.equal(
      dropAction({ types: ['text/plain'], overlay: false }),
      'leave',
    );
    assert.equal(
      dropAction({ types: ['text/uri-list'], overlay: false }),
      'leave',
    );
    assert.equal(dropAction({ types: [ROW_DRAG], overlay: false }), 'leave');
  });

  test('under a dialog, menu or the player, files are refused, not opened', () => {
    assert.equal(dropAction({ types: ['Files'], overlay: true }), 'refuse');
  });

  test('⌘V is the page’s only outside fields and overlays', () => {
    const plain = { textField: false, overlay: false, defaultPrevented: false };
    assert.equal(pasteIsPage(plain), true);
    assert.equal(pasteIsPage({ ...plain, textField: true }), false);
    assert.equal(pasteIsPage({ ...plain, overlay: true }), false);
    assert.equal(pasteIsPage({ ...plain, defaultPrevented: true }), false);
  });

  test('what has run, is starting, or is in the editor is never replaced', () => {
    const open = { files: true, locked: false, busy: false, editing: false };
    assert.equal(pageTakes(open), 'add');
    assert.equal(pageTakes({ ...open, locked: true }), 'offer');
    assert.equal(pageTakes({ ...open, busy: true }), 'offer');
    assert.equal(pageTakes({ ...open, editing: true }), 'offer');
    assert.equal(pageTakes({ ...open, files: false }), 'none');
  });
});

describe('adding what a page is given', () => {
  const nameOf = (item: string) => item;

  test('as the drop zone does: wrong kinds refused, the rest added', () => {
    const result = addItems(['a.mp4'], ['b.mov', 'c.pdf'], {
      accepts: ['video'],
      nameOf,
    });
    assert.deepEqual(result, {
      next: ['a.mp4', 'b.mov'],
      refused: ['c.pdf'],
      added: 1,
    });
  });

  test('one file at a time takes the place of the last', () => {
    const result = addItems(['a.mp4'], ['b.mov', 'c.mov'], {
      single: true,
      accepts: ['video'],
      nameOf,
    });
    assert.deepEqual(result.next, ['b.mov']);
    assert.equal(result.added, 1);
  });

  test('nothing taken adds nothing', () => {
    const result = addItems(['a.mp4'], ['c.pdf'], {
      accepts: ['video'],
      nameOf,
    });
    assert.equal(result.next, null);
    assert.deepEqual(result.refused, ['c.pdf']);
  });

  test('a tool that lists its extensions refuses others of its kind', () => {
    const result = addItems([], ['a.docx', 'b.ipynb', 'c.md'], {
      accepts: ['document'],
      extensions: ['docx', 'md'],
      nameOf,
    });
    assert.deepEqual(result, {
      next: ['a.docx', 'c.md'],
      refused: ['b.ipynb'],
      added: 2,
    });
  });
});

describe('a folder’s files', () => {
  test('only those directly inside, not hidden, in Finder’s order', () => {
    const { names, left } = filesInFolder([
      { name: 'clip 10.mov', kind: 'file' },
      { name: 'clip 2.mov', kind: 'file' },
      { name: '.DS_Store', kind: 'file' },
      { name: 'More', kind: 'folder' },
      { name: 'alias', kind: 'link' },
    ]);
    assert.deepEqual(names, ['clip 2.mov', 'clip 10.mov']);
    assert.equal(left, 2);
  });

  test('at most the limit, the rest counted', () => {
    const entries = Array.from({ length: 5 }, (_, at) => ({
      name: `${at}.mov`,
      kind: 'file' as const,
    }));
    const { names, left } = filesInFolder(entries, 3);
    assert.equal(names.length, 3);
    assert.equal(left, 2);
  });

  test('packages are known by their extension', () => {
    assert.equal(isPackageName('Safari.app'), true);
    assert.equal(isPackageName('Photos Library.photoslibrary'), true);
    assert.equal(isPackageName('Holiday 2.0'), false);
    assert.equal(isPackageName('Holiday'), false);
  });

  test('what was left out is said, and nothing when nothing was', () => {
    assert.equal(leftOutNote({ left: 0 }), '');
    assert.match(leftOutNote({ left: 1 }), /^1 item was left out/);
    assert.match(leftOutNote({ left: 1200 }), /^1,200 items were left out/);
    assert.match(leftOutNote({ left: 0, tooBig: true }), /100 MB/);
  });

  test('a pasted picture is named as a person reads it', () => {
    assert.equal(
      pastedImageName(new Date(2026, 10, 30, 9, 5, 7)),
      'Pasted Image 2026-11-30 at 09.05.07.png',
    );
  });
});

describe('reading files for a page (main)', () => {
  let dir: string;
  beforeEach(() => {
    // Reached through a link on macOS, so compared by its real path.
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-page-')));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const file = (...parts: string[]) => {
    const at = path.join(dir, ...parts);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, 'x');
    return at;
  };

  test('a folder gives its own files; subfolders, packages and links don’t', () => {
    const a = file('Clips', 'a.mov');
    file('Clips', '.hidden.mov');
    file('Clips', 'Deeper', 'b.mov');
    file('Clips', 'Tool.app', 'Contents', 'x');
    symlinkSync(a, path.join(dir, 'Clips', 'alias.mov'));
    const found = expandPaths([path.join(dir, 'Clips')]);
    assert.deepEqual(found.paths, [a]);
    assert.equal(found.left, 3);
  });

  test('files given stay in order, each once, up to the limit', () => {
    const a = file('a.mov');
    const b = file('b.mov');
    const c = file('c.mov');
    const found = expandPaths([b, a, b, c], 2);
    assert.deepEqual(found.paths, [b, a]);
    assert.equal(found.left, 1);
  });

  test('a package or a missing file given is left out', () => {
    mkdirSync(path.join(dir, 'Tool.app'));
    const found = expandPaths([
      path.join(dir, 'Tool.app'),
      path.join(dir, 'gone.mov'),
    ]);
    assert.deepEqual(found, { paths: [], left: 2 });
  });

  const source = (over: Partial<PasteSource> = {}): PasteSource => ({
    concealed: async () => false,
    filePaths: () => [],
    readPng: async () => null,
    ...over,
  });

  test('a paste gives Finder’s files first', async () => {
    const a = file('a.mov');
    const images = new PastedImages(path.join(dir, 'pasted'));
    const found = await readPaste(
      source({
        filePaths: () => [a],
        readPng: async () => {
          throw new Error('not read');
        },
      }),
      images,
    );
    assert.deepEqual(found.paths, [a]);
  });

  test('else a picture, written to a file of its own', async () => {
    const images = new PastedImages(path.join(dir, 'pasted'));
    const found = await readPaste(
      source({ readPng: async () => new Uint8Array([1, 2, 3]) }),
      images,
    );
    assert.equal(found.paths.length, 1);
    assert.match(path.basename(found.paths[0]), /^Pasted Image .+\.png$/);
  });

  test('nothing is read from a clipboard marked concealed', async () => {
    let read = false;
    const found = await readPaste(
      source({
        concealed: async () => true,
        filePaths: () => {
          read = true;
          return [];
        },
      }),
      new PastedImages(path.join(dir, 'pasted')),
    );
    assert.deepEqual(found, { paths: [], left: 0, concealed: true });
    assert.equal(read, false);
  });

  test('nor if whether it is can’t be told', async () => {
    const found = await readPaste(
      source({
        concealed: async () => {
          throw new Error('can’t tell');
        },
        filePaths: () => [file('a.mov')],
      }),
      new PastedImages(path.join(dir, 'pasted')),
    );
    assert.deepEqual(found, { paths: [], left: 0, concealed: true });
  });

  test('a pasted picture is the person’s only', () => {
    const images = new PastedImages(path.join(dir, 'pasted'));
    const made = images.save(Buffer.from('png'));
    assert.equal(statSync(made).mode & 0o777, 0o600);
    assert.equal(statSync(path.dirname(made)).mode & 0o777, 0o700);
  });

  test('a picture too big isn’t read', async () => {
    let max = 0;
    const found = await readPaste(
      source({
        readPng: async (limit) => {
          max = limit;
          return 'too-big';
        },
      }),
      new PastedImages(path.join(dir, 'pasted')),
    );
    assert.equal(max, MAX_PASTED_IMAGE_BYTES);
    assert.equal(found.tooBig, true);
  });

  test('pasted pictures older than a day are swept', () => {
    const images = new PastedImages(path.join(dir, 'pasted'));
    const old = images.save(new Uint8Array([1]));
    const kept = images.save(new Uint8Array([2]));
    const day = 24 * 60 * 60 * 1000;
    const then = new Date(Date.now() - 2 * day);
    utimesSync(path.dirname(old), then, then);
    images.sweep();
    const left = readdirSync(path.join(dir, 'pasted'));
    assert.deepEqual(left, [path.basename(path.dirname(kept))]);
  });
});
