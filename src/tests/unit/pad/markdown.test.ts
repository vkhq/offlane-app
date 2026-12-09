import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  fromMarkdown,
  toMarkdown,
} from '../../../renderer/pad/editor/markdown';
import { padSchema } from '../../../renderer/pad/editor/schema';
import { PAGES } from './markdownFixtures';

const roundTrip = (text: string) => toMarkdown(fromMarkdown(text));

describe('a page’s Markdown, read and written back', () => {
  test('there are at least 30 pages to try', () => {
    assert.ok(PAGES.length >= 30);
    assert.equal(new Set(PAGES.map(([name]) => name)).size, PAGES.length);
  });

  for (const [name, text] of PAGES) {
    test(`comes back the same: ${name}`, () => {
      assert.equal(roundTrip(text), text);
    });
  }

  test('Markdown written another way settles after one save', () => {
    for (const text of [
      '* star bullets\n* two',
      'Heading\n=======',
      '    indented code',
      '__strong__ and _em_',
      '- [X] a capital tick',
      '1) bracketed',
      'trailing  \nspaces',
      '<b>raw html</b>',
      '+ plus\n\n\n\n+ loose',
    ]) {
      const once = roundTrip(text);
      assert.equal(roundTrip(once), once, text);
    }
  });

  test('raw HTML is kept as words, never as markup', () => {
    const doc = fromMarkdown('<img src=x onerror=alert(1)>');
    assert.equal(doc.firstChild?.type.name, 'paragraph');
    assert.equal(doc.textContent, '<img src=x onerror=alert(1)>');
  });
});

describe('task list items', () => {
  test('are read as ticked or not, and their box isn’t in their words', () => {
    const list = fromMarkdown('- [ ] open\n- [x] done\n- plain').firstChild!;
    assert.deepEqual(
      [0, 1, 2].map((at) => list.child(at).attrs.checked),
      [false, true, null],
    );
    assert.deepEqual(
      [0, 1, 2].map((at) => list.child(at).textContent),
      ['open', 'done', 'plain'],
    );
  });

  test('a box escaped, or not at the start, is only words', () => {
    for (const text of ['- \\[ ] words', '- words [ ] later', '- [y] no']) {
      assert.equal(fromMarkdown(text).firstChild!.child(0).attrs.checked, null);
    }
  });

  test('a box outside a list is only words', () => {
    const doc = fromMarkdown('[ ] alone');
    assert.equal(doc.firstChild?.type.name, 'paragraph');
    assert.equal(doc.textContent, '[ ] alone');
  });

  test('a plain item whose words start with brackets stays plain', () => {
    const { doc, bullet_list, list_item, paragraph } = padSchema.nodes;
    const typed = doc.create(null, [
      bullet_list.create(null, [
        list_item.create(null, [
          paragraph.create(null, padSchema.text('[ ] typed')),
        ]),
      ]),
    ]);
    const again = fromMarkdown(toMarkdown(typed)).firstChild!.child(0);
    assert.equal(again.attrs.checked, null);
    assert.equal(again.textContent, '[ ] typed');
  });
});
