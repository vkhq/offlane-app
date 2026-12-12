// SPDX-License-Identifier: GPL-3.0-or-later
// Moving the Homebrew cask to a new release: its version and its one
// checksum, the arm64 build's, change and nothing else does; a cask already
// there, or at a newer release, is left alone; anything unexpected stops it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  bumpCask,
  bumpOfLatest,
  compareVersions,
} from '../../../scripts/ci/bump-cask.mjs';

const ZERO = '0'.repeat(64);
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

const cask = (version = '1.0.0', arm = ZERO) => `cask "offlane" do
  version "${version}"
  sha256 "${arm}"

  url "https://github.com/vkhq/offlane-app/releases/download/v#{version}/Offlane-#{version}-mac-arm64.zip"
  name "Offlane"

  depends_on arch: :arm64
end
`;

/** The cask as it was while there was an Intel build too. */
const twoChecksums = `cask "offlane" do
  arch arm: "arm64", intel: "x64"

  version "1.0.0"
  sha256 arm:   "${ZERO}",
         intel: "${ZERO}"

  url "https://github.com/vkhq/offlane-app/releases/download/v#{version}/Offlane-#{version}-mac-#{arch}.zip"
  name "Offlane"
end
`;

describe('bumping the cask', () => {
  test('sets the version and the checksum, keeping the layout', () => {
    const result = bumpCask(cask(), { version: '1.2.0', arm64: A });
    assert.equal(result.kind, 'changed');
    assert.ok(result.kind === 'changed');
    assert.equal(result.text, cask('1.2.0', A));
    assert.equal(result.from, '1.0.0');
  });

  test('a new checksum for the same version still changes it', () => {
    const result = bumpCask(cask('1.2.0', A), { version: '1.2.0', arm64: B });
    assert.ok(result.kind === 'changed');
    assert.equal(result.text, cask('1.2.0', B));
  });

  test('a cask already at the release is left alone', () => {
    assert.deepEqual(
      bumpCask(cask('1.2.0', A), { version: '1.2.0', arm64: A }),
      { kind: 'same' },
    );
  });

  test('a cask at a newer release is never moved back', () => {
    assert.deepEqual(bumpCask(cask('1.10.0'), { version: '1.9.3', arm64: A }), {
      kind: 'newer',
      current: '1.10.0',
    });
  });

  test('versions compare by number, not by text', () => {
    assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
    assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
    assert.equal(compareVersions('0.9.0', '1.0.0'), -1);
  });

  test('a pre-release, an odd version or a bad checksum is refused', () => {
    for (const version of ['1.0.0-rc.1', '1.0', '1.0.0"\nsystem "x', '']) {
      assert.throws(
        () => bumpCask(cask(), { version, arm64: A }),
        /isn't a release version/,
        version,
      );
    }
    assert.throws(
      () => bumpCask(cask(), { version: '1.2.0', arm64: 'A' }),
      /SHA-256/,
    );
  });

  test('a cask without exactly one version and checksum is refused', () => {
    const twice = cask().replace(
      'name "Offlane"',
      'version "9.9.9"\n  name "Offlane"',
    );
    assert.throws(
      () => bumpCask(twice, { version: '1.2.0', arm64: A }),
      /exactly one `version` line; it has 2/,
    );
    const noSha = cask().replace(/ {2}sha256[^\n]*\n/, '');
    assert.throws(
      () => bumpCask(noSha, { version: '1.2.0', arm64: A }),
      /exactly one `sha256 "…"` line; it has 0/,
    );
    const twoShas = cask().replace(
      'name "Offlane"',
      `sha256 "${B}"\n  name "Offlane"`,
    );
    assert.throws(
      () => bumpCask(twoShas, { version: '1.2.0', arm64: A }),
      /exactly one `sha256 "…"` line; it has 2/,
    );
  });

  test('a cask with a checksum for each of two architectures is refused', () => {
    assert.throws(
      () => bumpCask(twoChecksums, { version: '1.2.0', arm64: A }),
      /exactly one `sha256 "…"` line; it has 0/,
    );
  });
});

const entry = (version: string, arch: string, sha256: string) => ({
  file: `Offlane-${version}-mac-${arch}.zip`,
  url: `https://github.com/vkhq/offlane-app/releases/download/v${version}/Offlane-${version}-mac-${arch}.zip`,
  sha256,
});

/** A release's latest.json, as the release workflow writes it. */
const latest = (version = '1.2.0', arm = A) =>
  JSON.stringify({ version, arm64: entry(version, 'arm64', arm) });

/** One from a release that had an Intel build too. */
const latestWithX64 = (version = '1.2.0', arm = A, intel: unknown = B) =>
  JSON.stringify({
    version,
    arm64: entry(version, 'arm64', arm),
    x64: typeof intel === 'string' ? entry(version, 'x64', intel) : intel,
  });

describe('reading latest.json', () => {
  test('gives the version and the arm64 checksum', () => {
    assert.deepEqual(bumpOfLatest(latest()), { version: '1.2.0', arm64: A });
  });

  test('any x64 in it is ignored, whatever it holds', () => {
    for (const intel of [B, 'not a checksum', null, 7, { file: '../x' }]) {
      assert.deepEqual(bumpOfLatest(latestWithX64('1.2.0', A, intel)), {
        version: '1.2.0',
        arm64: A,
      });
    }
  });

  test('its disk image entry is ignored, whatever it holds', () => {
    for (const dmg of [
      entry('1.2.0', 'arm64', B),
      'x',
      null,
      { file: '../x' },
    ]) {
      const json = JSON.stringify({ ...JSON.parse(latest()), dmg });
      assert.deepEqual(bumpOfLatest(json), { version: '1.2.0', arm64: A });
    }
  });

  test('a pre-release, an odd version or a bad checksum in it is refused', () => {
    for (const version of ['1.0.0-rc.1', '1.0', '1.0.0"\nsystem "x']) {
      assert.throws(
        () => bumpCask(cask(), bumpOfLatest(latest(version))),
        /isn't a release version/,
        version,
      );
    }
    for (const sha of ['A'.repeat(64), 'a'.repeat(63), `${A}\n`, '']) {
      assert.throws(
        () => bumpCask(cask(), bumpOfLatest(latest('1.2.0', sha))),
        /SHA-256/,
      );
    }
  });

  test('one that is not a release description is refused', () => {
    const odd = [
      'not json',
      'null',
      '[]',
      '{}',
      JSON.stringify({ version: 1, arm64: {} }),
      JSON.stringify({ version: '1.2.0', arm64: { sha256: A } }),
      JSON.stringify({ version: '1.2.0', x64: entry('1.2.0', 'x64', B) }),
      latest().replace('"sha256":"a', '"sha256":["a'),
      latest().replace(
        'Offlane-1.2.0-mac-arm64.zip"',
        'Offlane-1.1.0-mac-arm64.zip"',
      ),
    ];
    for (const text of odd) {
      assert.throws(() => bumpOfLatest(text), /latest\.json/, text);
    }
  });

  test('never moves the cask back', () => {
    assert.deepEqual(bumpCask(cask('1.10.0'), bumpOfLatest(latest('1.9.3'))), {
      kind: 'newer',
      current: '1.10.0',
    });
  });
});

describe('the command', () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bump-cask-')));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const script = path.resolve('scripts/ci/bump-cask.mts');
  const file = path.join(dir, 'offlane.rb');
  writeFileSync(
    path.join(dir, 'arm.sha256'),
    `${A}  Offlane-1.2.0-mac-arm64.zip\n`,
  );
  // Plain Node, as the tap's workflow runs it: no tsx.
  const run = () =>
    execFileSync(
      process.execPath,
      [script, file, '1.2.0', path.join(dir, 'arm.sha256')],
      { encoding: 'utf8' },
    );

  const runLatest = (json: string) => {
    const file = path.join(dir, 'latest.json');
    writeFileSync(file, json);
    return execFileSync(
      process.execPath,
      [script, path.join(dir, 'offlane.rb'), '--latest-json', file],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  };

  test('writes the cask from latest.json, then has nothing to do', () => {
    writeFileSync(file, cask());
    assert.match(runLatest(latest()), /moved from 1\.0\.0 to 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A));
    assert.match(runLatest(latest()), /already at 1\.2\.0/);
    assert.match(runLatest(latest('1.1.0')), /newer than 1\.1\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A));
  });

  test('a latest.json that also lists x64 writes the same cask', () => {
    writeFileSync(file, cask());
    assert.match(runLatest(latestWithX64()), /moved from 1\.0\.0 to 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A));
  });

  test('fails on a cask with two checksums, leaving it', () => {
    writeFileSync(file, twoChecksums);
    assert.throws(() => runLatest(latest()), /exactly one `sha256 "…"` line/);
    assert.equal(readFileSync(file, 'utf8'), twoChecksums);
  });

  test('fails on a pre-release or a wrong command line, leaving the cask', () => {
    writeFileSync(file, cask());
    assert.throws(() => runLatest(latest('1.3.0-rc.1')));
    assert.throws(() =>
      execFileSync(process.execPath, [script, file, '--latest-json'], {
        stdio: 'ignore',
      }),
    );
    // The form that took a second checksum, for an Intel build.
    assert.throws(() =>
      execFileSync(
        process.execPath,
        [script, file, '1.2.0', path.join(dir, 'arm.sha256'), 'x64.sha256'],
        { stdio: 'ignore' },
      ),
    );
    assert.equal(readFileSync(file, 'utf8'), cask());
  });

  test('the script names no checksum for an Intel build', () => {
    // The tap takes this script from each release's tag, and tells one
    // that would write a second checksum by the `intel:` it names. This
    // one must never read as that.
    assert.doesNotMatch(readFileSync(script, 'utf8'), /intel:/i);
  });

  test('writes the cask from the .sha256 file, then has nothing to do', () => {
    writeFileSync(file, cask());
    assert.match(run(), /moved from 1\.0\.0 to 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A));
    assert.match(run(), /already at 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A));
  });
});
