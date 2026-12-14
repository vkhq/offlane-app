// How the PDF tools read on Home, in search and in what changed, and what
// their runs are called while they work and once they are done.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { changelog } from '../../../renderer/changelog';
import { rank } from 'offlane-core/shared/launcher/rank';
import { madeLabel, pastTense, progressive } from 'offlane-core/shared/verbs';
import { toolItems } from '../launcherItems';
import { loadTools } from '../toolLaunches';

const pdfTools = loadTools().filter(({ group }) => group === 'pdf');

/** What each word people type for a PDF job must find first. */
const FIRST: [query: string, id: string][] = [
  ['combine pdf', 'merge-pdfs'],
  ['join pdf', 'merge-pdfs'],
  ['merge pdf', 'merge-pdfs'],
  ['smaller pdf', 'compress-pdf'],
  ['pdf to jpg', 'pdf-to-images'],
  ['pdf to png', 'pdf-to-images'],
  ['jpg to pdf', 'images-to-pdf'],
  ['heic to pdf', 'images-to-pdf'],
  ['rotate pdf', 'organize-pdf'],
  ['reorder', 'organize-pdf'],
  ['insert page', 'organize-pdf'],
  ['remove pages', 'delete-pages'],
  ['extract pages', 'extract-pages'],
  ['split pdf', 'split-pdf'],
  ['bookmarks', 'split-pdf'],
  ['signature', 'sign-pdf'],
  ['fill in form', 'sign-pdf'],
  ['initials', 'sign-pdf'],
  ['encrypt', 'add-password'],
  ['password protect', 'add-password'],
  ['unlock', 'remove-password'],
  ['decrypt', 'remove-password'],
];

describe('finding a PDF tool', () => {
  for (const [query, id] of FIRST) {
    test(`"${query}" finds ${id} first`, () => {
      const top = rank(query, toolItems, undefined, 3).map((item) => item.id);
      assert.equal(top[0], `tool:${id}`, `${query}: ${top.join(', ')}`);
    });
  }

  test('"password" finds both password tools, adding first', () => {
    const top = rank('password', toolItems, undefined, 2).map(({ id }) => id);
    assert.deepEqual(top, ['tool:add-password', 'tool:remove-password']);
  });

  test('a word for a video or a picture still finds its own tool first', () => {
    // The PDF tools' words must not push the other tools down.
    for (const [query, id] of [
      ['rotate video', 'rotate-video'],
      ['rotate image', 'rotate-images'],
      ['trim video', 'trim-video'],
      ['merge video', 'merge-videos'],
      ['turn', 'rotate-video'],
      ['compress video', 'compress-video'],
      ['convert image', 'convert-images'],
    ]) {
      const top = rank(query, toolItems, undefined, 3).map((item) => item.id);
      assert.equal(top[0], `tool:${id}`, `${query}: ${top.join(', ')}`);
    }
  });
});

describe('a PDF tool on Home', () => {
  const pdfItems = toolItems.filter(({ id }) =>
    pdfTools.some((tool) => id === `tool:${tool.id}`),
  );

  test('every one is there, described', () => {
    assert.equal(pdfItems.length, pdfTools.length);
    assert.ok(pdfItems.length >= 11);
    for (const { id, description } of pdfItems) {
      assert.ok(description, id);
    }
  });

  test('says what it does in one short sentence', () => {
    // A card shows three lines of it; past about 70 letters it is cut.
    for (const { id, description = '' } of pdfItems) {
      assert.ok(description.length <= 70, `${id}: ${description.length}`);
      assert.match(description, /^[A-Z].*\.$/, id);
      assert.equal(description.split('. ').length, 1, id);
    }
  });

  test('in British words, without the words of a file’s insides', () => {
    for (const { id, description = '', keywords = [] } of pdfItems) {
      const words = [description, ...keywords].join(' ').toLowerCase();
      assert.doesNotMatch(
        words,
        /\bdocument object\b|\bcolor\b|\bcanceled\b/,
        id,
      );
    }
  });
});

describe('what a PDF tool’s run is called', () => {
  test('every button’s verb is known while running and once done', () => {
    for (const { id, pageAction, launch } of pdfTools) {
      assert.ok(pageAction, id);
      assert.notEqual(progressive(pageAction), 'Working', id);
      assert.notEqual(pastTense(pageAction), 'Done', id);
      if (launch) {
        assert.equal(launch.action, pageAction, id);
      }
    }
  });

  test('Images to PDF is making a PDF, then has made one', () => {
    assert.equal(progressive('Make PDF'), 'Making');
    assert.equal(pastTense('Make PDF'), 'PDF made');
    assert.equal(madeLabel('Make PDF', 'pdf', 1, 1), 'PDF Made');
    assert.equal(madeLabel('Make PDF', 'pdf', 3, 3), '3 PDFs Made');
    assert.equal(madeLabel('Make PDF', 'pdf', 2, 3), '2 of 3 PDFs Made');
  });

  test('the other PDF buttons, as the strip and History say them', () => {
    assert.equal(pastTense('Add Password'), 'Password added');
    assert.equal(pastTense('Remove Password'), 'Password removed');
    assert.equal(pastTense('Export Images'), 'Exported images');
    assert.equal(progressive('Split'), 'Splitting');
    assert.equal(pastTense('Sign'), 'Signed');
  });
});

describe('what changed', () => {
  test('newest first, each version once, on a real day', () => {
    const versions = changelog.map(({ version }) => version);
    assert.equal(new Set(versions).size, versions.length);
    const dates = changelog.map(({ date }) => date);
    for (const date of dates) {
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(!Number.isNaN(new Date(`${date}T00:00`).getTime()), date);
    }
    assert.deepEqual([...dates].sort().reverse(), dates);
  });

  test('versions fall from first to last', () => {
    const parts = changelog.map(({ version }) => {
      assert.match(version, /^\d+\.\d+\.\d+$/);
      return version.split('.').map(Number);
    });
    for (let i = 1; i < parts.length; i++) {
      const [before, after] = [parts[i - 1], parts[i]];
      const at = before.findIndex((part, j) => part !== after[j]);
      assert.ok(
        at !== -1 && before[at] > after[at],
        `${changelog[i - 1].version} before ${changelog[i].version}`,
      );
    }
  });

  test('the release the PDF tools came in names every one', () => {
    const release = changelog.find(({ version }) => version === '1.1.0');
    assert.ok(release);
    const words = release.changes.join(' ');
    for (const { id, name } of pdfTools) {
      assert.ok(words.includes(name), id);
    }
  });
});
