// A run card's ring: the keys come to a new card by themselves, after the
// search field was typed in, and its main button then showed its ring as
// though it had been chosen. The ring shows only when the keys were moved
// to it from the keyboard.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import {
  focusMain,
  JobCards,
  keysLost,
} from '../../../renderer/launcher/JobCards';

const source = readFileSync(
  path.join(import.meta.dirname, '../../../renderer/launcher/JobCards.tsx'),
  'utf8',
);

/** A card whose main button notes how it was given the keys. */
const fakeCard = () => {
  const calls: (FocusOptions | undefined)[] = [];
  const selectors: string[] = [];
  const card = {
    querySelector: (selector: string) => {
      selectors.push(selector);
      return { focus: (options?: FocusOptions) => calls.push(options) };
    },
  } as unknown as ParentNode;
  return { card, calls, selectors };
};

describe('a run card’s main button taking the keys', () => {
  test('shows no ring unless asked', () => {
    const { card, calls, selectors } = fakeCard();
    focusMain(card, false);
    focusMain(card, true);
    assert.deepEqual(calls, [{ focusVisible: false }, { focusVisible: true }]);
    // Its buttons, not its title.
    assert.ok(selectors.every((one) => one.includes(':not([data-title])')));
  });

  test('is nothing with no card', () => {
    assert.doesNotThrow(() => focusMain(null, false));
  });

  test('a new card never takes them, and a card keeps its ring as it was', () => {
    assert.doesNotMatch(source, /takesKeys|focusId/);
    assert.match(
      source,
      /if \(held\.current && keysFree\(ref\.current\)\) \{\s*focusMain\(ref\.current, ring\.current\);/,
    );
    assert.match(
      source,
      /ring\.current = event\.target\.matches\(':focus-visible'\);/,
    );
    // Nothing else in a card gives the keys with the ring by default.
    assert.doesNotMatch(
      source,
      /querySelector<HTMLElement>\(BUTTONS\)\?\.focus\(\)/,
    );
  });

  test('its buttons draw the ring only when it is visible', () => {
    const job: QuickJob = {
      id: 'job-0',
      toolId: 'convert-document',
      label: 'notes.md',
      title: 'Converted notes.md',
      detail: 'Saved as notes.txt in the Download Folder.',
      state: 'done',
      progress: null,
      made: 1,
      endedAt: 0,
      opens: true,
    };
    const markup = renderToStaticMarkup(
      createElement(JobCards, {
        jobs: [job],
        inputRef: createRef<HTMLInputElement>(),
        onAction: () => {},
        onUndo: () => {},
      }),
    );
    const buttons = [...markup.matchAll(/<button[^>]*class="([^"]*)"/g)];
    assert.ok(buttons.length > 1);
    for (const [, classes = ''] of buttons) {
      assert.doesNotMatch(classes, /(?:^|\s)focus:/);
      assert.match(classes, /\boutline-none\b/);
    }
  });

  test('go to the search field as the button with them is taken away', () => {
    // Try Again on a run that partly worked: the card stays, its Try Again
    // goes, and the keys with it, to nothing, as the main button stays.
    const body = { id: 'body' } as unknown as Element;
    const button = { id: 'retry' } as unknown as Element;
    assert.equal(keysLost(true, body, body), true);
    assert.equal(keysLost(true, null, body), true);
    // Still on one of its buttons, or never on the card: left as they are.
    assert.equal(keysLost(true, button, body), false);
    assert.equal(keysLost(false, body, body), false);
    // Checked as its buttons change, not only its main one, after the main
    // one has had its turn to take them.
    assert.match(
      source,
      /const buttons = actions\.join\(' '\);\s*useEffect\(\(\) => \{\s*if \(keysLost\(held\.current, document\.activeElement, document\.body\)\) \{\s*held\.current = false;\s*inputRef\.current\?\.focus\(\);\s*\}\s*\}, \[buttons, inputRef\]\);/,
    );
    assert.ok(
      source.indexOf('}, [main]);') <
        source.indexOf('}, [buttons, inputRef]);'),
    );
  });
});
