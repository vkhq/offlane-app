// What a run's card says of it: how it is going under its name, and, in
// full across the card, the core's note or why it failed.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { cardNote, statusLine } from '../../renderer/toolkit/jobLines';
import { ResultCard } from '../../renderer/toolkit/ResultCard';
import { File as FileIcon } from '../../renderer/components/icons';

const reason =
  'long-scan-20.pdf is a scan: its pages are pictures with no text, so converting it would give pictures and no words. Make a searchable copy with Extract Text’s Searchable PDF first, then convert that.';

describe('a run’s card', () => {
  test('says how a run is going under its name', () => {
    assert.equal(statusLine({ status: 'queued', progress: null }), 'Waiting');
    assert.equal(
      statusLine({ status: 'running', progress: null }),
      'Starting…',
    );
    assert.equal(statusLine({ status: 'running', progress: 42.7 }), '42%');
    assert.equal(
      statusLine({ status: 'cancelled', progress: null }),
      'Cancelled',
    );
  });

  test('gives a failed run’s reason in full, not on the line under its name', () => {
    const failed = { status: 'failed' as const, progress: null, error: reason };
    assert.equal(statusLine(failed), 'Failed');
    assert.equal(cardNote(failed), reason);
    // With no reason, the line says it failed and there is no note.
    assert.equal(cardNote({ status: 'failed', error: '  ' }), undefined);
    assert.equal(cardNote({ status: 'failed' }), undefined);
  });

  test('gives the core’s note once done, and nothing while under way', () => {
    assert.equal(
      cardNote({ status: 'done', note: 'Saved as PDF/A-2b.' }),
      'Saved as PDF/A-2b.',
    );
    assert.equal(cardNote({ status: 'done' }), undefined);
    // An error kept from before isn't shown on a run that went on.
    assert.equal(cardNote({ status: 'running', error: reason }), undefined);
  });

  test('wraps the reason across the card’s width, never cut to a line', () => {
    const failed = { status: 'failed' as const, progress: null, error: reason };
    const markup = renderToStaticMarkup(
      createElement(ResultCard, {
        icon: FileIcon,
        title: 'long-scan-20.pdf',
        details: statusLine(failed),
        note: cardNote(failed),
        failed: true,
        onMenu: () => {},
      }),
    );
    // The reason is a paragraph of its own, which wraps, and not on the
    // line that is cut short with "…".
    const at = markup.indexOf('long-scan-20.pdf is a scan');
    assert.ok(at > 0);
    const tag = markup.slice(markup.lastIndexOf('<', at), at);
    assert.match(tag, /^<p /);
    assert.doesNotMatch(tag, /truncate/);
    assert.match(markup, /truncate text-\[12px\] text-brand">Failed</);
  });
});
