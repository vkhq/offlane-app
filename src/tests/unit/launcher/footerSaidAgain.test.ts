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
  pageFilesSaid,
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

  test('⇥ on a tool that takes its files on its page is said again at each press', async () => {
    // As the page says it: the note there now is what it is said after.
    const press = (shown: FooterNote | null) =>
      saidAfresh(pageFilesSaid('Create Archive'), shown);
    const first = press(null);
    const status = await draw(first);
    const before = status.childNodes[0];
    assert.equal(
      status.textContent,
      'Press ↵ to open Create Archive, then add its files there',
    );
    // A second ⇥ while it shows: the same words in a new node, so it
    // pulses and is read again.
    const second = press(first);
    assert.notEqual(second.count, first.count);
    const again = await draw(second);
    assert.equal(again.textContent, status.textContent);
    assert.ok(again.childNodes.length === 1);
    assert.ok(again.childNodes[0] !== before, 'said afresh');
  });

  test('drawn again as it is, the note is left as it was', async () => {
    const note = saidAfresh({ text: 'Copied' }, null);
    const status = await draw(note);
    const before = status.childNodes[0];
    await draw({ ...note });
    assert.ok(status.childNodes[0] === before, 'not said again');
  });

  test('each answer said afresh has a short pulse, never with Reduce Motion', async () => {
    const { NOTE_PULSE } =
      require('../../../renderer/launcher/Footer') as typeof import('../../../renderer/launcher/Footer');
    // Only where motion is wanted.
    assert.equal(NOTE_PULSE, 'motion-safe:animate-launcher-note-pulse');
    const classOf = (status: FakeElement) =>
      (status.childNodes[0] as FakeElement).getAttribute('class') ?? '';
    const answer = (said: string, shown: FooterNote | null) =>
      saidAfresh(undoNoteOf(said, shown), shown);
    // A note drawn whole, as a refusal is, and a short one.
    const first = answer(undoNote(0, 0), null);
    assert.ok(
      classOf(await draw(first))
        .split(' ')
        .includes(NOTE_PULSE),
    );
    // Said again in the same words, it is a new node, so it pulses again.
    const second = answer(undoNote(0, 0), first);
    const status = await draw(second);
    assert.ok(classOf(status).split(' ').includes(NOTE_PULSE));
    const moved = answer(undoNote(1, 0), second);
    assert.ok(
      classOf(await draw(moved))
        .split(' ')
        .includes(NOTE_PULSE),
    );
    // A note that answers no ⌘Z has no count, and doesn't pulse.
    assert.ok(!classOf(await draw({ text: 'Copied' })).includes('pulse'));
  });

  test('the pulse is a launcher token, stilled by Reduce Motion', () => {
    const css = readFileSync(
      path.join(import.meta.dirname, '../../../renderer/launcher/launcher.css'),
      'utf8',
    );
    const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@utility'));
    assert.match(
      theme,
      /--animate-launcher-note-pulse: launcher-note-pulse \d+ms ease-out;/,
    );
    assert.match(theme, /@keyframes launcher-note-pulse \{/);
    // Made from the launcher's own colours, so a scheme changes it too.
    const frames = theme.slice(theme.indexOf('@keyframes launcher-note-pulse'));
    assert.match(frames, /var\(--color-launcher-ink\)/);
    assert.match(frames, /var\(--color-launcher-menu\)/);
    assert.doesNotMatch(frames, /#[0-9a-f]{3,8}\b|rgb\(/);
    // And the page's rule for Reduce Motion stills every animation.
    const reduce = css.slice(css.indexOf('@media (prefers-reduced-motion'));
    assert.match(reduce, /animation-duration: 0\.01ms !important/);
  });

  test('is how the launcher says ⇥’s note for a tool that takes files on its page', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    assert.match(
      app,
      /action === 'page-files' && item\)\s*setNote\(\(shown\) =>\s*saidAfresh\(pageFilesSaid\(item\.title\), shown\),?\s*\)/,
    );
    // Never as a short note, which is cut and isn't said again.
    assert.doesNotMatch(app, /setToast\(pageFiles/);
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
