// SPDX-License-Identifier: GPL-3.0-or-later
// How Pad finds a mark typed as Markdown: the three it uses read as before,
// and a mark made of characters that mean something in a regular
// expression, the backslash among them, is read as the characters
// themselves.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { escapeRegExp, markPattern } from '../../../renderer/pad/editor/setup';

/** The words a mark would take in `text`, or null when it takes none. */
const words = (open: string, close: string, text: string) =>
  markPattern(open, close).exec(text)?.[1] ?? null;

describe('markPattern', () => {
  test('finds strong, em and code as typed', () => {
    assert.equal(words('**', '**', 'make **bold**'), 'bold');
    assert.equal(words('*', '*', 'an *aside*'), 'aside');
    assert.equal(words('`', '`', 'run `npm ci`'), 'npm ci');
  });

  test('takes no words that start or end with a space', () => {
    assert.equal(words('*', '*', 'a * b *'), null);
    assert.equal(words('*', '*', 'a *b *'), null);
  });

  test('never reads a doubled mark as a single one', () => {
    assert.equal(words('*', '*', 'make **bold*'), null);
    assert.equal(words('*', '*', '**'), null);
  });

  test('reads a mark of special characters as those characters', () => {
    assert.equal(words('\\', '\\', 'a \\word\\'), 'word');
    assert.equal(words('\\', '\\', 'a word'), null);
    assert.equal(words('++', '++', 'an ++insert++'), 'insert');
    assert.equal(words('++', '++', 'an +++insert++'), null);
    assert.equal(words('^', '^', 'x^2^'), '2');
    assert.equal(words(']', ']', 'a ]b]'), 'b');
    assert.equal(words('-', '-', 'a -b-'), 'b');
    assert.equal(words('.', '.', 'a xbx'), null);
  });
});

describe('escapeRegExp', () => {
  test('makes every special character literal, the backslash first', () => {
    const special = '\\^$.*+?()[]{}|/-';
    assert.equal(new RegExp(`^${escapeRegExp(special)}$`).test(special), true);
    assert.equal(
      new RegExp(`^[${escapeRegExp(special)}]+$`).test(special),
      true,
    );
    assert.equal(new RegExp(`^[${escapeRegExp(special)}]+$`).test('a'), false);
    assert.equal(escapeRegExp('\\*'), '\\\\\\*');
  });
});
