import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { FILE_KINDS } from 'offlane-core/shared/fileKinds';
import type { ToolInfo } from 'offlane-core/shared/launcher/fileTools';
import {
  fitsPicked,
  ANY_FILE_TOOLS,
  kindsToPick,
  openInstead,
  pageFilesNote,
  refusalNote,
  splitByKind,
  takesFilesOnPage,
} from '../../shared/acceptFiles';

const name = (item: string) => (item.startsWith('http') ? null : item);

describe('splitting files by kind', () => {
  test('a tool for videos takes videos, whatever the case of the name', () => {
    assert.deepEqual(
      splitByKind(['a.mov', 'B.MOV', 'c.Mp4'], name, ['video']),
      {
        accepted: ['a.mov', 'B.MOV', 'c.Mp4'],
        refused: [],
      },
    );
  });

  test('only refused', () => {
    assert.deepEqual(splitByKind(['notes.pdf'], name, ['video']), {
      accepted: [],
      refused: ['notes.pdf'],
    });
  });

  test('a mixture keeps the right ones, in order', () => {
    assert.deepEqual(
      splitByKind(['a.mov', 'notes.pdf', 'b.mp4', 'song.mp3'], name, ['video']),
      { accepted: ['a.mov', 'b.mp4'], refused: ['notes.pdf', 'song.mp3'] },
    );
  });

  test('a document is refused by a tool for other kinds', () => {
    assert.deepEqual(
      splitByKind(['report.docx', 'a.mov'], name, ['video']).refused,
      ['report.docx'],
    );
    assert.deepEqual(
      splitByKind(['report.docx', 'sheet.xlsx'], name, ['pdf', 'document'])
        .refused,
      [],
    );
  });

  test('any file, an unknown kind and a link are taken', () => {
    assert.deepEqual(splitByKind(['notes.pdf'], name, ['file']).refused, []);
    assert.deepEqual(splitByKind(['data.xyz'], name, ['video']).refused, []);
    assert.deepEqual(
      splitByKind(['https://a.example/v'], name, ['video']).refused,
      [],
    );
  });

  test('a tool that takes two kinds takes both', () => {
    assert.deepEqual(
      splitByKind(['a.mov', 'b.wav', 'c.png'], name, ['audio', 'video'])
        .refused,
      ['c.png'],
    );
  });
});

describe('a tool that takes only some extensions', () => {
  const office = ['docx', 'md', 'json'];

  test('takes files with one of them, whatever the case', () => {
    assert.deepEqual(
      splitByKind(
        ['a.docx', 'B.MD', 'c.ipynb', 'd.mov', 'https://x.test/a.docx'],
        name,
        ['document'],
        office,
      ),
      {
        accepted: ['a.docx', 'B.MD', 'https://x.test/a.docx'],
        refused: ['c.ipynb', 'd.mov'],
      },
    );
  });

  test('a file of another kind named as one of them is taken, one with none refused', () => {
    assert.deepEqual(
      splitByKind(
        ['data.json', 'README', 'notes.'],
        name,
        ['document'],
        office,
      ),
      { accepted: ['data.json'], refused: ['README', 'notes.'] },
    );
  });

  const formats = 'Word, Markdown and more';

  test('one of its kind it doesn’t take is said to be one it doesn’t', () => {
    assert.equal(
      refusalNote('Convert to PDF', ['document'], ['book.ipynb'], 0, formats),
      'Convert to PDF takes Word, Markdown and more, but not “book.ipynb”.',
    );
    assert.equal(
      refusalNote(
        'Convert to PDF',
        ['document'],
        ['a.tex', 'b.org'],
        0,
        formats,
      ),
      'Convert to PDF takes Word, Markdown and more, but none of these 2 files.',
    );
  });

  test('one of another kind is said to be what it is', () => {
    assert.equal(
      refusalNote('Convert to PDF', ['document'], ['clip.mov'], 0, formats),
      'Convert to PDF takes Word, Markdown and more. “clip.mov” is a video.',
    );
    assert.equal(
      refusalNote('Convert to PDF', ['document'], ['a.tex'], 2, formats),
      '“a.tex” was left out: Convert to PDF takes Word, Markdown and more.',
    );
  });
});

describe('what is said', () => {
  test('one file, none added', () => {
    assert.equal(
      refusalNote('Trim Video', ['video'], ['notes.pdf'], 0),
      'Trim Video takes videos. “notes.pdf” is a PDF.',
    );
  });

  test('several of one kind, and of several', () => {
    assert.equal(
      refusalNote('Trim Video', ['video'], ['a.png', 'b.jpg'], 0),
      'Trim Video takes videos. These 2 files are images.',
    );
    assert.equal(
      refusalNote('Trim Video', ['video'], ['a.png', 'b.pdf'], 0),
      'Trim Video takes videos. None of these 2 files is.',
    );
  });

  test('documents, as the others are said', () => {
    assert.equal(
      refusalNote('Trim Video', ['video'], ['report.docx'], 0),
      'Trim Video takes videos. “report.docx” is a document.',
    );
    assert.equal(
      refusalNote('Trim Video', ['video'], ['a.docx', 'b.xlsx'], 0),
      'Trim Video takes videos. These 2 files are documents.',
    );
    assert.equal(
      refusalNote('Translate', ['pdf', 'document'], ['a.mov'], 0),
      'Translate takes PDFs and documents. “a.mov” is a video.',
    );
  });

  test('some added: how many were left out', () => {
    assert.equal(
      refusalNote('Transcribe', ['audio', 'video'], ['a.png'], 2),
      '“a.png” was left out: Transcribe takes sound files and videos.',
    );
    assert.equal(
      refusalNote('Trim Video', ['video'], ['a.png', 'b.pdf'], 1),
      '2 files were left out: Trim Video takes videos.',
    );
  });
});

describe('where else they could go', () => {
  const tools: ToolInfo[] = [
    { id: 'trim-video', name: 'Trim Video', accepts: ['video'] },
    { id: 'compress-pdf', name: 'Compress PDF', accepts: ['pdf'] },
    { id: 'merge-pdfs', name: 'Merge PDFs', accepts: ['pdf'] },
    { id: 'split-pdf', name: 'Split PDF', accepts: ['pdf'] },
    { id: 'sign-pdf', name: 'Sign PDF', accepts: ['pdf'], oneFile: true },
    { id: 'delete-pages', name: 'Delete Pages', accepts: ['pdf'] },
    { id: 'batch-rename', name: 'Batch Rename', accepts: ['file'] },
    { id: 'extract-text', name: 'Extract Text', accepts: ['image', 'pdf'] },
    {
      id: 'translate',
      name: 'Translate',
      accepts: ['pdf', 'document'],
      readsText: true,
    },
  ];
  const all = new Set(tools.map(({ id }) => id));
  const ids = (list: ToolInfo[]) => list.map(({ id }) => id);

  test('ready tools for their kind, by name, three at most', () => {
    assert.deepEqual(
      ids(openInstead(['notes.pdf'], tools, all, [], 'trim-video')),
      ['compress-pdf', 'delete-pages', 'extract-text'],
    );
  });

  test('none that isn’t ready, nor the tool itself', () => {
    const ready = new Set(['trim-video', 'merge-pdfs']);
    assert.deepEqual(
      ids(openInstead(['notes.pdf'], tools, ready, [], 'trim-video')),
      ['merge-pdfs'],
    );
    assert.deepEqual(
      ids(openInstead(['a.mov'], tools, all, [], 'trim-video')),
      [],
    );
  });

  test('a document, to a tool that can read it, and only then', () => {
    assert.deepEqual(
      ids(openInstead(['report.docx'], tools, all, [], 'trim-video')),
      ['translate'],
    );
    // A sheet is a document that isn't read as text.
    assert.deepEqual(
      ids(openInstead(['sheet.xlsx'], tools, all, [], 'trim-video')),
      [],
    );
    assert.deepEqual(
      ids(openInstead(['a.docx', 'b.xlsx'], tools, all, [], 'trim-video')),
      [],
    );
  });

  test('several files: those that take them all at once', () => {
    assert.deepEqual(
      ids(openInstead(['a.pdf', 'b.png'], tools, all, [], 'trim-video')),
      ['extract-text'],
    );
  });
});

describe('where Convert Spreadsheet is offered instead', () => {
  const sheets = catalog.find(
    ({ manifest }) => manifest.id === 'convert-spreadsheet',
  )?.manifest;
  const tools: ToolInfo[] = [
    { id: 'trim-video', name: 'Trim Video', accepts: ['video'] },
    {
      id: 'convert-spreadsheet',
      name: 'Convert Spreadsheet',
      accepts: sheets?.accepts ?? [],
      extensions: sheets?.extensions,
    },
  ];
  const all = new Set(tools.map(({ id }) => id));
  const ids = (list: ToolInfo[]) => list.map(({ id }) => id);

  test('for sheets and JSON a video tool refused, and not for writing', () => {
    assert.ok(sheets?.extensions);
    for (const name of ['Budget.XLSX', 'old.xls', 'a.ods', 'b.csv', 'c.json']) {
      assert.deepEqual(
        ids(openInstead([name], tools, all, [], 'trim-video')),
        ['convert-spreadsheet'],
        name,
      );
    }
    for (const name of ['notes.docx', 'deck.pptx', 'data.xml']) {
      assert.deepEqual(
        ids(openInstead([name], tools, all, [], 'trim-video')),
        [],
        name,
      );
    }
  });
});

describe('a tool picked first in the launcher', () => {
  const row = (title: string, kind?: (typeof FILE_KINDS)[number]) => ({
    source: 'file' as const,
    title,
    kind,
  });

  test('looks for its kinds, and those of the extensions it lists', () => {
    assert.deepEqual(kindsToPick(['video']), ['video']);
    assert.deepEqual(kindsToPick(['file']), FILE_KINDS);
    // JSON is no document, so files of no kind are looked for too.
    assert.deepEqual(kindsToPick(['document'], ['xlsx', 'csv', 'json']), [
      'document',
      'file',
    ]);
    assert.deepEqual(kindsToPick(['document'], ['xlsx', 'csv']), ['document']);
  });

  test('takes only the files named with an extension it lists', () => {
    const extensions = ['xlsx', 'csv', 'json'];
    const kinds = kindsToPick(['document'], extensions);
    assert.equal(
      fitsPicked(row('Q3.XLSX', 'document'), kinds, extensions),
      true,
    );
    assert.equal(fitsPicked(row('rows.json', 'file'), kinds, extensions), true);
    assert.equal(
      fitsPicked(row('notes.docx', 'document'), kinds, extensions),
      false,
    );
    assert.equal(fitsPicked(row('a.zip', 'file'), kinds, extensions), false);
    // Never a folder, whatever its name.
    assert.equal(
      fitsPicked({ ...row('x.csv'), folder: true }, kinds, extensions),
      false,
    );
  });

  test('a tool that lists none takes every file of its kinds', () => {
    assert.equal(fitsPicked(row('a.mov', 'video'), ['video']), true);
    assert.equal(fitsPicked(row('a.pdf', 'pdf'), ['video']), false);
    assert.equal(
      fitsPicked({ source: 'app', title: 'a.mov', kind: 'video' }, ['video']),
      false,
    );
  });
});

describe('tools ⇥ can and can’t pick first', () => {
  const manifestOf = (id: string) => {
    const entry = catalog.find(({ manifest }) => manifest.id === id);
    assert.ok(entry, id);
    return entry.manifest;
  };
  const kindsOf = (id: string) => {
    const { accepts, extensions } = manifestOf(id);
    return kindsToPick(accepts ?? [], extensions);
  };
  const onPage = (id: string) => {
    const { accepts, extensions } = manifestOf(id);
    return takesFilesOnPage(id, accepts ?? [], extensions);
  };

  test('an Images tool has kinds to look for; the archive tools have none', () => {
    assert.deepEqual(kindsOf('compress-images'), ['image']);
    // Why ⇥ did nothing on them: their manifests name no kind of file, so
    // there is nothing to look for, and no row of theirs for a file held.
    assert.deepEqual(kindsOf('create-archive'), []);
    assert.deepEqual(kindsOf('extract-archive'), []);
  });

  test('the archive tools take their files on their page alone', () => {
    assert.equal(onPage('create-archive'), true);
    assert.equal(onPage('extract-archive'), true);
    for (const id of ANY_FILE_TOOLS) assert.equal(onPage(id), true, id);
  });

  test('no other tool is said to, whether it takes files or not', () => {
    for (const { manifest } of catalog) {
      if (ANY_FILE_TOOLS.has(manifest.id)) continue;
      assert.equal(onPage(manifest.id), false, manifest.id);
    }
    assert.equal(takesFilesOnPage('record-screen', []), false);
  });

  test('once such a tool names its kinds, it is picked first instead', () => {
    assert.equal(takesFilesOnPage('create-archive', ['file']), false);
    assert.equal(takesFilesOnPage('extract-archive', [], ['zip']), false);
  });

  test('the note says what to press instead', () => {
    assert.equal(
      pageFilesNote('Create Archive'),
      'Press ↵ to open Create Archive, then add its files there',
    );
  });
});
