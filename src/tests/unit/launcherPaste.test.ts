import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pathsInText } from 'offlane-core/shared/launcher/clipboardForms';

describe('paths in text', () => {
  const of = (text: string) => pathsInText(text, '/Users/me');

  test('whole, from home, quoted, escaped, or as an address', () => {
    assert.deepEqual(of(' /a/b.mov\n'), ['/a/b.mov']);
    assert.deepEqual(of('~/Movies/a b.mov'), ['/Users/me/Movies/a b.mov']);
    assert.deepEqual(of("'/a/it’s 100%.mov'"), ['/a/it’s 100%.mov']);
    assert.deepEqual(of('"/a/b c.mov"'), ['/a/b c.mov']);
    assert.deepEqual(of('/a/b\\ c\\(1\\).mov'), [
      '/a/b\\ c\\(1\\).mov',
      '/a/b c(1).mov',
    ]);
    assert.deepEqual(of('file:///a/caf%C3%A9%20%25.mov'), ['/a/café %.mov']);
  });

  test('nothing else', () => {
    for (const text of [
      '',
      '/',
      '// a remark',
      'a/b.mov',
      '/a\n/b',
      'file://server/a',
      'file:///a%00b',
      'file:///%E0%A4%A',
      '~other/a',
      `/${'x'.repeat(4000)}`,
    ]) {
      assert.deepEqual(of(text), [], text.slice(0, 30));
    }
  });
});
