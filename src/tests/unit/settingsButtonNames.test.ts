// SPDX-License-Identifier: GPL-3.0-or-later
// Settings' buttons that are short beside their row's label ("Change…")
// say what they do whole to VoiceOver: which folder they change, or which
// program they choose. Their words on the screen stay short.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

let NoFolder: typeof import('../../renderer/settings/folder/OfflaneFolder').NoFolder;
let FolderCardView: typeof import('../../renderer/settings/folder/FolderSteps').FolderCardView;

before(async () => {
  // The page's modules read `window` as they load.
  Object.assign(globalThis, { window: { usage: {} } });
  ({ NoFolder } = await import('../../renderer/settings/folder/OfflaneFolder'));
  ({ FolderCardView } =
    await import('../../renderer/settings/folder/FolderSteps'));
});

// Settings' sections ask main for what they show as they are drawn, and
// load every tool as they load, which only the page's bundler can: their
// buttons are read from the source.
const settings = readFileSync(
  path.join(import.meta.dirname, '../../renderer/components/SettingsModal.tsx'),
  'utf8',
);

/** The opening tag and words of each button in `source`. */
const buttons = (source: string) =>
  [...source.matchAll(/<button\b([\s\S]*?)>\s*([^<]*?)\s*<\/button>/g)].map(
    ([, tag, words]) => ({ tag, words }),
  );

describe('a short button says what it does whole', () => {
  test('Downloads’ Change… changes the Download Folder', () => {
    const change = buttons(settings).filter(({ words }) => words === 'Change…');
    assert.equal(change.length, 1);
    assert.match(change[0].tag, /aria-label="Change Download Folder…"/);
    assert.match(change[0].tag, /onClick=\{chooseFolder\}/);
  });

  test('yt-dlp’s Choose… chooses yt-dlp, and Find on Its Own says itself', () => {
    const choose = buttons(settings).filter(({ words }) =>
      words.includes("'Choose…'"),
    );
    assert.equal(choose.length, 1);
    assert.match(
      choose[0].tag,
      /aria-label=\{found\.chosen \? undefined : 'Choose yt-dlp…'\}/,
    );
    assert.match(choose[0].words, /found\.chosen \? 'Find on Its Own'/);
  });

  test('the Offlane Folder’s Choose Folder… chooses the Offlane folder', () => {
    const html = renderToStaticMarkup(
      createElement(NoFolder, {
        suggested: '~/Offlane',
        disabled: false,
        onChoose: () => {},
      }),
    );
    assert.match(
      html,
      /<button[^>]*aria-label="Choose Offlane Folder…"[^>]*>Choose Folder…<\/button>/,
    );
  });

  test('Home’s card for the folder names its Choose Folder… the same way', () => {
    const html = renderToStaticMarkup(
      createElement(FolderCardView, { onNotNow: () => {}, onChoose: () => {} }),
    );
    assert.match(
      html,
      /<button[^>]*aria-label="Choose Offlane Folder…"[^>]*>Choose Folder…<\/button>/,
    );
    // Not Now keeps its own words as its name.
    assert.match(html, /<button(?![^>]*aria-label)[^>]*>Not Now<\/button>/);
  });
});
