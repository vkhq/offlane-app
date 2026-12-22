// SPDX-License-Identifier: GPL-3.0-or-later
// Compress PDF's quality choices are named for VoiceOver as the screen
// shows them, at every state: while a size is worked out, once it is
// known, when the file can't get smaller, and when it couldn't be worked
// out. The parts of the name are set apart, never run together.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ALREADY_SMALL } from 'offlane-core/shared/pdf/compress';
import { savingLine } from 'offlane-core/tools/pdf/compress-pdf/choices';
import { QualityChoice } from '../../tools/pdf/compress-pdf/QualityChoice';
import {
  WORKING_OUT,
  choiceLine,
  choiceName,
} from '../../tools/pdf/compress-pdf/choiceWords';

/** A choice drawn with `line` under it. */
const drawn = (line: string) =>
  renderToStaticMarkup(
    createElement(QualityChoice, {
      group: 'quality',
      title: 'Smaller',
      dpi: 96,
      line,
      on: false,
      aiming: false,
      onChoose: () => {},
    }),
  );

/** What React wrote for `text`, as it is found in the markup. */
const written = (text: string) =>
  renderToStaticMarkup(createElement('i', null, text)).slice(3, -4);

/** The radio button's name in `html`. */
const nameIn = (html: string) =>
  /<input\b[^>]*\baria-label="([^"]*)"/.exec(html)?.[1];

describe('the line under a quality choice', () => {
  test('says the size once known, else why not, else that it is worked out', () => {
    assert.equal(choiceLine(null, null), WORKING_OUT);
    assert.equal(
      choiceLine(null, 'It couldn’t be read.'),
      'It couldn’t be read.',
    );
    assert.equal(
      choiceLine('About 1 MB · 50% smaller', null),
      'About 1 MB · 50% smaller',
    );
    // A size known is said even if another file's couldn't be.
    assert.equal(
      choiceLine(ALREADY_SMALL, 'It couldn’t be read.'),
      ALREADY_SMALL,
    );
  });
});

describe('a quality choice’s name', () => {
  test('sets its parts apart, each heard after a pause', () => {
    assert.equal(
      choiceName('Smaller', 96, WORKING_OUT),
      'Smaller, 96 dpi, Working out its size…',
    );
  });

  const states = {
    'working out': choiceLine(null, null),
    'a size': choiceLine(savingLine(4_000_000, 1_000_000), null),
    'already small': choiceLine(savingLine(4_000_000, 4_000_000), null),
    failed: choiceLine(null, 'This PDF couldn’t be read.'),
  };

  test('the states are the four the screen has', () => {
    assert.equal(states['working out'], WORKING_OUT);
    assert.match(states['a size'], /^About .+ · 75% smaller$/);
    assert.equal(states['already small'], ALREADY_SMALL);
    assert.equal(new Set(Object.values(states)).size, 4);
  });

  for (const [state, line] of Object.entries(states)) {
    test(`reads as the screen does: ${state}`, () => {
      const html = drawn(line);
      // The line is on the screen, and the name ends with the same words.
      assert.ok(html.includes(`>${written(line)}</span>`), html);
      assert.equal(nameIn(html), written(`Smaller, 96 dpi, ${line}`));
      // No name is left from another state.
      for (const other of Object.values(states)) {
        if (other !== line) assert.ok(!html.includes(written(other)), other);
      }
    });
  }

  test('each choice the page lists is drawn this way, with the line it shows', () => {
    const page = readFileSync(
      path.join(import.meta.dirname, '../../tools/pdf/compress-pdf/page.tsx'),
      'utf8',
    );
    assert.equal(page.match(/<QualityChoice\b/g)?.length, 1);
    assert.match(page, /line=\{choiceLine\(/);
    // The page draws no radio button of its own, named some other way.
    assert.doesNotMatch(page, /type="radio"/);
  });
});
