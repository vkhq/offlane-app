// SPDX-License-Identifier: GPL-3.0-or-later
// The files a release gets beside its versioned zip and disk image: the
// version a tag names, latest.json, and the version-less copies with their
// checksums. The zip and the image here are a few bytes made by the test.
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

const B = 'b'.repeat(64);

/** A folder holding a tiny "zip" and "disk image", each with its .sha256
 *  file, as the release job has them. */
const releaseFolder = (version: string, kinds = ['zip', 'dmg']) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'release-files-')));
  dirs.push(dir);
  for (const kind of kinds) {
    const name = `Offlane-${version}-mac-arm64.${kind}`;
    const bytes = `${kind} for arm64`;
    const sha = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(path.join(dir, name), bytes);
    writeFileSync(path.join(dir, `${name}.sha256`), `${sha}  ${name}\n`);
  }
  return dir;
};

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');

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
  test('names the versioned zip and disk image, their URLs and SHA-256s, for arm64 only', () => {
    assert.deepEqual(latestJson('1.2.3', `${REPO}/`, { zip: A, dmg: B }), {
      version: '1.2.3',
      arm64: {
        file: 'Offlane-1.2.3-mac-arm64.zip',
        url: `${REPO}/releases/download/v1.2.3/Offlane-1.2.3-mac-arm64.zip`,
        sha256: A,
      },
      dmg: {
        file: 'Offlane-1.2.3-mac-arm64.dmg',
        url: `${REPO}/releases/download/v1.2.3/Offlane-1.2.3-mac-arm64.dmg`,
        sha256: B,
      },
    });
  });

  test('the zip keeps the place and shape the install script and the tap read', () => {
    // Both read `version` and `arm64.file`, `arm64.url` and `arm64.sha256`
    // by name; the disk image must never take the zip's place there.
    const latest = latestJson('1.2.3', REPO, { zip: A, dmg: B });
    assert.deepEqual(Object.keys(latest), ['version', 'arm64', 'dmg']);
    assert.ok(latest.arm64.file.endsWith('.zip'));
    assert.equal(latest.arm64.sha256, A);
  });

  test('a SHA-256 that isn’t one is refused', () => {
    assert.throws(() => latestJson('1.2.3', REPO, { zip: 'A', dmg: B }));
    assert.throws(() => latestJson('1.2.3', REPO, { zip: A, dmg: 'B' }));
    assert.throws(() => shaOfFile('not a sum  file.zip'));
    assert.equal(shaOfFile(`${A.toUpperCase()}  x.zip\n`), A);
  });
});

describe('writing the release files', () => {
  test('copies, checksums that shasum reads, and latest.json', () => {
    const dir = releaseFolder('2.0.0');
    const written = writeReleaseFiles('v2.0.0', dir, REPO);
    assert.deepEqual(written, [
      'Offlane-mac-arm64.zip',
      'Offlane-mac-arm64.zip.sha256',
      'Offlane-mac-arm64.dmg',
      'Offlane-mac-arm64.dmg.sha256',
      'latest.json',
    ]);
    assert.equal(readdirSync(dir).length, 9);
    const sums: Record<string, string> = {};
    for (const kind of ['zip', 'dmg']) {
      const name = `Offlane-mac-arm64.${kind}`;
      const copy = readFileSync(path.join(dir, name));
      assert.equal(copy.toString(), `${kind} for arm64`);
      sums[kind] = sha(copy);
      assert.equal(
        readFileSync(path.join(dir, `${name}.sha256`), 'utf8'),
        `${sums[kind]}  ${name}\n`,
      );
    }
    const latest = JSON.parse(
      readFileSync(path.join(dir, 'latest.json'), 'utf8'),
    );
    assert.deepEqual(Object.keys(latest), ['version', 'arm64', 'dmg']);
    assert.equal(latest.version, '2.0.0');
    assert.equal(latest.arm64.file, 'Offlane-2.0.0-mac-arm64.zip');
    assert.equal(latest.arm64.sha256, sums.zip);
    assert.equal(latest.dmg.file, 'Offlane-2.0.0-mac-arm64.dmg');
    assert.equal(
      latest.dmg.url,
      `${REPO}/releases/download/v2.0.0/Offlane-2.0.0-mac-arm64.dmg`,
    );
    assert.equal(latest.dmg.sha256, sums.dmg);
  });

  test('a disk image that doesn’t match its .sha256 stops it, writing nothing', () => {
    const dir = releaseFolder('2.0.0');
    writeFileSync(path.join(dir, 'Offlane-2.0.0-mac-arm64.dmg'), 'changed');
    assert.throws(
      () => writeReleaseFiles('v2.0.0', dir, REPO),
      /Offlane-2\.0\.0-mac-arm64\.dmg doesn't match its \.sha256/,
    );
    assert.equal(readdirSync(dir).length, 4);
  });

  test('a release without its disk image stops it, writing nothing', () => {
    const dir = releaseFolder('2.0.0', ['zip']);
    assert.throws(() => writeReleaseFiles('v2.0.0', dir, REPO), /ENOENT/);
    assert.equal(readdirSync(dir).length, 2);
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
