// SPDX-License-Identifier: GPL-3.0-or-later
// The Top-Edge Tray's rows, drawn to markup as its page draws them: what
// VoiceOver is told of each, how a long name is cut, and a folder's picture.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { EdgeTrayRow } from '../../../shared/launcher/edgeTray';
import {
  DropFrame,
  TrayRows,
} from '../../../renderer/launcher/views/EdgeTrayView';

const LONG = 'Quarterly report for the board-v3.pdf';
const draw = (...rows: EdgeTrayRow[]) =>
  renderToStaticMarkup(
    createElement(TrayRows, { rows, selectedId: 'a', onSelect: () => {} }),
  );
const file = (id: string, name: string): EdgeTrayRow => ({
  id,
  name,
  kind: 'pdf',
  folder: false,
});

describe('the tray’s rows', () => {
  test('each is an item of a list, with one name', () => {
    const html = draw(file('a', LONG), file('b', 'Short.pdf'));
    assert.match(html, /^<div role="list" aria-label="Tray"/);
    assert.equal(html.match(/role="listitem"/g)?.length, 2);
    assert.doesNotMatch(html, /role="option"|role="listbox"/);
    assert.equal(html.split(`aria-label="${LONG}"`).length - 1, 1);
    // What is drawn of the name isn't read a second time.
    const read = html.replace(/<p aria-hidden="true".*?<\/p>/g, '');
    assert.doesNotMatch(read.replace(/<[^>]+>/g, ''), /\S/);
    assert.equal(
      html.split(`aria-label="Remove ${LONG}"`).length - 1,
      1,
      'its button still says which file it takes out',
    );
  });

  test('the list takes the focus before any row’s button', () => {
    const html = draw(file('a', LONG));
    const first = /<(button|[^>]*tabindex="0")[^>]*>/.exec(html);
    assert.match(first?.[0] ?? '', /^<div role="list"/);
    // Its buttons can still be reached with Tab.
    assert.doesNotMatch(html, /tabindex="-1"/);
  });

  test('a long name is cut before its ending', () => {
    const html = draw(file('a', LONG));
    assert.match(html, /text-ellipsis[^>]*>Quarterly report for the boar</);
    assert.match(html, /shrink-0[^>]*>d-v3\.pdf</);
  });

  test('a folder is drawn on the folder’s tile, a file on none', () => {
    const folder = draw({ id: 'a', name: 'Work', kind: 'file', folder: true });
    assert.match(folder, /bg-launcher-tile-folder/);
    assert.doesNotMatch(draw(file('a', LONG)), /bg-launcher-tile-folder/);
  });
});

describe('the ring that marks files dragged over the tray', () => {
  const classes =
    /^<div aria-hidden="true" class="([^"]*)"><\/div>$/
      .exec(renderToStaticMarkup(createElement(DropFrame)))?.[1]
      .split(' ') ?? [];

  test('lies over the tray, moving nothing and letting the drag through', () => {
    assert.ok(classes.includes('absolute'));
    assert.ok(classes.includes('pointer-events-none'));
  });

  test('is inside the window’s edge, with a corner of its own', () => {
    // 4 points in and 2 wide: short of the rows, which start 8 in.
    assert.ok(classes.includes('inset-1'));
    assert.ok(classes.includes('ring-2') && classes.includes('ring-inset'));
    assert.ok(classes.includes('rounded-launcher-tray-drop-css'));
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    assert.match(css, /--radius-launcher-tray-drop: 12px;/);
  });
});
