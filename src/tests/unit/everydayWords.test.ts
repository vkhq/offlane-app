// How the tools that read, hear, cut out, rename and record are found by
// the words people use, how they read on Home and in what changed, how the
// README lists every tool but one, and when a list of tools marks one this Mac
// can't run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { changelog } from '../../renderer/changelog';
import { outOfReach } from '../../renderer/toolkit/readiness';
import type { EngineOffer } from 'offlane-core/shared/engines';
import type { MacView, Reason } from 'offlane-core/shared/helper/reasons';
import { rank } from 'offlane-core/shared/launcher/rank';
import { toolItems } from './launcherItems';
import { loadTools } from './toolLaunches';

const tools = loadTools();

/** The nine tools that came with macOS's engines and Batch Rename. */
const NINE = [
  'replace-audio',
  'burn-in-subtitles',
  'record-audio',
  'batch-rename',
  'remove-background',
  'extract-text',
  'transcribe',
  'translate',
  'summarize',
];

const nine = tools.filter(({ id }) => NINE.includes(id));

/** What each everyday word must find first. */
const FIRST: [query: string, id: string][] = [
  ['subtitles', 'burn-in-subtitles'],
  ['add subtitles', 'burn-in-subtitles'],
  ['captions', 'burn-in-subtitles'],
  ['closed captions', 'transcribe'],
  ['speech to text', 'transcribe'],
  ['audio to text', 'transcribe'],
  ['video to text', 'transcribe'],
  ['voice memo', 'record-audio'],
  ['voice recorder', 'record-audio'],
  ['system audio', 'record-audio'],
  ['ocr', 'extract-text'],
  ['image to text', 'extract-text'],
  ['pdf to text', 'extract-text'],
  ['text from pdf', 'extract-text'],
  ['pdf to word', 'convert-pdf'],
  ['pdf to excel', 'convert-pdf'],
  ['pdf/a', 'convert-pdf'],
  ['cut out', 'remove-background'],
  ['cutout', 'remove-background'],
  ['transparent background', 'remove-background'],
  ['rename photos', 'batch-rename'],
  ['rename files', 'batch-rename'],
  ['bulk rename', 'batch-rename'],
  ['translation', 'translate'],
  ['translate subtitles', 'translate'],
  ['tldr', 'summarize'],
  ['summarise', 'summarize'],
  ['add music', 'replace-audio'],
  ['new soundtrack', 'replace-audio'],
];

const top = (query: string, count = 3) =>
  rank(query, toolItems, undefined, count).map(({ id }) => id);

describe('finding a tool by everyday words', () => {
  for (const [query, id] of FIRST) {
    test(`"${query}" finds ${id} first`, () => {
      const found = top(query);
      assert.equal(found[0], `tool:${id}`, `${query}: ${found.join(', ')}`);
    });
  }

  test('words for subtitles find both tools that make or use them', () => {
    for (const query of ['subtitles', 'captions', 'srt']) {
      const found = top(query, 2);
      assert.ok(found.includes('tool:transcribe'), `${query}: ${found}`);
      assert.ok(found.includes('tool:burn-in-subtitles'), `${query}: ${found}`);
    }
  });

  test('a word for another tool still finds that tool first', () => {
    // The new words must not push the other tools down.
    for (const [query, id] of [
      ['crop video', 'crop-video'],
      ['trim edges', 'crop-video'],
      ['trim video', 'trim-video'],
      ['trim audio', 'trim-audio'],
      ['compress video', 'compress-video'],
      ['convert image', 'convert-images'],
      ['merge pdf', 'merge-pdfs'],
      ['extract audio', 'extract-audio'],
      ['remove metadata', 'remove-metadata'],
    ]) {
      const found = top(query);
      assert.equal(found[0], `tool:${id}`, `${query}: ${found.join(', ')}`);
    }
  });
});

describe('the nine on Home', () => {
  const items = toolItems.filter(({ id }) =>
    NINE.some((tool) => id === `tool:${tool}`),
  );

  test('every one is there, described', () => {
    assert.equal(items.length, NINE.length);
    for (const { id, description } of items) assert.ok(description, id);
  });

  test('says what it does in one short sentence', () => {
    // A card shows three lines of it; past about 70 letters it is cut.
    for (const { id, description = '' } of items) {
      assert.ok(description.length <= 70, `${id}: ${description.length}`);
      assert.match(description, /^[A-Z].*\.$/, id);
      assert.equal(description.split('. ').length, 1, id);
    }
  });

  test('in British words', () => {
    for (const { id, description = '' } of items) {
      assert.doesNotMatch(description, /\bcolor\b|\bcanceled\b/i, id);
    }
  });
});

describe('what changed', () => {
  test('the release they came in names each of the nine', () => {
    const release = changelog.find(({ version }) => version === '1.1.0');
    assert.ok(release);
    const words = release.changes.join(' ');
    for (const { id, name } of nine) assert.ok(words.includes(name), id);
  });

  // Every release but the first, which was written before these rules.
  test('a change is one plain line, with no raw codes', () => {
    const releases = changelog.filter(({ version }) => version !== '1.0.0');
    assert.equal(releases.length, changelog.length - 1);
    for (const change of releases.flatMap(({ changes }) => changes)) {
      assert.match(change, /^[A-Z].*\.$/, change);
      assert.doesNotMatch(change, /\b[a-z]+-[a-z]+-[a-z]+\b/, change);
    }
  });
});

describe('the README', () => {
  const readme = readFileSync(
    path.join(__dirname, '..', '..', '..', 'README.md'),
    'utf8',
  );
  const groupNames: Record<string, string> = {
    video: 'Video',
    audio: 'Audio',
    images: 'Images',
    pdf: 'PDF',
    documents: 'Documents',
    text: 'Text',
    files: 'Files',
  };

  // Download Video is left out of the README on purpose, so it is the one
  // tool that the rows must not list.
  const unlisted = tools.filter(({ id }) => id === 'download-video');
  const listed = tools.filter((tool) => !unlisted.includes(tool));

  test('lists every tool but Download Video by its name, in its group’s row', () => {
    assert.equal(unlisted.length, 1);
    for (const { id, group, name } of listed) {
      const row = new RegExp(`^\\| ${groupNames[group]} +\\|(.*)\\|$`, 'm');
      const cells = row.exec(readme)?.[1] ?? '';
      const names = cells.split(',').map((cell) => cell.trim());
      assert.ok(names.includes(name), `${id} in ${group}: ${cells}`);
    }
  });

  test('says nothing of Download Video', () => {
    for (const { id, name } of unlisted) {
      // Its name in any case and with any spacing, and its id, which a
      // link to its page would carry.
      const words = name.split(' ').join('[\\s-]*');
      assert.doesNotMatch(readme, new RegExp(words, 'i'));
      assert.ok(!readme.includes(id), id);
    }
  });

  test('marks none as still to come', () => {
    assert.doesNotMatch(readme, /coming|✓/i);
  });
});

describe('a tool this Mac can’t run, in the window’s lists', () => {
  const tooOld: Reason = {
    code: 'macos-too-old',
    words: 'Transcribe needs macOS 26 or later. This Mac has macOS 15.5.',
    action: 'software-update',
  };
  const mac = (ready: boolean, reason: Reason | null): EngineOffer => ({
    id: 'macos',
    kind: 'macos',
    area: 'speech',
    name: 'macOS',
    ready,
    reason,
    download: null,
    onDisk: null,
  });
  const whisper = (
    ready: boolean,
    download: EngineOffer['download'],
  ): EngineOffer => ({
    id: 'whisper-small',
    kind: 'download',
    area: 'speech',
    name: 'Whisper Small',
    ready,
    reason: null,
    download,
    onDisk: ready ? 1 : null,
  });
  const view = (reasons: Record<string, Reason>): MacView => ({
    status: 'known',
    choices: {},
    speechInstalled: [],
    reasons,
  });

  test('is marked with why when no engine can run or be downloaded', () => {
    assert.deepEqual(outOfReach('transcribe', [mac(false, tooOld)], null), {
      words: tooOld.words,
      short: 'Needs macOS 26',
    });
    assert.deepEqual(
      outOfReach(
        'transcribe',
        [mac(false, tooOld), whisper(false, null)],
        null,
      ),
      { words: tooOld.words, short: 'Needs macOS 26' },
    );
  });

  test('is not marked while another engine can run, or be downloaded', () => {
    assert.equal(
      outOfReach('transcribe', [mac(false, tooOld), whisper(true, null)], null),
      null,
    );
    const part = { parts: [], bytes: 470 * 1024 * 1024 };
    assert.equal(
      outOfReach(
        'transcribe',
        [mac(false, tooOld), whisper(false, part)],
        null,
      ),
      null,
    );
    assert.equal(outOfReach('transcribe', [mac(true, null)], null), null);
  });

  test('is not marked while the Mac or the engines aren’t known', () => {
    for (const code of ['checking', 'unknown'] as const) {
      const reason: Reason = { code, words: '…', action: null };
      assert.equal(outOfReach('transcribe', [mac(false, reason)], null), null);
      assert.equal(
        outOfReach('transcribe', [], view({ transcribe: reason })),
        null,
      );
    }
    // Main's reason is not used before it has said what the engines are:
    // one may be downloaded.
    assert.equal(
      outOfReach('transcribe', null, view({ transcribe: tooOld })),
      null,
    );
    assert.equal(
      outOfReach('transcribe', [], { ...view({}), status: 'checking' }),
      null,
    );
  });

  test('without an Engine option, goes by main’s reason for it', () => {
    assert.deepEqual(
      outOfReach('transcribe', [], view({ transcribe: tooOld })),
      {
        words: tooOld.words,
        short: 'Needs a newer macOS',
      },
    );
    assert.equal(
      outOfReach('summarize', [], view({ transcribe: tooOld })),
      null,
    );
    // A name an object already has is no tool's reason.
    assert.equal(outOfReach('toString', [], view({})), null);
  });
});
