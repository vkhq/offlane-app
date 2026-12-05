// SPDX-License-Identifier: GPL-3.0-or-later
// Moving the Homebrew cask to a new release: its version and both
// checksums change and nothing else does; a cask already there, or at a
// newer release, is left alone; anything unexpected stops it.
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

const cask = (version = '1.0.0', arm = ZERO, intel = ZERO) => `cask "offlane" do
  arch arm: "arm64", intel: "x64"

  version "${version}"
  sha256 arm:   "${arm}",
         intel: "${intel}"

  url "https://github.com/vkhq/offlane-app/releases/download/v#{version}/Offlane-#{version}-mac-#{arch}.zip"
  name "Offlane"
end
`;

describe('bumping the cask', () => {
  test('sets the version and both checksums, keeping the layout', () => {
    const result = bumpCask(cask(), { version: '1.2.0', arm64: A, x64: B });
    assert.equal(result.kind, 'changed');
    assert.ok(result.kind === 'changed');
    assert.equal(result.text, cask('1.2.0', A, B));
    assert.equal(result.from, '1.0.0');
  });

  test('new checksums for the same version still change it', () => {
    const result = bumpCask(cask('1.2.0', A, B), {
      version: '1.2.0',
      arm64: B,
      x64: A,
    });
    assert.ok(result.kind === 'changed');
    assert.equal(result.text, cask('1.2.0', B, A));
  });

  test('a cask already at the release is left alone', () => {
    assert.deepEqual(
      bumpCask(cask('1.2.0', A, B), { version: '1.2.0', arm64: A, x64: B }),
      { kind: 'same' },
    );
  });

  test('a cask at a newer release is never moved back', () => {
    assert.deepEqual(
      bumpCask(cask('1.10.0'), { version: '1.9.3', arm64: A, x64: B }),
      { kind: 'newer', current: '1.10.0' },
    );
  });

  test('versions compare by number, not by text', () => {
    assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
    assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
    assert.equal(compareVersions('0.9.0', '1.0.0'), -1);
  });

  test('a pre-release, an odd version or a bad checksum is refused', () => {
    for (const version of ['1.0.0-rc.1', '1.0', '1.0.0"\nsystem "x', '']) {
      assert.throws(
        () => bumpCask(cask(), { version, arm64: A, x64: B }),
        /isn't a release version/,
        version,
      );
    }
    assert.throws(
      () => bumpCask(cask(), { version: '1.2.0', arm64: 'A', x64: B }),
      /SHA-256/,
    );
  });

  test('a cask without exactly one version and checksum block is refused', () => {
    const twice = cask().replace(
      'name "Offlane"',
      'version "9.9.9"\n  name "Offlane"',
    );
    assert.throws(
      () => bumpCask(twice, { version: '1.2.0', arm64: A, x64: B }),
      /exactly one `version` line; it has 2/,
    );
    const noSha = cask().replace(/ {2}sha256[^\n]*\n[^\n]*\n/, '');
    assert.throws(
      () => bumpCask(noSha, { version: '1.2.0', arm64: A, x64: B }),
      /exactly one `sha256/,
    );
  });
});

/** A release's latest.json, as the release workflow writes it. */
const latest = (version = '1.2.0', arm = A, intel = B) =>
  JSON.stringify({
    version,
    arm64: {
      file: `Offlane-${version}-mac-arm64.zip`,
      url: `https://github.com/vkhq/offlane-app/releases/download/v${version}/Offlane-${version}-mac-arm64.zip`,
      sha256: arm,
    },
    x64: {
      file: `Offlane-${version}-mac-x64.zip`,
      url: `https://github.com/vkhq/offlane-app/releases/download/v${version}/Offlane-${version}-mac-x64.zip`,
      sha256: intel,
    },
  });

describe('reading latest.json', () => {
  test('gives the version and both checksums', () => {
    assert.deepEqual(bumpOfLatest(latest()), {
      version: '1.2.0',
      arm64: A,
      x64: B,
    });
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
      JSON.stringify({ version: 1, arm64: {}, x64: {} }),
      JSON.stringify({ version: '1.2.0', arm64: { sha256: A } }),
      latest().replace('"sha256":"b', '"sha256":["b'),
      latest().replace(
        'Offlane-1.2.0-mac-x64.zip"',
        'Offlane-1.1.0-mac-x64.zip"',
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
  writeFileSync(
    path.join(dir, 'x64.sha256'),
    `${B}  Offlane-1.2.0-mac-x64.zip\n`,
  );
  // Plain Node, as the tap's workflow runs it: no tsx.
  const run = () =>
    execFileSync(
      process.execPath,
      [
        script,
        file,
        '1.2.0',
        path.join(dir, 'arm.sha256'),
        path.join(dir, 'x64.sha256'),
      ],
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
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A, B));
    assert.match(runLatest(latest()), /already at 1\.2\.0/);
    assert.match(runLatest(latest('1.1.0')), /newer than 1\.1\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A, B));
  });

  test('fails on a pre-release or a wrong command line, leaving the cask', () => {
    writeFileSync(file, cask());
    assert.throws(() => runLatest(latest('1.3.0-rc.1')));
    assert.throws(() =>
      execFileSync(process.execPath, [script, file, '--latest-json'], {
        stdio: 'ignore',
      }),
    );
    assert.equal(readFileSync(file, 'utf8'), cask());
  });

  test('writes the cask from the .sha256 files, then has nothing to do', () => {
    writeFileSync(file, cask());
    assert.match(run(), /moved from 1\.0\.0 to 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A, B));
    assert.match(run(), /already at 1\.2\.0/);
    assert.equal(readFileSync(file, 'utf8'), cask('1.2.0', A, B));
  });
});
