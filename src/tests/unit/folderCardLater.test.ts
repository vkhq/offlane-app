// SPDX-License-Identifier: GPL-3.0-or-later
// Not Now on Home's Offlane folder card closes it for good, so the card
// says where a folder can be chosen later, and its link opens Settings on
// the Offlane folder. Settings › Support brings the card back, once it was
// answered.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { CARD_KEY } from '../../renderer/settings/folder/steps';
import { FOLDER_GROUP } from '../../renderer/settings/folder/group';
import { searchGroup } from '../../renderer/settings/search';
import {
  FOLDER_CARD,
  SUPPORT_SEARCH,
} from '../../renderer/settings/searchGroups';

type Steps = typeof import('../../renderer/settings/folder/FolderSteps');
type SupportPage = typeof import('../../renderer/settings/support/Support');

let steps: Steps;
let support: SupportPage;
const kept = new Map<string, string>([[CARD_KEY, 'answered']]);

before(async () => {
  // The page's copies are made from `window` and `localStorage` as their
  // modules load, so the fakes are in place first: a Mac that answered
  // the card before.
  Object.assign(globalThis, {
    window: {
      usage: {},
      support: {},
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  });
  steps = await import('../../renderer/settings/folder/FolderSteps');
  support = await import('../../renderer/settings/support/Support');
});

const card = () =>
  renderToStaticMarkup(
    createElement(steps.FolderCardView, {
      onNotNow: () => {},
      onChoose: () => {},
    }),
  );

describe('Home’s folder card', () => {
  test('says where a folder can be chosen later, under its buttons', () => {
    const page = card();
    const notNow = page.indexOf('>Not Now</button>');
    const choose = page.indexOf('>Choose Offlane Folder…</button>');
    const later = page.indexOf('You can choose a folder later in');
    assert.ok(notNow > 0 && choose > notNow && later > choose);
    assert.match(
      page,
      /You can choose a folder later in <button[^>]*>Settings › Offlane Folder<\/button>\.<\/p>/,
    );
  });

  test('that line is drawn in the secondary text colour, which reads', () => {
    // The faint colour is about 2.3:1 on the card, too light for words a
    // person needs; the secondary one is above 4.5:1.
    assert.match(
      card(),
      /<p id="[^"]+" class="[^"]*\btext-ink-soft\b[^"]*">You can choose/,
    );
  });

  test('Not Now is described by that line', () => {
    const page = card();
    const described = /aria-describedby="([^"]+)"[^>]*>Not Now</.exec(page);
    assert.ok(described);
    assert.match(
      page,
      new RegExp(`<p id="${described[1]}"[^>]*>You can choose a folder later`),
    );
  });

  test('its link opens Settings on the Offlane folder', async () => {
    const modal = await import('../../renderer/settingsModal');
    modal.openSettings('support');
    modal.closeSettings();
    steps.openFolderSettings();
    assert.equal(modal.settingsGroup(), FOLDER_GROUP);
    assert.equal(FOLDER_GROUP, 'folder');
    modal.closeSettings();
  });
});

describe('Settings › Support', () => {
  const page = () => renderToStaticMarkup(createElement(support.Support));
  const button = (markup: string) =>
    /<button[^>]*>Show the Offlane Folder Card Again<\/button>/.exec(
      markup,
    )?.[0];

  test('offers the card again, in a section a search finds', () => {
    const markup = page();
    assert.match(markup, new RegExp(`>${FOLDER_CARD.name}</h2>`));
    for (const words of [
      'folder card',
      'Show the Offlane Folder Card Again',
      'not now',
    ]) {
      assert.equal(
        searchGroup(SUPPORT_SEARCH, words).label,
        'Support › Offlane Folder Card',
        words,
      );
    }
    const shown = button(markup);
    assert.ok(shown);
    assert.doesNotMatch(shown, / disabled=""/);
  });

  test('drops the card’s answer, so Home asks again', () => {
    assert.equal(kept.get(CARD_KEY), 'answered');
    steps.showFolderCardAgain();
    assert.equal(kept.has(CARD_KEY), false);
    // Nothing to bring back now: the button rests until Not Now again.
    assert.match(button(page()) ?? '', / disabled=""/);
  });
});
