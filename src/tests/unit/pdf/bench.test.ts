// The bench that shows the PDF tools' screens in a plain browser: that the
// app never takes it in, that it answers calls and draws pages as main
// will, and that its stories build. Taking pictures needs a browser, so
// that part is run by hand with `npm run pdf-bench -- --shots`.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import sharp from 'sharp';

// The type check reaches the rest of the bench through these, though a
// test can't run it: its page code, and the command that serves it.
import type {} from '../../../../scripts/pdf-bench/page/shell';
import type {} from '../../../../scripts/pdf-bench/server';
import type {} from '../../../../scripts/pdf-bench/stories/three-pages';
import { buildFile, buildStory } from '../../../../scripts/pdf-bench/build';
import {
  createBench,
  samplePassword,
} from '../../../../scripts/pdf-bench/service';
import { pageUrl, plainPageBase } from 'offlane-core/shared/pdf/pageUrl';
import type { PdfOpened } from 'offlane-core/shared/pdf/types';
import { mixedSizesPages } from './documents';

const src = path.resolve(import.meta.dirname, '..', '..', '..');
const repo = path.resolve(src, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|tsx|mts|js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

describe('the bench', () => {
  test('is never shipped: nothing in the app or its build takes it in', () => {
    const app = sources(src).filter(
      (file) => !file.startsWith(path.join(src, 'tests') + path.sep),
    );
    const builds = readdirSync(repo)
      .filter((name) => /^(webpack|forge)\..*\.(ts|mts)$/.test(name))
      .map((name) => path.join(repo, name));
    assert.ok(app.length > 100 && builds.length > 0);
    const found = [...app, ...builds].filter((file) =>
      /pdf-bench/.test(readFileSync(file, 'utf8')),
    );
    assert.deepEqual(found, []);
  });
});

describe('the bench’s answers', () => {
  const bench = createBench();
  after(() => bench.closeAll());

  async function open(token: string): Promise<PdfOpened> {
    const answer = await bench.call('open', [token]);
    assert.ok(answer.ok);
    return answer.value as PdfOpened;
  }

  const picture = (id: string, page: number, width: 160 | 320 = 320) =>
    bench.picture(
      pageUrl(
        { id, page, width, version: 1, priority: 'visible' },
        plainPageBase,
      ),
    );

  test('opens a test document and says what is in it', async () => {
    const opened = await open('mixed-sizes');
    assert.equal(opened.state, 'ready');
    if (opened.state !== 'ready') return;
    assert.match(opened.info.id, /^[A-Za-z0-9_-]{16,64}$/);
    assert.deepEqual(
      opened.info.pages.map(({ width, height }) => [width, height]),
      mixedSizesPages.map(([width, height]) => [width, height]),
    );
  });

  test('draws its pages as JPEGs at the width asked for', async () => {
    const opened = await open('mixed-sizes');
    assert.equal(opened.state, 'ready');
    if (opened.state !== 'ready') return;
    for (const page of [0, 1, 2]) {
      const answer = await picture(opened.info.id, page);
      assert.equal(answer.status, 200);
      assert.equal(answer.type, 'image/jpeg');
      const { format, width, height } = await sharp(answer.body).metadata();
      assert.equal(format, 'jpeg');
      assert.equal(width, 320);
      const [w, h] = mixedSizesPages[page];
      assert.ok(Math.abs(height! - (320 * h) / w) <= 1);
    }
  });

  test('refuses pictures of what isn’t there, as a 404', async () => {
    const opened = await open('text-3');
    assert.equal(opened.state, 'ready');
    if (opened.state !== 'ready') return;
    const { id } = opened.info;
    assert.equal((await picture(id, 3)).status, 404);
    assert.equal((await picture('A'.repeat(20), 0)).status, 404);
    const url = pageUrl(
      { id, page: 0, width: 320, version: 1, priority: 'visible' },
      plainPageBase,
    );
    assert.equal(
      (await bench.picture(url.replace('w=320', 'w=300'))).status,
      404,
    );
    assert.equal(
      (await bench.picture(url.replace('/pdf/', '/x/'))).status,
      404,
    );
    await bench.call('close', [id]);
    assert.equal((await picture(id, 0)).status, 404);
  });

  test('asks for a password, and opens only with the right one', async () => {
    const opened = await open('locked');
    assert.equal(opened.state, 'locked');
    if (opened.state !== 'locked') return;
    assert.equal((await picture(opened.id, 0)).status, 404);

    const wrong = await bench.call('unlock', [opened.id, 'Not It']);
    assert.ok(wrong.ok);
    assert.equal((wrong.value as PdfOpened).state, 'locked');

    const right = await bench.call('unlock', [opened.id, samplePassword]);
    assert.ok(right.ok);
    const unlocked = right.value as PdfOpened;
    assert.equal(unlocked.state, 'ready');
    if (unlocked.state === 'ready')
      assert.equal(unlocked.info.encrypted, 'password');
    assert.equal((await picture(opened.id, 0)).status, 200);
  });

  test('says why a file can’t be opened', async () => {
    assert.deepEqual(await open('not-pdf'), {
      state: 'failed',
      name: 'Notes.pdf',
      reason: 'not-pdf',
    });
    const unknown = await open('../etc/passwd');
    assert.equal(unknown.state, 'failed');
  });

  test('checks what the page sends, as main does', async () => {
    for (const args of [null, {}, 'mixed-sizes', [1, 2, 3, 4, 5]]) {
      const answer = await bench.call('open', args);
      assert.equal(answer.ok, false);
    }
    assert.equal((await bench.call('open', [42])).ok, false);
    assert.equal((await bench.call('open', ['x'.repeat(65)])).ok, false);
    assert.equal((await bench.call('unlock', ['nope', 'x'])).ok, false);
    const answer = await bench.call('constructor', []);
    assert.deepEqual(answer, {
      ok: false,
      error: { message: 'The bench can’t answer that yet.' },
    });
  });
});

describe('building a story', () => {
  test('bundles its script, the app’s styles and fonts', async () => {
    const built = await buildStory('three-pages');
    assert.ok(built.has('story.js'));
    const css = new TextDecoder().decode(built.get('app.css')!.body);
    assert.match(css, /\.bg-group\b/);
    assert.match(css, /\.shadow-float\b/);
    assert.ok([...built.keys()].some((file) => file.endsWith('.woff2')));
  });

  test('refuses a story that reaches webpack’s module lists', async () => {
    const dir = realpathSync(await mkdtemp(path.join(tmpdir(), 'bench-')));
    try {
      const file = path.join(dir, 'story.tsx');
      await writeFile(
        file,
        `import ${JSON.stringify(path.join(src, 'renderer', 'launcher', 'providers', 'tools.ts'))};\nexport default () => null;\n`,
      );
      await assert.rejects(buildFile('listed', file), /require\.context/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('stands in for the app’s list of tools with an empty one', async () => {
    const dir = realpathSync(await mkdtemp(path.join(tmpdir(), 'bench-')));
    try {
      const file = path.join(dir, 'story.tsx');
      await writeFile(
        file,
        `import { tools } from ${JSON.stringify(path.join(src, 'renderer', 'tools', 'index.ts'))};\nexport default () => tools.length;\n`,
      );
      const built = await buildFile('listed', file);
      assert.ok(built.has('story.js'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
