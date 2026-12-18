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
let renderPassword: () => string = () => '';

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
    changePassword: never,
    trashOld: never,
    keepOld: never,
  };
  // The page's copies are made from `window` as their modules load, so the
  // fakes are in place first.
  Object.assign(globalThis, {
    window: { offlaneFolder, usage: {} },
  });
  const { FolderSteps, PasswordScreen } =
    await import('../../renderer/settings/folder/FolderSteps');
  render = (keepsResults) =>
    renderToStaticMarkup(
      createElement(FolderSteps, { keepsResults, onDone: () => {} }),
    );
  renderPassword = () =>
    renderToStaticMarkup(createElement(PasswordScreen, { onDone: () => {} }));
});

describe('the folder’s password screen', () => {
  test('Set Password is off while the fields are empty, and says why beside it', () => {
    const page = renderPassword();
    assert.match(page, />Protect What’s Private</);
    const button = /<button type="submit"[^>]*>Set Password<\/button>/.exec(
      page,
    )?.[0];
    assert.ok(button, 'Set Password is drawn');
    assert.match(button, / disabled=""/);
    // The reason is drawn, in the words Settings uses, and read with the
    // button.
    const said = /aria-describedby="([^"]+)"/.exec(button)?.[1];
    assert.ok(said, 'the button names its reason');
    assert.match(
      page,
      new RegExp(`id="${said}"[^>]*>Type the password twice to set it\\.<`),
    );
  });

  test('Not Now can always be pressed, so nobody is held there', () => {
    const button = /<button type="button"[^>]*>Not Now<\/button>/.exec(
      renderPassword(),
    )?.[0];
    assert.ok(button, 'Not Now is drawn');
    assert.doesNotMatch(button, / disabled=""/);
  });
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
    assert.match(page, /Results keep their current place, outside this folder/);
  });

  test('from Settings or Home it says results once, with the page that holds them', () => {
    const page = render(true);
    assert.match(page, /Your settings and everything you make are saved here/);
    assert.doesNotMatch(page, /Your results/);
    assert.match(page, /change it in Settings › Offlane Folder › Results\./);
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

  test('Change… looks like a button, and looks off while the folder is judged', () => {
    const page = render(false);
    const button = /<button[^>]*aria-label="Change Folder…"[^>]*>/.exec(
      page,
    )?.[0];
    assert.ok(button);
    const classes = /class="([^"]*)"/.exec(button)?.[1].split(' ') ?? [];
    assert.ok(
      classes.some((name) => name.startsWith('bg-')),
      'a filled look',
    );
    assert.ok(
      classes.some((name) => name.startsWith('disabled:')),
      'a look while it can’t be pressed',
    );
    // The folder is still being judged as the screen first draws.
    assert.match(button, /disabled=""/);
  });

  test('the line about results is dark enough to read', () => {
    const page = render(true);
    const line = /<p class="([^"]*)">Results keep their current place/.exec(
      page,
    )?.[1];
    assert.ok(line);
    assert.match(line, /\btext-ink-soft\b/);
    assert.doesNotMatch(line, /text-ink-faint/);
  });

  test('the footer is drawn as before: a folder made before, then Cancel and Use This Folder', () => {
    const page = render(true);
    const classOf = (name: string) =>
      new RegExp(`<button[^>]*class="([^"]*)"[^>]*>${name}</button>`).exec(
        page,
      )?.[1] ?? '';
    assert.match(
      classOf('I Already Have an Offlane Folder…'),
      /\border-first\b/,
    );
    assert.match(classOf('Use This Folder'), /\border-last\b/);
    assert.doesNotMatch(classOf('Cancel'), /\border-/);
  });
});
