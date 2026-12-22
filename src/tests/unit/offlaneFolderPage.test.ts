// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Offlane Folder as it renders: the question asked before the
// folder is moved can't be answered while something else is under way,
// and can always be put away; with no folder, the page says none is in use;
// what is saved is drawn under headings, each list one sentence; the old
// copy of a moved folder is offered to keep or put in the Trash; and the
// password offers a new one, or says where a forgotten one is put right.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { ComponentProps, FunctionComponent } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';

import {
  CURRENT_FIRST,
  FORGOT_WORDS,
  listSentence,
  LOCKED_PARTS,
  NO_FOLDER_WORDS,
  noFolderIntro,
  NOT_SAVED_UNLESS_ON,
  OLD_COPY_WORDS,
  PART_WORDS,
  SUGGESTED_WORDS,
  passwordChangeOf,
  PRIVACY_WORDS,
  READABLE_PARTS,
  passwordWaits,
} from '../../shared/offlaneFolder';

type ConfirmProps = ComponentProps<
  typeof import('../../renderer/settings/folder/OfflaneFolder').Confirm
>;
type Page = typeof import('../../renderer/settings/folder/OfflaneFolder');
let Confirm: FunctionComponent<ConfirmProps>;
let NoFolder: Page['NoFolder'];
let WhatIsSaved: Page['WhatIsSaved'];
let OldCopy: Page['OldCopy'];
let Password: Page['Password'];

before(async () => {
  // The page's modules read `window` as they load, so a bare one is in
  // place first.
  Object.assign(globalThis, { window: { usage: {} } });
  ({ Confirm, NoFolder, WhatIsSaved, OldCopy, Password } =
    await import('../../renderer/settings/folder/OfflaneFolder'));
});

describe('a question on the page', () => {
  const markup = (disabled: boolean) =>
    renderToStaticMarkup(
      createElement(Confirm, {
        action: 'Move Here',
        disabled,
        onConfirm: () => {},
        onCancel: () => {},
        children: 'That folder has other things in it.',
      }),
    );
  /** The buttons as drawn, by their words. */
  const buttons = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(
        ([, attributes, words]) => [words, / disabled=""/.test(attributes)],
      ),
    );

  test('can’t be answered while something else is under way, but can be put away', () => {
    assert.deepEqual(buttons(markup(true)), {
      Cancel: false,
      'Move Here': true,
    });
  });

  test('can be answered otherwise', () => {
    assert.deepEqual(buttons(markup(false)), {
      Cancel: false,
      'Move Here': false,
    });
  });

  test('its words and buttons share one row while they fit, leaving no band under a short question', () => {
    const html = markup(false);
    const box = /^<div [^>]*class="([^"]*)">/.exec(html)?.[1] ?? '';
    for (const name of ['flex', 'flex-wrap', 'items-center', 'justify-end']) {
      assert.ok(box.split(' ').includes(name), name);
    }
    // The words take what room is left beside the buttons, which never
    // shrink, and nothing pads the buttons down under them.
    assert.match(
      html,
      /<div id="[^"]+" class="min-w-0 flex-1 basis-64">That folder has other things in it\.<\/div><div class="flex shrink-0 gap-1">/,
    );
    assert.doesNotMatch(html, /pt-2/);
  });
});

describe('the page with no folder in use', () => {
  const page = () =>
    renderToStaticMarkup(
      createElement(NoFolder, {
        suggested: '~/Offlane',
        disabled: false,
        onChoose: () => {},
      }),
    );

  test('says no folder is in use, and that results stay where they go now', () => {
    const html = page();
    assert.match(html, />Not in use</);
    assert.ok(html.includes(NO_FOLDER_WORDS.intro));
    assert.match(NO_FOLDER_WORDS.intro, /^No folder chosen yet\./);
    // Where results go isn't known here, so no place is said.
    assert.doesNotMatch(html, /Results keep saving/);
    // Nothing is said to be saved to a folder that isn't there.
    assert.doesNotMatch(html, /saved here/);
  });

  test('says where results go as Save Results says', () => {
    const drawn = (saveResults: 'folder' | 'beside') =>
      renderToStaticMarkup(
        createElement(NoFolder, {
          suggested: '~/Offlane',
          saveResults,
          disabled: false,
          onChoose: () => {},
        }),
      );
    const folder = drawn('folder');
    assert.ok(folder.includes(noFolderIntro(false, 'folder')));
    assert.match(folder, /Results keep saving to your Download Folder\./);
    assert.doesNotMatch(folder, /beside the original/);
    const beside = drawn('beside');
    assert.ok(beside.includes(noFolderIntro(false, 'beside')));
    assert.match(beside, /Results keep saving beside the original\./);
    // Never the Download Folder while results are saved beside the original.
    assert.doesNotMatch(beside, /Download Folder/);
  });

  test('offers the folder suggested, and Choose Offlane Folder…', () => {
    const html = page();
    assert.match(html, /~\/Offlane/);
    assert.match(html, />Choose Offlane Folder…<\/button>/);
  });

  test('says the folder suggested is the one just left, where it is', () => {
    assert.ok(page().includes(`>${SUGGESTED_WORDS.usual}<`));
    assert.match(SUGGESTED_WORDS.usual, /^The folder Offlane suggests\./);
    const html = renderToStaticMarkup(
      createElement(NoFolder, {
        suggested: '~/Work/Offlane',
        suggestedLeft: true,
        usedBefore: true,
        disabled: false,
        onChoose: () => {},
      }),
    );
    assert.ok(html.includes(`>${SUGGESTED_WORDS.left}<`));
    assert.match(SUGGESTED_WORDS.left, /^The folder you just stopped using\./);
    assert.doesNotMatch(html, /The folder Offlane suggests/);
  });

  test('once a folder was in use, says none is in use now', () => {
    const html = renderToStaticMarkup(
      createElement(NoFolder, {
        suggested: '~/Offlane',
        usedBefore: true,
        disabled: false,
        onChoose: () => {},
      }),
    );
    assert.ok(html.includes(NO_FOLDER_WORDS.usedIntro));
    assert.match(NO_FOLDER_WORDS.usedIntro, /^No folder in use\./);
    assert.doesNotMatch(html, /No folder chosen yet/);
    // Only the first words differ.
    assert.equal(
      NO_FOLDER_WORDS.usedIntro.replace(/^[^.]*\./, ''),
      NO_FOLDER_WORDS.intro.replace(/^[^.]*\./, ''),
    );
  });

  test('its status can take the focus from the page, but not by Tab', () => {
    // Where Choose Offlane Folder… can't be pressed, the focus goes to the status
    // after Stop Using, rather than dropping to the page.
    assert.match(
      page(),
      /<span tabindex="-1" class="outline-none">Not in use<\/span>/,
    );
  });
});

describe('what is saved, as the page draws it', () => {
  // As the page first draws it, which marks where one piece of text ends
  // and the next begins.
  const page = () =>
    renderToString(
      createElement(WhatIsSaved, {
        view: { where: null, private: 'no-password' } as never,
        size: undefined,
      }),
    );

  test('each kind is a heading under the section’s own', () => {
    const headings = [...page().matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map(
      ([, words]) => words,
    );
    assert.deepEqual(headings, [
      'Readable',
      'Locked',
      'Not Saved Unless Turned On',
      'Never Saved',
    ]);
  });

  test('each list ends with its full stop, in its own text', () => {
    const html = page();
    for (const list of [
      READABLE_PARTS.map((part) => PART_WORDS[part]),
      LOCKED_PARTS.map((part) => PART_WORDS[part]),
      NOT_SAVED_UNLESS_ON,
    ]) {
      const sentence = listSentence(list);
      assert.match(sentence, /[^.]\.$/);
      assert.ok(
        html.includes(`>${escape(sentence)}</span>`),
        `one piece of text: ${sentence}`,
      );
    }
    // React marks a break between text pieces this way: a full stop of its
    // own would follow one.
    assert.doesNotMatch(html, /<!-- -->\./);
    assert.equal(listSentence([]), '');
  });

  test('the folder staying on this Mac is said in the secondary text colour', () => {
    assert.match(
      page(),
      new RegExp(
        `class="text-xs text-ink-soft">${escape(PRIVACY_WORDS.stays)}<`,
      ),
    );
  });
});

/** Text as React writes it in markup. */
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

describe('the old copy of a moved folder', () => {
  const markup = (disabled: boolean, trashing = false) =>
    renderToStaticMarkup(
      createElement(OldCopy, {
        old: '~/Old/Offlane',
        disabled,
        trashing,
        onKeep: () => {},
        onTrash: () => {},
      }),
    );
  /** The buttons as drawn, by their words, and whether each is off. A
   *  busy button's turning sign is drawn inside it, and has no words. */
  const buttons = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(
        ([, attributes, inside]) => [
          inside.replaceAll(/<[^>]*>/g, ''),
          / disabled=""/.test(attributes),
        ],
      ),
    );

  test('says where it is, and offers to keep it or put it in the Trash', () => {
    const html = markup(false);
    assert.match(html, />Old copy at ~\/Old\/Offlane</);
    assert.ok(html.includes(escape(OLD_COPY_WORDS.note)));
    assert.deepEqual(buttons(html), {
      'Keep It': false,
      'Move to Trash…': false,
    });
  });

  test('can’t be dealt with while something else is under way', () => {
    const html = markup(true, true);
    assert.deepEqual(buttons(html), {
      'Keep It': true,
      'Moving to Trash…': true,
    });
    // Only the button at work says it is busy.
    assert.match(html, /<button[^>]*aria-busy="true"[^>]*><svg/);
    assert.equal((html.match(/aria-busy/g) ?? []).length, 1);
  });

  test('the question before the Trash says it can come back, not the place again', () => {
    const asked = OLD_COPY_WORDS.ask;
    // The row above it says "Old copy at ~/Old/Offlane".
    assert.doesNotMatch(asked, /~|\//);
    assert.match(asked, /take it back out/);
  });
});

describe('the folder’s password', () => {
  const markup = (privateState: string) =>
    renderToStaticMarkup(
      createElement(Password, {
        view: { private: privateState, privateWords: 'Words.' } as never,
        busy: false,
        disabled: false,
        onBusy: () => {},
        onDone: () => {},
      }),
    );

  test('its button says it is at work while it sets or unlocks, and only then', () => {
    const drawn = (privateState: string, busy: boolean) =>
      /<button type="submit"[^>]*>[^<]*<\/button>/.exec(
        renderToStaticMarkup(
          createElement(Password, {
            view: { private: privateState, privateWords: 'Words.' } as never,
            busy,
            disabled: busy,
            onBusy: () => {},
            onDone: () => {},
          }),
        ),
      )?.[0] ?? '';
    assert.match(drawn('no-password', true), /aria-busy="true"[^>]*>Setting…</);
    assert.match(drawn('locked', true), /aria-busy="true"[^>]*>Unlocking…</);
    for (const state of ['no-password', 'locked']) {
      assert.doesNotMatch(drawn(state, false), /aria-busy/);
    }
  });

  test('Set Password, while it waits for a password, says why beside it', () => {
    const html = markup('no-password');
    const button = /<button type="submit"[^>]*>Set Password<\/button>/.exec(
      html,
    )?.[0];
    assert.ok(button, 'Set Password is drawn');
    assert.match(button, / disabled=""/);
    // The reason is drawn, and read with the button.
    const said = /aria-describedby="([^"]+)"/.exec(button)?.[1];
    assert.ok(said, 'the button names its reason');
    assert.match(
      html,
      new RegExp(`id="${said}"[^>]*>Type the password twice to set it\\.<`),
    );
  });

  test('Unlock, while it waits for the folder’s password, says why beside it', () => {
    assert.match(markup('locked'), /Type the folder’s password to unlock it\./);
  });

  test('a new one waits until both fields are filled, then the reason goes', () => {
    const twice = 'Type the password twice to set it.';
    assert.equal(passwordWaits('', ''), twice);
    assert.equal(passwordWaits('something', ''), twice);
    assert.equal(passwordWaits('', 'something'), twice);
    assert.equal(passwordWaits('something', 'something else'), null);
  });

  test('unlocking waits only for its one field', () => {
    assert.equal(
      passwordWaits('', null),
      'Type the folder’s password to unlock it.',
    );
    assert.equal(passwordWaits('something', null), null);
  });

  test('a password set offers a new one, and asks for nothing until pressed', () => {
    const html = markup('saved');
    assert.match(html, />Change Password…<\/button>/);
    assert.doesNotMatch(html, /<input/);
  });

  test('a folder whose key isn’t here says where a forgotten password is put right', () => {
    const html = markup('locked');
    assert.ok(html.includes(escape(FORGOT_WORDS.elsewhere)));
    assert.doesNotMatch(html, /Change Password/);
    assert.equal([...html.matchAll(/<input/g)].length, 1);
  });

  test('no password yet asks for a new one twice, with no current one', () => {
    const html = markup('no-password');
    assert.doesNotMatch(html, /Current password/);
    assert.equal([...html.matchAll(/<input/g)].length, 2);
  });
});

describe('a new password for a folder that has one', () => {
  const fields = {
    password: 'a long new password',
    again: 'a long new password',
    current: 'the old password',
    forgot: false,
  };

  test('goes with the current one', () => {
    assert.deepEqual(passwordChangeOf(fields), {
      change: { password: fields.password, current: fields.current },
    });
  });

  test('goes without it where it was forgotten, whatever was typed there', () => {
    assert.deepEqual(passwordChangeOf({ ...fields, forgot: true }), {
      change: { password: fields.password },
    });
  });

  test('asks for the current one where it wasn’t said to be forgotten', () => {
    assert.deepEqual(passwordChangeOf({ ...fields, current: '' }), {
      problem: CURRENT_FIRST,
    });
  });

  test('is refused when the two typings differ, or it is too short', () => {
    const differ = passwordChangeOf({ ...fields, again: 'something else' });
    assert.ok('problem' in differ && /aren’t the same/.test(differ.problem));
    const short = passwordChangeOf({
      ...fields,
      password: 'x',
      again: 'x',
      forgot: true,
    });
    assert.ok('problem' in short);
  });
});
