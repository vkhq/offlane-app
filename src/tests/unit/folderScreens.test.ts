// SPDX-License-Identifier: GPL-3.0-or-later
// The Offlane folder's first screen as it renders: a dialog named by its
// title, the folder Offlane suggests with Change…, a folder made before,
// and Use This Folder. A first start can't be closed until something
// fails; from Home it can, and says results stay where they are.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { OfflaneFolderApi } from '../../shared/offlaneFolder';

let render: (keepsResults: boolean) => string = () => '';

before(async () => {
  const never = () => new Promise<never>(() => {});
  const offlaneFolder: OfflaneFolderApi = {
    state: never,
    suggest: never,
    change: never,
    open: never,
    use: never,
    setPassword: never,
    unlock: never,
    details: never,
    size: never,
    move: never,
    confirmMove: never,
    useHere: never,
    check: never,
    stop: never,
    reveal: never,
    resultsHere: never,
  };
  // The page's copies are made from `window` as their modules load, so the
  // fakes are in place first.
  Object.assign(globalThis, {
    window: { offlaneFolder, usage: {} },
  });
  const { FolderSteps } =
    await import('../../renderer/settings/folder/FolderSteps');
  render = (keepsResults) =>
    renderToStaticMarkup(
      createElement(FolderSteps, { keepsResults, onDone: () => {} }),
    );
});

describe('the folder’s first screen', () => {
  test('is a dialog named by its title, with its words', () => {
    const page = render(false);
    assert.match(page, /role="dialog"/);
    assert.match(page, /aria-modal="true"/);
    const title = /aria-labelledby="([^"]+)"/.exec(page)?.[1];
    assert.ok(title);
    assert.match(
      page,
      new RegExp(`id="${title}"[^>]*>Choose a Folder for Offlane<`),
    );
    assert.match(page, /copy this folder to it/);
  });

  test('offers Change…, a folder made before and Use This Folder', () => {
    const page = render(false);
    for (const button of [
      'Change…',
      'I Already Have an Offlane Folder…',
      'Use This Folder',
    ]) {
      assert.match(page, new RegExp(`>${button}</button>`), button);
    }
  });

  test('a first start can’t be closed until something fails', () => {
    const page = render(false);
    assert.doesNotMatch(page, />Cancel</);
    assert.doesNotMatch(page, />Choose Later</);
    assert.doesNotMatch(page, /Results are still saved/);
  });

  test('from Home it can be closed, and results stay where they are', () => {
    const page = render(true);
    assert.match(page, />Cancel<\/button>/);
    assert.match(page, /Results are still saved where they are now/);
  });

  test('from Settings or Home it says results once, with the page that holds them', () => {
    const page = render(true);
    assert.match(page, /Your settings and everything you make are saved here/);
    assert.doesNotMatch(page, /Your results/);
    assert.match(page, /change that in Settings › Preferences › Downloads\./);
  });

  test('nothing starts focused by the page itself, Use This Folder least', () => {
    // The focus is given by the screen once a button can take it: Cancel,
    // or Change… on a first start.
    for (const keeps of [true, false]) {
      assert.doesNotMatch(render(keeps), /autofocus/i);
    }
  });

  test('Change… is a button VoiceOver names for what it does', () => {
    const page = render(false);
    assert.match(page, /aria-label="Change Folder…"[^>]*>Change…<\/button>/);
  });
});
