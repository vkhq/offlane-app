// SPDX-License-Identifier: GPL-3.0-or-later
// A note said again in the same words, as a second ⌘Z answered as the
// first was, reaches the footer's status region again: what it says is a
// new node there, so VoiceOver reads it again, rather than a node left as it
// was, which it would pass over in silence.
//
// There is no browser here, so the footer is drawn into a small fake page
// with only the parts React uses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { before, describe, test } from 'node:test';

import { act, createElement } from 'react';

import { undoNote } from 'offlane-core/shared/launcher/undo';
import {
  type FooterNote,
  saidAfresh,
} from '../../../shared/launcher/footerNote';
import { undoNoteOf } from '../../../shared/launcher/undoneRun';
import { FakeDocument, FakeElement, type FakeNode } from '../fakePage';

const require = createRequire(import.meta.filename);

// The tools' list is gathered by the page's bundler, which isn't here; the
// footer needs none of it for a note.
const toolsPath = require.resolve('../../../renderer/launcher/providers/tools');
const tools = new Module(toolsPath);
tools.filename = toolsPath;
tools.loaded = true;
tools.exports = { toolEntries: new Map(), toolLaunches: new Map() };
require.cache[toolsPath] = tools;

/** The first element under `node` with `role`. */
function withRole(node: FakeNode, role: string): FakeElement | null {
  if (node instanceof FakeElement && node.getAttribute('role') === role) {
    return node;
  }
  for (const child of node.childNodes) {
    const found = withRole(child, role);
    if (found) return found;
  }
  return null;
}

describe('a note said again in the same words', () => {
  let page: FakeDocument;
  let draw: (note: FooterNote) => Promise<FakeElement>;

  before(async () => {
    page = new FakeDocument();
    const view = {
      document: page,
      HTMLElement: FakeElement,
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
    };
    page.defaultView = view;
    Object.assign(globalThis, {
      window: view,
      document: page,
      HTMLElement: FakeElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { Footer } =
      require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');
    const box = page.createElement('div');
    page.body.appendChild(box);
    const root = createRoot(box as never);
    draw = async (note) => {
      await act(async () =>
        root.render(
          createElement(Footer, {
            item: undefined,
            toast: note.text,
            toastCount: note.count,
            whole: note.whole === true,
          }),
        ),
      );
      const status = withRole(page.body, 'status');
      assert.ok(status, 'the note is in a status region');
      return status;
    };
  });

  test('a repeated ⌘Z answer reaches the status region again', async () => {
    const answer = (said: string, shown: FooterNote | null) =>
      saidAfresh(undoNoteOf(said, shown), shown);
    const first = answer(undoNote(0, 0), null);
    const status = await draw(first);
    const before = status.childNodes[0];
    assert.equal(status.textContent, 'Nothing to undo');

    // The same words again: the node that says them is a new one.
    const again = await draw(answer(undoNote(0, 0), first));
    assert.ok(again === status, 'the same region');
    assert.equal(again.textContent, 'Nothing to undo');
    assert.ok(again.childNodes.length === 1);
    assert.ok(again.childNodes[0] !== before, 'said afresh');
    assert.ok(!before?.isConnected, 'the old saying is gone');
  });

  test('drawn again as it is, the note is left as it was', async () => {
    const note = saidAfresh({ text: 'Copied' }, null);
    const status = await draw(note);
    const before = status.childNodes[0];
    await draw({ ...note });
    assert.ok(status.childNodes[0] === before, 'not said again');
  });

  test('is how the launcher hands its note to the footer', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(
      app,
      /toast=\{coreAway \?\? toast\}[\s\S]{0,200}toastCount=\{coreAway === null \? note\?\.count : undefined\}/,
    );
  });
});
