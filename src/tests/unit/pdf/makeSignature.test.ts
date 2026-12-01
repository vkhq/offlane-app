// The New Signature sheet, as far as it can be checked without a browser:
// that its story builds with the three hand faces in it, so they ship with
// the app rather than being fetched, and that the sheet's files reach for
// nothing a page may not have. (That only one file imports the engine is
// checked with the engine.)

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

// The type check reaches the story through this, though a test can't run
// it.
import type {} from '../../../../scripts/pdf-bench/stories/make-signature';
import { buildStory } from '../../../../scripts/pdf-bench/build';

const signDir = path.resolve(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'renderer',
  'pdf',
  'sign',
);

describe('the New Signature sheet', () => {
  test('builds, with the three hand faces bundled', async () => {
    const built = await buildStory('make-signature');
    assert.ok(built.has('story.js'));
    const fonts = [...built.keys()].filter((file) => file.endsWith('.woff2'));
    for (const face of ['caveat', 'dancing-script', 'homemade-apple']) {
      assert.ok(
        fonts.some((file) => file.includes(face)),
        `${face} is bundled`,
      );
    }
    // Every face's CSS names the family the canvas asks for.
    const css = [...built.entries()]
      .filter(([file]) => file.endsWith('.css'))
      .map(([, { body }]) => new TextDecoder().decode(body))
      .join('\n');
    for (const family of ['Caveat', 'Dancing Script', 'Homemade Apple']) {
      assert.ok(
        css.includes(`font-family: '${family}'`) ||
          css.includes(`font-family:"${family}"`) ||
          css.includes(`font-family: "${family}"`),
        family,
      );
    }
  });

  test('imports nothing from Electron or Node', () => {
    for (const file of readdirSync(signDir)) {
      const source = readFileSync(path.join(signDir, file), 'utf8');
      for (const banned of [/from 'electron'/, /from 'node:/]) {
        assert.doesNotMatch(source, banned, `${file} imports ${banned}`);
      }
    }
  });
});
