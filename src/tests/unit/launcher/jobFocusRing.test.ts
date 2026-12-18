// A run card's buttons and the keys: no card takes them by itself, so no
// button shows its ring as though it had been chosen; and as the button
// with them goes, they go to the search field.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { QuickJob } from 'offlane-core/shared/launcher/quickJobs';
import { JobCards, keysLost } from '../../../renderer/launcher/JobCards';

const source = readFileSync(
  path.join(import.meta.dirname, '../../../renderer/launcher/JobCards.tsx'),
  'utf8',
);

describe('a run card’s buttons and the keys', () => {
  test('no card takes the keys, or moves them to its main button', () => {
    // As the cards are drawn with their effects run, see cardKeys.test.ts.
    assert.doesNotMatch(source, /takesKeys|focusId|focusMain|keysFree/);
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
    // Checked as its buttons change, not only its main one.
    assert.match(
      source,
      /const buttons = actions\.join\(' '\);\s*useEffect\(\(\) => \{\s*if \(keysLost\(held\.current, document\.activeElement, document\.body\)\) \{\s*held\.current = false;\s*inputRef\.current\?\.focus\(\);\s*\}\s*\}, \[buttons, inputRef\]\);/,
    );
  });
});
