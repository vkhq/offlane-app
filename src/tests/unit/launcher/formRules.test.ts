// What a form keeps while another screen is over it, whether it is drawn as
// a list of ticks, where a menu of choices is ruled, the ↵ that sends it
// again when main asks for that, and the button pressed as it shows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import type { KeyPress } from 'offlane-core/shared/launcher/moveKeys';
import { clearOutQuestion } from 'offlane-core/shared/launcher/screenshotFinder';
import type { FormField } from 'offlane-core/shared/launcher/views';
import {
  chosenLink,
  defaultChangedWords,
  fileFieldPressed,
  isTickList,
  MAX_PRESS,
  pressOnShow,
  ruleCount,
  ruledAfter,
  SAVE_QUICKLINK,
  sendsAgain,
  typedDoneAfterForm,
  valuesToKeep,
} from '../../../shared/launcher/formRules';

const text = (id: string, secret?: boolean): FormField => ({
  id,
  kind: 'text',
  label: id,
  value: '',
  ...(secret && { secret }),
});

const checkbox = (id: string): FormField => ({
  id,
  kind: 'checkbox',
  label: id,
  value: true,
});

describe('what a form keeps', () => {
  test('is all of it where nothing is a password', () => {
    const values = { name: 'Notes', clips: true };
    assert.equal(
      valuesToKeep([text('name'), checkbox('clips')], values),
      values,
    );
  });

  test('leaves each password empty, and keeps the rest', () => {
    const values = {
      password: 'correct horse',
      again: 'correct horse',
      clips: false,
    };
    assert.deepEqual(
      valuesToKeep(
        [text('password', true), text('again', true), checkbox('clips')],
        values,
      ),
      { password: '', again: '', clips: false },
    );
    // What is typed is the form's own, and stays as it was.
    assert.equal(values.password, 'correct horse');
  });

  test('never has a password in it, however it is written', () => {
    const kept = valuesToKeep([text('every'), text('password', true)], {
      every: 'daily',
      password: ' päss wörd ',
    });
    assert.equal(JSON.stringify(kept).includes('ss w'), false);
    assert.deepEqual(kept, { every: 'daily', password: '' });
  });

  test('keeps a field that only has a password’s name', () => {
    assert.deepEqual(valuesToKeep([text('password')], { password: 'x' }), {
      password: 'x',
    });
  });

  test('adds nothing for a password not filled in yet', () => {
    assert.deepEqual(valuesToKeep([text('password', true)], {}), {});
  });
});

describe('a list of ticks', () => {
  test('is a form of checkboxes alone, as an app being removed has', () => {
    const removal: FormField[] = [
      { ...checkbox('app'), label: 'Notes Maker', hint: 'The app, 84 MB' },
      {
        ...checkbox('left-0'),
        label: '~/Library/Application Support/com.maker.notes',
      },
      { ...checkbox('left-1'), label: '~/Library/Caches/com.maker.notes' },
    ];
    assert.equal(isTickList(removal), true);
    assert.equal(isTickList([checkbox('one')]), true);
  });

  test('isn’t a form with any other field among its checkboxes', () => {
    const choice: FormField = {
      id: 'clash',
      kind: 'dropdown',
      label: 'If One Is Already Here',
      value: 'keep',
      options: [{ value: 'keep', label: 'Keep What Is Here' }],
    };
    assert.equal(
      isTickList([checkbox('quicklinks'), checkbox('snippets'), choice]),
      false,
    );
    assert.equal(isTickList([text('name'), checkbox('clips')]), false);
    assert.equal(isTickList([text('name')]), false);
  });

  test('isn’t a form with no fields', () => {
    assert.equal(isTickList([]), false);
  });
});

describe('a menu’s rules', () => {
  type Choice = { label: string; note?: string };
  const plain: Choice = { label: 'Safari' };
  const noted: Choice = { label: 'Finder', note: 'Default' };

  test('follow a choice set apart by its note', () => {
    const options = [noted, plain, plain];
    assert.equal(ruledAfter(options, 0), true);
    assert.equal(ruledAfter(options, 1), false);
    assert.equal(ruledAfter(options, 2), false);
    assert.equal(ruleCount(options), 1);
  });

  test('follow only the last of several set apart', () => {
    const options = [noted, noted, plain];
    assert.equal(ruledAfter(options, 0), false);
    assert.equal(ruledAfter(options, 1), true);
    assert.equal(ruleCount(options), 1);
  });

  test('are none where every choice has a note, as each backup has', () => {
    const backups = [{ note: '12 KB' }, { note: '11 KB' }, { note: '9 KB' }];
    assert.deepEqual(
      backups.map((_backup, index) => ruledAfter(backups, index)),
      [false, false, false],
    );
    assert.equal(ruleCount(backups), 0);
  });

  test('are none under the last choice, or past the end', () => {
    assert.equal(ruledAfter([plain, noted], 1), false);
    assert.equal(ruledAfter([noted], 0), false);
    assert.equal(ruledAfter([noted, plain], 5), false);
    assert.equal(ruleCount([]), 0);
  });

  test('take an empty note for none', () => {
    assert.equal(ruledAfter([{ note: '' }, plain], 0), false);
    assert.equal(ruledAfter([noted, { note: '' }], 0), true);
  });
});

describe('sending a form again, when main asks', () => {
  const press = (key: string, held: Partial<KeyPress> = {}): KeyPress => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...held,
  });

  test('is what the question to clear out screenshots says to press', () => {
    const question = clearOutQuestion([{ kind: 'picture' }]);
    assert.match(question, /↵ again$/);
    assert.equal(sendsAgain(press('Enter'), true), true);
  });

  test('is never a plain ↵ while nothing is asked: a field has it', () => {
    assert.equal(sendsAgain(press('Enter'), false), false);
  });

  test('is only a plain ↵', () => {
    for (const held of [
      { metaKey: true },
      { ctrlKey: true },
      { altKey: true },
      { shiftKey: true },
    ]) {
      assert.equal(sendsAgain(press('Enter', held), true), false);
    }
    for (const key of [' ', 'Tab', 'Escape', 'ArrowDown', 'y']) {
      assert.equal(sendsAgain(press(key), true), false, key);
    }
  });
});

describe('a button pressed as a form shows', () => {
  const fields: FormField[] = [
    { id: 'name', kind: 'text', label: 'Name', value: '' },
    { id: 'link', kind: 'text', label: 'Link', value: '', link: true },
  ];

  test('the file button fills in the link field', () => {
    assert.equal(fileFieldPressed(fields, 'file'), 'link');
  });

  test('any other button, or none, presses nothing', () => {
    for (const press of [undefined, 'aside', 'File', '']) {
      assert.equal(fileFieldPressed(fields, press), null, String(press));
    }
  });

  test('a form with no link field shows as it is', () => {
    assert.equal(fileFieldPressed([fields[0]], 'file'), null);
  });

  test('only a short name from over the connection is taken', () => {
    assert.equal(pressOnShow('file'), 'file');
    for (const raw of [undefined, null, 7, {}, '', 'x'.repeat(MAX_PRESS + 1)]) {
      assert.equal(pressOnShow(raw), undefined, JSON.stringify(raw));
    }
  });
});

describe('the link a chosen file or folder goes in as', () => {
  const chosen = 'file:///Users/someone/x%20y';

  test('a plain path stays a plain path, its codes written out', () => {
    assert.equal(chosenLink('/Users/other/x y', chosen), '/Users/someone/x y');
    assert.equal(chosenLink('~/Projects', chosen), '/Users/someone/x y');
    assert.equal(
      chosenLink('/Old', 'file:///Users/someone/Caf%C3%A9%20%23%201'),
      '/Users/someone/Café # 1',
    );
    assert.equal(
      chosenLink('/Old', 'file://localhost/Users/someone/x'),
      '/Users/someone/x',
    );
  });

  test('a URL, or nothing, takes the URL as it came', () => {
    for (const before of [
      '',
      '   ',
      'file:///Users/other/x%20y',
      'https://a.example/{query}',
    ]) {
      assert.equal(chosenLink(before, chosen), chosen, before);
    }
  });

  test('a path a plain path can’t say stays a URL', () => {
    for (const odd of [
      // Braces would be read as a placeholder.
      'file:///Users/someone/%7Bnot%20a%20placeholder%7D',
      // Another computer's file.
      'file://server/share/x',
      // A code that is no character, and a nul.
      'file:///Users/someone/%E0%A4%A',
      'file:///Users/someone/a%00b',
      // A link is saved trimmed: a folder whose name ends in a space or a
      // line break would be saved as another folder.
      'file:///Users/someone/Projects%20',
      'file:///Users/someone/Projects%0A',
      'file:///Users/someone/Projects%C2%A0',
      // Not a file at all.
      'https://a.example/x',
    ]) {
      assert.equal(chosenLink('/Old', odd), odd, odd);
    }
  });
});

describe('Open With, as a quicklink’s link changes', () => {
  const finder = { value: '', label: 'Finder', note: 'Default' };
  const safari = { value: '', label: 'Safari' };

  test('a web link that opens in the browser says so under the field', () => {
    assert.equal(
      defaultChangedWords(finder, safari, ''),
      'Opens in Safari, the default for this link.',
    );
  });

  test('says nothing while the default is as given, or another is chosen', () => {
    assert.equal(
      defaultChangedWords(finder, { value: '', label: 'Finder' }, ''),
      null,
    );
    assert.equal(
      defaultChangedWords(finder, safari, 'com.google.Chrome'),
      null,
    );
    assert.equal(defaultChangedWords(undefined, safari, ''), null);
  });
});

describe('what is typed, once a quicklink is saved', () => {
  const form = { submit: SAVE_QUICKLINK };
  const saved = { kind: 'done', hide: false, pop: true } as const;

  test('goes, so new typing doesn’t run on to what found the form', () => {
    assert.equal(SAVE_QUICKLINK, 'Save Quicklink');
    for (const toast of ['Quicklink created', 'Quicklink saved']) {
      assert.equal(typedDoneAfterForm(form, { ...saved, toast }, 0), true);
    }
  });

  test('stays while the form does: not closed, asked again, or refused', () => {
    assert.equal(
      typedDoneAfterForm(form, { kind: 'done', hide: false }, 0),
      false,
    );
    assert.equal(
      typedDoneAfterForm(form, { ...saved, confirm: true }, 0),
      false,
    );
    assert.equal(
      typedDoneAfterForm(form, { ...saved, refused: 'Not allowed.' }, 0),
      false,
    );
  });

  test('stays where the panel hides for it, so the form isn’t closed here', () => {
    assert.equal(typedDoneAfterForm(form, { ...saved, hide: true }, 0), false);
    assert.equal(
      typedDoneAfterForm(form, { ...saved, toast: 'Saved', thenHide: true }, 0),
      false,
    );
  });

  test('stays under a form opened from a list, which keeps its own', () => {
    assert.equal(typedDoneAfterForm(form, saved, 1), false);
  });

  test('stays for any other form, and where there is none', () => {
    assert.equal(
      typedDoneAfterForm({ submit: 'Save Snippet' }, saved, 0),
      false,
    );
    assert.equal(typedDoneAfterForm(undefined, saved, 0), false);
  });

  test('is what the launcher does as a form is sent, taken as typed', () => {
    const app = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../renderer/launcher/LauncherApp.tsx',
      ),
      'utf8',
    );
    // After what came of it is settled, and by the same way typing takes
    // text, so nothing chosen for the old text is left behind.
    assert.match(
      app,
      /settle\(result\);[\s\S]{0,500}if \(typedDoneAfterForm\(form, result, views\.depth - 1\)\) takeText\(''\);/,
    );
  });
});
