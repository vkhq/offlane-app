import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { copyFiles, fileItems } from '../../main/clipboardFiles';
import type { PasteboardItems } from '../../main/launcher/native';

describe('copying files', () => {
  /** A clipboard that notes what was written. */
  const make = (native: 'works' | 'fails' | 'none', gone: string[] = []) => {
    const items: PasteboardItems[] = [];
    const texts: string[] = [];
    return {
      items,
      texts,
      clipboard: {
        writeItems:
          native === 'none'
            ? null
            : (given: PasteboardItems) => {
                items.push(given);
                return native === 'works' ? 7 : null;
              },
        writeText: async (text: string) => void texts.push(text),
        exists: async (file: string) => !gone.includes(file),
      },
    };
  };

  test('an item each: where it is, escaped, and its name', () => {
    const [[url, name]] = fileItems(['/a b/50% “ü”#?.mov']);
    assert.equal(url[0], 'public.file-url');
    assert.match(url[1].toString(), /^file:\/\/\/a%20b\/50%25%20/);
    assert.doesNotMatch(url[1].toString(), /[#? ]/);
    assert.deepEqual(
      [name[0], name[1].toString()],
      ['public.utf8-plain-text', '50% “ü”#?.mov'],
    );
    assert.equal(fileItems(['/a', '/b', '/c']).length, 3);
  });

  test('as files, with no text in place of them', async () => {
    const { clipboard, items, texts } = make('works');
    await copyFiles(['/a', '/b'], clipboard);
    assert.equal(items[0].length, 2);
    assert.deepEqual(texts, []);
  });

  test('where that can’t be done: their paths', async () => {
    for (const native of ['fails', 'none'] as const) {
      const { clipboard, texts } = make(native);
      await copyFiles(['/a', '/b'], clipboard);
      assert.deepEqual(texts, ['/a\n/b']);
    }
  });

  test('one that is gone: nothing is copied', async () => {
    const { clipboard, items, texts } = make('works', ['/b']);
    await assert.rejects(copyFiles(['/a', '/b'], clipboard), /Not all/);
    await assert.rejects(copyFiles(['/b'], clipboard), /isn’t where it was/);
    await assert.rejects(copyFiles([], clipboard));
    assert.deepEqual([items, texts], [[], []]);
  });
});
