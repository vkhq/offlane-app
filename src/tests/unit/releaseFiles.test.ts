// SPDX-License-Identifier: GPL-3.0-or-later
// The files a release gets beside its versioned zip: the version a tag
// names, latest.json, and the version-less copy with its checksum. The zip
// here is a few bytes made by the test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  isPrerelease,
  latestJson,
  shaOfFile,
  versionOfTag,
  writeReleaseFiles,
} from '../../../scripts/ci/release-files.mjs';

const REPO = 'https://github.com/vkhq/offlane-app';
const A = 'a'.repeat(64);

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A folder holding a tiny "zip" and its .sha256 file, as the release job
 *  has them. */
const releaseFolder = (version: string) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'release-files-')));
  dirs.push(dir);
  const name = `Offlane-${version}-mac-arm64.zip`;
  const bytes = 'zip for arm64';
  const sha = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(path.join(dir, name), bytes);
  writeFileSync(path.join(dir, `${name}.sha256`), `${sha}  ${name}\n`);
  return dir;
};

describe('the version a tag names', () => {
  test('a release and a pre-release', () => {
    assert.equal(versionOfTag('v1.2.3'), '1.2.3');
    assert.equal(versionOfTag('v1.0.0-rc.1'), '1.0.0-rc.1');
    assert.equal(isPrerelease('1.2.3'), false);
    assert.equal(isPrerelease('1.0.0-rc.1'), true);
  });

  test('anything else is refused', () => {
    for (const tag of [
      '1.2.3',
      'v1.2',
      'v1.2.3/../x',
      'v1.2.3 ',
      'v1.2.3-',
      'v1.2.3-rc/1',
      'v1.2.3;rm',
      'v',
    ]) {
      assert.throws(() => versionOfTag(tag), /doesn't name a version/, tag);
    }
  });
});

describe('latest.json', () => {
  test('names the versioned zip, its URL and its SHA-256, for arm64 only', () => {
    assert.deepEqual(latestJson('1.2.3', `${REPO}/`, { arm64: A }), {
      version: '1.2.3',
      arm64: {
        file: 'Offlane-1.2.3-mac-arm64.zip',
        url: `${REPO}/releases/download/v1.2.3/Offlane-1.2.3-mac-arm64.zip`,
        sha256: A,
      },
    });
  });

  test('a SHA-256 that isn’t one is refused', () => {
    assert.throws(() => latestJson('1.2.3', REPO, { arm64: 'A' }));
    assert.throws(() => shaOfFile('not a sum  file.zip'));
    assert.equal(shaOfFile(`${A.toUpperCase()}  x.zip\n`), A);
  });
});

describe('writing the release files', () => {
  test('a copy, a checksum that shasum reads, and latest.json', () => {
    const dir = releaseFolder('2.0.0');
    const written = writeReleaseFiles('v2.0.0', dir, REPO);
    assert.deepEqual(written, [
      'Offlane-mac-arm64.zip',
      'Offlane-mac-arm64.zip.sha256',
      'latest.json',
    ]);
    assert.equal(readdirSync(dir).length, 5);
    const copy = readFileSync(path.join(dir, 'Offlane-mac-arm64.zip'));
    assert.equal(copy.toString(), 'zip for arm64');
    const sha = createHash('sha256').update(copy).digest('hex');
    assert.equal(
      readFileSync(path.join(dir, 'Offlane-mac-arm64.zip.sha256'), 'utf8'),
      `${sha}  Offlane-mac-arm64.zip\n`,
    );
    const latest = JSON.parse(
      readFileSync(path.join(dir, 'latest.json'), 'utf8'),
    );
    assert.deepEqual(Object.keys(latest), ['version', 'arm64']);
    assert.equal(latest.version, '2.0.0');
    assert.equal(latest.arm64.file, 'Offlane-2.0.0-mac-arm64.zip');
    assert.equal(latest.arm64.sha256, sha);
  });

  test('a zip that doesn’t match its .sha256 stops it, writing nothing', () => {
    const dir = releaseFolder('2.0.0');
    writeFileSync(path.join(dir, 'Offlane-2.0.0-mac-arm64.zip'), 'changed');
    assert.throws(
      () => writeReleaseFiles('v2.0.0', dir, REPO),
      /doesn't match its \.sha256/,
    );
    assert.ok(!readdirSync(dir).includes('latest.json'));
  });
});
