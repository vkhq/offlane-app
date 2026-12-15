import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  classifyDrop,
  edgeScroll,
  fieldText,
  kindsOfDrag,
  linkInList,
  MAX_FIELD_TEXT,
} from '../../shared/launcher/dropped';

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

  test('the list scrolls near its ends only', () => {
    assert.ok(edgeScroll(105, 100, 400) < 0);
    assert.ok(edgeScroll(395, 100, 400) > 0);
    assert.equal(edgeScroll(250, 100, 400), 0);
    assert.equal(edgeScroll(90, 100, 400), 0);
  });
});
