// A list view's field where main searches the view: when main is asked for
// the rows, and what the field shows of text with line breaks. The view
// stands for Translate's, whose field holds the text to translate.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type ListView,
  type OpenView,
  stackReducer,
} from 'offlane-core/shared/launcher/views';
import { asksMain, fieldText } from '../../shared/launcher/listField';

const TO = {
  label: 'To',
  options: [
    { value: 'de', label: 'German' },
    { value: 'fr', label: 'French' },
  ],
  value: 'de',
};

const view = (more: Partial<ListView> = {}): ListView => ({
  type: 'list',
  title: 'Translate',
  search: 'main',
  filter: TO,
  sections: [],
  ...more,
});

describe('asking main for a view’s rows', () => {
  test('never for a view the page filters itself', () => {
    const own = view({ search: undefined });
    assert.equal(asksMain(own, 'hello', 'de', false), false);
    assert.equal(asksMain(own, 'hello', 'fr', true), false);
  });

  test('not as the view opens: main sent those rows', () => {
    assert.equal(asksMain(view(), '', 'de', false), false);
  });

  test('not for the text main opened it with, which it is working on', () => {
    const opened = view({ query: 'Guten Morgen' });
    assert.equal(asksMain(opened, 'Guten Morgen', 'de', false), false);
  });

  test('once something is typed', () => {
    assert.equal(asksMain(view(), 'h', 'de', false), true);
    // A space is text to main, which decides what to make of it.
    assert.equal(asksMain(view(), ' ', 'de', false), true);
  });

  test('once the text main opened it with is changed, or cleared', () => {
    const opened = view({ query: 'Guten Morgen' });
    assert.equal(asksMain(opened, 'Guten Morge', 'de', false), true);
    assert.equal(asksMain(opened, '', 'de', false), true);
  });

  test('once the filter is changed', () => {
    assert.equal(asksMain(view(), '', 'fr', false), true);
  });

  test('again when the field is emptied, so main lets go of the text', () => {
    assert.equal(asksMain(view(), '', 'de', true), true);
  });

  test('a view with no filter is asked by its text alone', () => {
    const plain = view({ filter: undefined });
    assert.equal(asksMain(plain, '', undefined, false), false);
    assert.equal(asksMain(plain, 'a', undefined, false), true);
  });

  test('after main changes the field and filter itself, as a swap does', () => {
    const opened: readonly OpenView[] = stackReducer([], {
      type: 'push',
      viewId: 'v',
      view: view({ query: 'Good morning' }),
    });
    // The filter as the page has it: its own once changed, else the view's.
    const asks = ({ view: shown, query, filter }: OpenView) =>
      asksMain(shown as ListView, query, filter ?? TO.value, false);
    const [before] = opened;
    assert.equal(asks(before), false);
    const [after] = stackReducer(opened, {
      type: 'patch',
      patch: {
        viewId: 'v',
        op: 'set-search',
        payload: { query: 'Guten Morgen', filter: 'fr' },
      },
    });
    assert.equal(after.query, 'Guten Morgen');
    assert.equal(after.filter, 'fr');
    assert.equal(asks(after), true);
  });
});

describe('what a one-line field shows', () => {
  test('text on one line as it is', () => {
    assert.equal(fieldText(''), '');
    assert.equal(fieldText('Guten Morgen'), 'Guten Morgen');
  });

  test('a space for each line break, so words stay apart', () => {
    assert.equal(fieldText('one\ntwo'), 'one two');
    assert.equal(fieldText('one\r\ntwo\rthree'), 'one two three');
    assert.equal(fieldText('one\u2028two\u2029three'), 'one two three');
  });

  test('an empty line as two spaces: nothing is taken out', () => {
    assert.equal(fieldText('one\n\ntwo'), 'one  two');
  });

  test('is never longer than the text, so a length limit still holds', () => {
    const text = 'a\r\nb\nc';
    assert.ok(fieldText(text).length <= text.length);
  });
});
