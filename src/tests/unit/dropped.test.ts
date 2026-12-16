import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { catalog } from 'offlane-core/shared';
import { fileKindOf } from 'offlane-core/shared/fileKinds';
import { toolsForKinds } from 'offlane-core/shared/launcher/fileTools';
import {
  classifyDrop,
  DOCUMENT_TYPES,
  edgeScroll,
  fieldText,
  kindsOfDrag,
  linkInList,
  MAX_FIELD_TEXT,
  namesOfDrag,
  OTHER_NAMED_TYPES,
} from '../../shared/launcher/dropped';
import { offeredCatalog } from '../../renderer/tools/appTools';

const none = { files: 0, found: 0, uriList: '', text: '' };

describe('what a drop is', () => {
  test('files, before anything that comes with them', () => {
    assert.deepEqual(
      classifyDrop({
        files: 2,
        found: 2,
        uriList: 'https://example.com/a.png',
        text: 'a.png',
      }),
      { kind: 'files' },
    );
  });

  test('a link, or a picture from a page, which has no file here', () => {
    const url = 'https://example.com/a.png';
    assert.deepEqual(classifyDrop({ ...none, uriList: `${url}\r\n` }), {
      kind: 'link',
      url,
    });
    assert.deepEqual(classifyDrop({ ...none, files: 1, uriList: url }), {
      kind: 'link',
      url,
    });
    assert.deepEqual(classifyDrop({ ...none, text: ` ${url} ` }), {
      kind: 'link',
      url,
    });
  });

  test('only web links: not a file’s address, nor a script', () => {
    for (const uriList of ['file:///etc/passwd', 'javascript:alert(1)']) {
      assert.deepEqual(classifyDrop({ ...none, uriList }), { kind: 'nothing' });
    }
    assert.equal(
      linkInList('# a remark\nfile:///x\nhttps://example.com/'),
      'https://example.com/',
    );
  });

  test('a file still to be written', () => {
    assert.deepEqual(classifyDrop({ ...none, files: 1 }), { kind: 'promise' });
  });

  test('text, on one line and not too long', () => {
    assert.deepEqual(classifyDrop({ ...none, text: 'two\n lines ' }), {
      kind: 'text',
      text: 'two lines',
    });
    assert.equal(fieldText('x'.repeat(5000)).length, MAX_FIELD_TEXT);
    assert.deepEqual(classifyDrop({ ...none, text: ' \n ' }), {
      kind: 'nothing',
    });
  });
});

describe('what is being dragged', () => {
  const file = (type: string) => ({ kind: 'file', type });

  test('kinds, where every file tells its own', () => {
    assert.deepEqual(
      kindsOfDrag([file('video/mp4'), file('image/png'), file('text/plain')]),
      ['video', 'image', 'document'],
    );
    assert.deepEqual(kindsOfDrag([file('application/pdf')]), ['pdf']);
    assert.deepEqual(
      kindsOfDrag([
        file(
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ),
        file('application/vnd.ms-excel.sheet.macroEnabled.12'),
        file('text/csv'),
        file('application/epub+zip'),
      ]),
      ['document', 'document', 'document', 'document'],
    );
    // Any other type is a file of no kind of its own.
    assert.deepEqual(
      kindsOfDrag([file('application/zip'), file('application/json')]),
      ['file', 'file'],
    );
    // A folder has no type.
    assert.equal(kindsOfDrag([file('video/mp4'), file('')]), null);
    assert.equal(kindsOfDrag([{ kind: 'string', type: 'text/plain' }]), null);
    assert.equal(kindsOfDrag([]), null);
  });

  test('names, by what their types say of their extensions', () => {
    assert.deepEqual(
      namesOfDrag([
        file('application/vnd.ms-excel'),
        file('TEXT/CSV'),
        file('application/json'),
        file('text/markdown'),
        file('application/zip'),
        { kind: 'string', type: 'text/plain' },
      ]),
      ['dragged.xls', 'dragged.csv', 'dragged.json', 'dragged.md', ''],
    );
  });

  // As the launcher offers them while files are dragged over it.
  const listed = offeredCatalog(catalog).map(({ manifest }) => ({
    id: manifest.id,
    name: manifest.name,
    accepts: manifest.accepts ?? [],
    oneFile: manifest.oneFile,
    readsText: manifest.readsText,
    extensions: manifest.extensions,
  }));
  const offered = (...types: string[]) => {
    const items = types.map(file);
    const kinds = kindsOfDrag(items) ?? [];
    return toolsForKinds(kinds, listed, [], {}, 0, namesOfDrag(items)).map(
      ({ id }) => id,
    );
  };

  test('a tool that lists its extensions is offered for those alone', () => {
    const excel =
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const word =
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    assert.ok(offered(excel).includes('convert-spreadsheet'));
    assert.ok(offered(excel, 'text/csv').includes('convert-spreadsheet'));
    assert.ok(offered('application/json').includes('convert-spreadsheet'));
    assert.ok(!offered(word).includes('convert-spreadsheet'));
    assert.ok(!offered(excel, word).includes('convert-spreadsheet'));
    assert.ok(!offered('application/zip').includes('convert-spreadsheet'));
    // A sheet is no document a tool reads as text.
    assert.ok(!offered(excel).includes('summarize'));
    assert.ok(offered(word).includes('summarize'));
  });

  test('every extension a tool lists has a type a drag may give it', () => {
    for (const { manifest } of catalog) {
      for (const ext of manifest.extensions ?? []) {
        assert.ok(
          Object.hasOwn(DOCUMENT_TYPES, ext) ||
            Object.hasOwn(OTHER_NAMED_TYPES, ext),
          `${manifest.id}: ${ext}`,
        );
      }
    }
  });

  test('the list scrolls near its ends only', () => {
    assert.ok(edgeScroll(105, 100, 400) < 0);
    assert.ok(edgeScroll(395, 100, 400) > 0);
    assert.equal(edgeScroll(250, 100, 400), 0);
    assert.equal(edgeScroll(90, 100, 400), 0);
  });
});

describe('the types of documents', () => {
  // The core keeps its document extensions to itself, so they are read
  // from its source in the package the app is built with.
  const source = readFileSync(
    path.join(
      import.meta.dirname,
      '../../../node_modules/offlane-core/shared/fileKinds.ts',
    ),
    'utf8',
  );
  const list = /\n\s*document: \[([^\]]*)\]/.exec(source)?.[1];
  const coreExtensions = [...(list ?? '').matchAll(/'([a-z0-9]+)'/g)].map(
    ([, ext]) => ext,
  );

  test('there is an entry for every document extension of the core’s, and no other', () => {
    assert.ok(coreExtensions.length > 20);
    assert.deepEqual(
      Object.keys(DOCUMENT_TYPES).sort(),
      [...coreExtensions].sort(),
    );
    for (const ext of Object.keys(DOCUMENT_TYPES)) {
      assert.equal(fileKindOf(`a.${ext}`), 'document', ext);
    }
  });

  test('each type is a document while dragged, and named in lower case', () => {
    for (const [ext, types] of Object.entries(DOCUMENT_TYPES)) {
      assert.ok(types.length > 0, ext);
      for (const type of types) {
        assert.equal(type, type.toLowerCase(), type);
        assert.deepEqual(kindsOfDrag([{ kind: 'file', type }]), ['document']);
      }
    }
  });
});
