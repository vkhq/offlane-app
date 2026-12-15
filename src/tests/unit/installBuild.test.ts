// SPDX-License-Identifier: GPL-3.0-or-later
// The script that installs a build from the Build workflow, and the helper
// that fetches the zip alone out of the build's artifact. The artifact is a
// zip the test writes, served on this computer by a small server that acts
// as GitHub's API (a redirect) and its storage (range requests). The script
// runs with bash against fake gh, sysctl and macOS tools, which log what
// they were asked. The fake ditto unpacks nothing, so an install always
// stops at "The zip holds no Offlane.app", before Offlane would be quit:
// nothing here touches /Applications, the network or a running app.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import zlib from 'node:zlib';

import {
  fetchBuildFiles,
  findDirectory,
  readEntries,
  wantedNames,
} from '../../../scripts/fetch-build-files.mjs';

const SCRIPT = path.resolve('scripts/install-build.sh');
const ZIP = 'Offlane-1.2.3-mac-arm64.zip';
const DMG = 'Offlane-1.2.3-mac-arm64.dmg';
const TOKEN = 'fake-token';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const folder = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  roots.push(dir);
  return dir;
};

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');

type Entry = { name: string; data: Buffer; store?: boolean };

/** Writes a zip as GitHub's artifacts are: sizes in a data descriptor after
 *  each entry, and here an extra field in each local header that the list
 *  of entries doesn't have, so a reader must take its length from the
 *  local header. With zip64, sizes and offsets are in zip64 fields. */
const makeZip = (entries: Entry[], zip64 = false) => {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const packed = entry.store ? entry.data : zlib.deflateRawSync(entry.data);
    const method = entry.store ? 0 : 8;
    const crc = zlib.crc32(entry.data);
    const name = Buffer.from(entry.name);
    const localExtra = Buffer.from([0xfe, 0xca, 3, 0, 1, 2, 3]);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(45, 4);
    local.writeUInt16LE(8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(localExtra.length, 28);
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(packed.length, 8);
    descriptor.writeUInt32LE(entry.data.length, 12);
    let extra = Buffer.alloc(0);
    if (zip64) {
      extra = Buffer.alloc(28);
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(entry.data.length), 4);
      extra.writeBigUInt64LE(BigInt(packed.length), 12);
      extra.writeBigUInt64LE(BigInt(offset), 20);
    }
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(45, 4);
    head.writeUInt16LE(45, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(method, 10);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(zip64 ? 0xffffffff : packed.length, 20);
    head.writeUInt32LE(zip64 ? 0xffffffff : entry.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt16LE(extra.length, 30);
    head.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    central.push(head, name, extra);
    parts.push(local, name, localExtra, packed, descriptor);
    offset += 30 + name.length + localExtra.length + packed.length + 16;
  }
  const list = Buffer.concat(central);
  const end: Buffer[] = [];
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeBigUInt64LE(BigInt(entries.length), 24);
    record.writeBigUInt64LE(BigInt(entries.length), 32);
    record.writeBigUInt64LE(BigInt(list.length), 40);
    record.writeBigUInt64LE(BigInt(offset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(offset + list.length), 8);
    locator.writeUInt32LE(1, 16);
    end.push(record, locator);
  }
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(zip64 ? 0xffff : entries.length, 8);
  record.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  record.writeUInt32LE(zip64 ? 0xffffffff : list.length, 12);
  record.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  return Buffer.concat([...parts, list, ...end, record]);
};

type Build = { zip: Buffer; info: string; entries: Entry[] };

/** A build's artifact: a "zip" and a larger "disk image", both random so
 *  they don't shrink when packed, each with its .sha256, and
 *  build-info.json. */
const makeBuild = (signed = true): Build => {
  const zip = randomBytes(256 * 1024);
  const dmg = randomBytes(1024 * 1024);
  const info = `${JSON.stringify({
    app: { version: '1.2.3', commit: 'abcdef1234567' },
    core: { version: '2.0.0' },
    nativeLauncher: { version: '0.9.2' },
    arch: 'arm64',
    signed,
  })}\n`;
  return {
    zip,
    info,
    entries: [
      { name: ZIP, data: zip, store: true },
      { name: `${ZIP}.sha256`, data: Buffer.from(`${sha(zip)}  ${ZIP}\n`) },
      { name: DMG, data: dmg },
      { name: `${DMG}.sha256`, data: Buffer.from(`${sha(dmg)}  ${DMG}\n`) },
      { name: 'build-info.json', data: Buffer.from(info) },
    ],
  };
};

/** GitHub's API and its storage, for one artifact (id 7), whichever
 *  repository is asked for. */
type Fake = {
  api: string;
  artifact: Buffer;
  /** Ignore Range headers and send the whole file, as some storage does. */
  ignoreRanges: boolean;
  served: number;
  apiTokens: (string | undefined)[];
  storageTokens: (string | undefined)[];
};

const serve = async (
  artifact: Buffer,
): Promise<{ fake: Fake; server: Server }> => {
  const fake: Fake = {
    api: '',
    artifact,
    ignoreRanges: false,
    served: 0,
    apiTokens: [],
    storageTokens: [],
  };
  const server = createServer((req, res) => {
    if (
      /^\/repos\/[^/]+\/[^/]+\/actions\/artifacts\/7\/zip$/.test(req.url ?? '')
    ) {
      fake.apiTokens.push(req.headers.authorization);
      res.writeHead(302, {
        Location: `${fake.api}/storage/artifact.zip?sig=1`,
      });
      res.end();
      return;
    }
    if (req.url?.startsWith('/storage/artifact.zip')) {
      fake.storageTokens.push(req.headers.authorization);
      const range = /^bytes=([0-9]+)-([0-9]+)$/.exec(req.headers.range ?? '');
      if (fake.ignoreRanges || !range) {
        fake.served += fake.artifact.length;
        res.writeHead(200, { 'Content-Length': fake.artifact.length });
        res.end(fake.artifact);
        return;
      }
      const from = Number(range[1]);
      const to = Math.min(Number(range[2]), fake.artifact.length - 1);
      const part = fake.artifact.subarray(from, to + 1);
      fake.served += part.length;
      res.writeHead(206, {
        'Content-Range': `bytes ${from}-${to}/${fake.artifact.length}`,
        'Content-Length': part.length,
      });
      res.end(part);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { fake, server };
};

const servers: Server[] = [];
after(() => {
  for (const server of servers) server.close();
});

const fakeServer = async (artifact: Buffer) => {
  const { fake, server } = await serve(artifact);
  servers.push(server);
  return fake;
};

const fetchInto = (fake: Fake, into: string) =>
  fetchBuildFiles({
    api: fake.api,
    repo: 'o/r',
    artifact: '7',
    token: TOKEN,
    folder: into,
  });

describe('fetching the zip alone out of an artifact', () => {
  test('fetches the zip, its .sha256 and build-info.json, and not the disk image', async () => {
    const build = makeBuild();
    const artifact = makeZip(build.entries);
    const fake = await fakeServer(artifact);
    const into = folder('fetch-build-');
    const names = await fetchInto(fake, into);
    assert.deepEqual(names, [ZIP, `${ZIP}.sha256`, 'build-info.json']);
    assert.deepEqual(readdirSync(into).sort(), [...names].sort());
    assert.deepEqual(readFileSync(path.join(into, ZIP)), build.zip);
    assert.equal(
      readFileSync(path.join(into, 'build-info.json'), 'utf8'),
      build.info,
    );
    // The disk image is most of the artifact, and none of it was sent: only
    // the zip, the small files and the 64 KiB at the end, read for the list
    // of entries.
    assert.ok(
      fake.served < build.zip.length + 80 * 1024,
      `${fake.served} bytes`,
    );
    // The token went to the API only, never to the storage.
    assert.ok(fake.apiTokens.every((t) => t === `Bearer ${TOKEN}`));
    assert.ok(fake.storageTokens.every((t) => t === undefined));
  });

  test('reads a zip64 artifact', async () => {
    const build = makeBuild();
    const fake = await fakeServer(makeZip(build.entries, true));
    const into = folder('fetch-build-');
    await fetchInto(fake, into);
    assert.deepEqual(readFileSync(path.join(into, ZIP)), build.zip);
  });

  test('gives up on storage that ignores ranges', async () => {
    const fake = await fakeServer(makeZip(makeBuild().entries));
    fake.ignoreRanges = true;
    await assert.rejects(
      fetchInto(fake, folder('fetch-build-')),
      /answered 200/,
    );
  });

  test('gives up on an entry whose bytes are not what the list says', async () => {
    const build = makeBuild();
    const artifact = makeZip(build.entries);
    // A byte of the stored zip, which comes first after its local header.
    artifact[30 + ZIP.length + 7 + 100] ^= 0xff;
    const fake = await fakeServer(artifact);
    await assert.rejects(
      fetchInto(fake, folder('fetch-build-')),
      /didn't come whole/,
    );
  });

  test('writes over nothing already in the folder', async () => {
    const fake = await fakeServer(makeZip(makeBuild().entries));
    const into = folder('fetch-build-');
    writeFileSync(path.join(into, ZIP), 'mine');
    await assert.rejects(fetchInto(fake, into), /EEXIST/);
    assert.equal(readFileSync(path.join(into, ZIP), 'utf8'), 'mine');
  });

  test('follows a redirect to HTTPS storage only', async () => {
    const fetchImpl = (async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://storage.example/a.zip' },
      })) as typeof fetch;
    await assert.rejects(
      fetchBuildFiles({
        api: 'https://api.example',
        repo: 'o/r',
        artifact: '7',
        token: TOKEN,
        folder: folder('fetch-build-'),
        fetchImpl,
      }),
      /served over http:/,
    );
  });

  test('takes only a repository name and an artifact id', async () => {
    const options = {
      api: 'https://api.example',
      token: TOKEN,
      folder: '/nowhere',
    };
    await assert.rejects(
      fetchBuildFiles({ ...options, repo: '../o/r', artifact: '7' }),
      /isn't a repository name/,
    );
    await assert.rejects(
      fetchBuildFiles({ ...options, repo: 'o/r', artifact: '7?x' }),
      /isn't an artifact id/,
    );
  });

  test('wants exactly one Offlane zip, with its .sha256 and build-info.json', () => {
    const all = [ZIP, `${ZIP}.sha256`, 'build-info.json', DMG];
    assert.deepEqual(wantedNames(all), [
      ZIP,
      `${ZIP}.sha256`,
      'build-info.json',
    ]);
    assert.throws(
      () => wantedNames([`${ZIP}.sha256`, 'build-info.json']),
      /0 Offlane zips/,
    );
    assert.throws(
      () => wantedNames([...all, 'Offlane-9-mac-arm64.zip']),
      /2 Offlane zips/,
    );
    assert.throws(() => wantedNames([ZIP, 'build-info.json']), /no .*\.sha256/);
    assert.throws(
      () => wantedNames([ZIP, `${ZIP}.sha256`]),
      /no build-info\.json/,
    );
    // A name that is a path is never wanted.
    assert.throws(() => wantedNames(['Offlane-1/../x.zip']), /0 Offlane zips/);
  });

  test('finds no list of entries in bytes that are not a zip', () => {
    assert.throws(() => findDirectory(Buffer.alloc(100)), /wasn't found/);
    assert.deepEqual(readEntries(Buffer.from('not a list of entries')), []);
  });
});

/** The fake tools the script calls. Each logs its name and arguments. */
const FAKES: Record<string, string> = {
  sysctl: `echo "\${FAKE_ARM64-1}"`,
  // gh's answers for this test: a run's artifact (its id, or its name for
  // the search for the newest run), the newest run, a token, and the whole
  // artifact unpacked into a folder.
  gh: `case "$1 $2" in
  "api "*) [ -n "\${FAKE_NO_ARTIFACT:-}" ] && exit 0
    case "$*" in *'| .id'*) echo 7 ;; *) echo offlane-mac-arm64 ;; esac ;;
  "run list") echo 42 ;;
  "auth token") echo ${TOKEN} ;;
  "run download") shift 2; dir=
    while [ $# -gt 0 ]; do case "$1" in --dir) dir=$2; shift 2 ;; *) shift ;; esac; done
    mkdir -p "$dir" && cp "$FAKE_WHOLE"/* "$dir/" ;;
  *) exit 1 ;;
esac`,
  // Unpacks nothing, so an install stops before Offlane is quit.
  ditto: ':',
  osascript: ':',
  pkill: 'exit 1',
  pgrep: 'exit 1',
  open: ':',
};

type Setup = { bin: string; tmp: string; state: string; root: string };

const setup = (): Setup => {
  const root = folder('install-build-');
  const s = {
    root,
    bin: path.join(root, 'bin'),
    tmp: path.join(root, 'tmp'),
    state: path.join(root, 'state'),
  };
  for (const dir of [s.bin, s.tmp, s.state]) mkdirSync(dir);
  for (const [name, body] of Object.entries(FAKES)) {
    writeFileSync(
      path.join(s.bin, name),
      `#!/bin/sh\nprintf '%s' ${name} >> "$FAKE_STATE/calls"; for a in "$@"; do printf ' [%s]' "$a" >> "$FAKE_STATE/calls"; done; echo >> "$FAKE_STATE/calls"\n${body}\n`,
      { mode: 0o755 },
    );
  }
  return s;
};

type Run = { status: number; out: string; calls: string[] };

const runScript = (
  s: Setup,
  fake: Fake | null,
  args: string[],
  env: Record<string, string> = {},
): Promise<Run> => {
  rmSync(path.join(s.state, 'calls'), { force: true });
  return new Promise((resolve) => {
    execFile(
      'bash',
      [SCRIPT, ...args],
      {
        cwd: s.root,
        env: {
          PATH: `${s.bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
          HOME: s.root,
          TMPDIR: s.tmp,
          FAKE_STATE: s.state,
          FAKE_WHOLE: path.join(s.root, 'whole'),
          OFFLANE_BUILD_API: fake?.api ?? 'http://127.0.0.1:9',
          ...env,
        },
      },
      (error, stdout, stderr) => {
        const log = path.join(s.state, 'calls');
        resolve({
          status: error ? Number(error.code) : 0,
          out: `${stdout}${stderr}`,
          calls: existsSync(log)
            ? readFileSync(log, 'utf8').split('\n').filter(Boolean)
            : [],
        });
      },
    );
  });
};

/** True when the script went as far as unpacking the zip to install it. */
const unpacked = (r: Run) => r.calls.some((c) => c.startsWith('ditto'));
const downloaded = (r: Run) =>
  r.calls.some((c) => c.startsWith('gh [api]') || c.startsWith('gh [run]'));

/** Puts the build's files, unpacked, where the fake gh run download finds
 *  them. */
const publishWhole = (s: Setup, build: Build) => {
  const whole = path.join(s.root, 'whole');
  mkdirSync(whole, { recursive: true });
  for (const entry of build.entries)
    writeFileSync(path.join(whole, entry.name), entry.data);
};

describe('scripts/install-build.sh', () => {
  let signed: Build;
  let unsigned: Build;
  let signedFake: Fake;
  let unsignedFake: Fake;
  before(async () => {
    signed = makeBuild(true);
    unsigned = makeBuild(false);
    signedFake = await fakeServer(makeZip(signed.entries));
    unsignedFake = await fakeServer(makeZip(unsigned.entries));
  });

  const DOWNLOADED = [
    ZIP,
    `${ZIP}.sha256`,
    'build-info.json',
    'download.sha256',
  ].sort();

  test('--download fetches the build into a new folder and installs nothing', async () => {
    const s = setup();
    const into = path.join(s.root, 'Next Build');
    const r = await runScript(s, signedFake, ['--download', into]);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(readdirSync(into).sort(), DOWNLOADED);
    assert.deepEqual(readFileSync(path.join(into, ZIP)), signed.zip);
    assert.match(r.out, /SHA-256 checked/);
    assert.match(
      r.out,
      /App 1\.2\.3 \(abcdef1\), core 2\.0\.0, native launcher 0\.9\.2, signed/,
    );
    assert.match(r.out, /--from .*Next\\ Build/);
    assert.ok(
      !unpacked(r) && !r.calls.some((c) => /^(osascript|pkill|open)/.test(c)),
    );
    assert.ok(
      !r.calls.some((c) => c.startsWith('gh [run] [download]')),
      r.calls.join('\n'),
    );
    // Nothing is left in the temporary folder.
    assert.deepEqual(readdirSync(s.tmp), []);
  });

  test('--download fetches the whole artifact when the zip alone cannot be', async () => {
    const s = setup();
    publishWhole(s, signed);
    const fake = await fakeServer(makeZip(signed.entries));
    fake.ignoreRanges = true;
    const into = path.join(s.root, 'next');
    const r = await runScript(s, fake, ['--download', into]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /Downloading the whole artifact instead/);
    // Only what installing needs is kept: no disk image.
    assert.deepEqual(readdirSync(into).sort(), DOWNLOADED);
  });

  test('--download into an empty folder that exists', async () => {
    const s = setup();
    const into = path.join(s.root, 'empty');
    mkdirSync(into);
    const r = await runScript(s, signedFake, ['--download', into]);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(readdirSync(into).sort(), DOWNLOADED);
  });

  test('--from installs a downloaded build, checked again, with no download', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    assert.equal(
      (await runScript(s, signedFake, ['--download', into])).status,
      0,
    );
    const r = await runScript(s, null, ['--from', into]);
    // The fake ditto unpacks nothing, so it stops there, before quitting.
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /SHA-256 checked/);
    assert.match(r.out, /The zip holds no Offlane\.app/);
    assert.ok(unpacked(r));
    assert.ok(!downloaded(r), r.calls.join('\n'));
    assert.ok(!r.calls.some((c) => /^(osascript|pkill|open)/.test(c)));
    // The folder is as it was.
    assert.deepEqual(readdirSync(into).sort(), DOWNLOADED);
  });

  test('--from gets past its first message in locales that read the ellipsis as letters', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    assert.equal(
      (await runScript(s, signedFake, ['--download', into])).status,
      0,
    );
    // The Mac's bash reads the bytes of "…" as letters in these, so a name
    // written right before it runs on into them. Where a locale isn't
    // installed the shell falls back to plain bytes, and the next test
    // still holds.
    for (const locale of ['en_US.UTF-8', 'en_US.ISO8859-1']) {
      const r = await runScript(s, null, ['--from', into], {
        LANG: locale,
        LC_ALL: locale,
      });
      assert.doesNotMatch(r.out, /unbound variable/, locale);
      assert.match(r.out, /Installing the build in .*next…/, locale);
      // The fake ditto unpacks nothing, so it stops there, before quitting.
      assert.match(r.out, /The zip holds no Offlane\.app/, locale);
    }
  });

  test('writes no name right before a character that is not ASCII', () => {
    // Such a character is part of the name in some locales, and set -u
    // stops on it: the name goes in braces instead.
    const text = readFileSync(SCRIPT, 'utf8');
    assert.deepEqual(
      text.match(/\$[A-Za-z_][A-Za-z0-9_]*[^\p{ASCII}]/gu),
      null,
    );
  });

  test('--from an unsigned build needs --unsigned', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    const got = await runScript(s, unsignedFake, ['--download', into]);
    assert.equal(got.status, 0, got.out);
    assert.match(got.out, /--from .* --unsigned/);
    let r = await runScript(s, null, ['--from', into]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /isn't signed/);
    assert.ok(!unpacked(r));
    r = await runScript(s, null, ['--from', into, '--unsigned']);
    assert.match(r.out, /The zip holds no Offlane\.app/);
  });

  test('--from refuses a folder whose zip has changed', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    assert.equal(
      (await runScript(s, signedFake, ['--download', into])).status,
      0,
    );
    const zip = readFileSync(path.join(into, ZIP));
    zip[0] ^= 0xff;
    writeFileSync(path.join(into, ZIP), zip);
    const r = await runScript(s, null, ['--from', into, '--unsigned']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /doesn't match its SHA-256/);
    assert.ok(!unpacked(r));
  });

  test('--from refuses a folder whose other files have changed', async () => {
    for (const changed of ['build-info.json', `${ZIP}.sha256`]) {
      const s = setup();
      const into = path.join(s.root, 'next');
      assert.equal(
        (await runScript(s, signedFake, ['--download', into])).status,
        0,
      );
      if (changed === 'build-info.json') {
        writeFileSync(
          path.join(into, changed),
          signed.info.replace('"signed":true', '"signed":false'),
        );
      } else {
        // A new zip with a .sha256 to match, which the folder's record of
        // its files still catches.
        writeFileSync(path.join(into, ZIP), 'another zip');
        writeFileSync(
          path.join(into, changed),
          `${sha('another zip')}  ${ZIP}\n`,
        );
      }
      const r = await runScript(s, null, ['--from', into, '--unsigned']);
      assert.equal(r.status, 1, r.out);
      assert.match(
        r.out,
        new RegExp(`${changed.replace(/\./g, '\\.')} in .* has changed`),
      );
      assert.ok(!unpacked(r));
    }
  });

  test('--from refuses a missing folder, or one not made by --download', async () => {
    const s = setup();
    let r = await runScript(s, null, ['--from', path.join(s.root, 'nowhere')]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /There is no folder/);
    const other = path.join(s.root, 'other');
    mkdirSync(other);
    writeFileSync(path.join(other, ZIP), signed.zip);
    r = await runScript(s, null, ['--from', other]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /doesn't hold a build downloaded with --download/);
    assert.ok(!unpacked(r) && !downloaded(r));
  });

  test('--from refuses a folder that has lost its zip or holds two', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    assert.equal(
      (await runScript(s, signedFake, ['--download', into])).status,
      0,
    );
    writeFileSync(path.join(into, 'Offlane-9.9.9-mac-arm64.zip'), 'x');
    let r = await runScript(s, null, ['--from', into]);
    assert.match(r.out, /doesn't hold one Offlane zip/);
    rmSync(path.join(into, 'Offlane-9.9.9-mac-arm64.zip'));
    rmSync(path.join(into, ZIP));
    r = await runScript(s, null, ['--from', into]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /doesn't hold one Offlane zip/);
    assert.ok(!unpacked(r));
  });

  test('--download refuses a folder that holds something, or cannot be made', async () => {
    const s = setup();
    const full = path.join(s.root, 'full');
    mkdirSync(full);
    writeFileSync(path.join(full, '.hidden'), 'x');
    let r = await runScript(s, signedFake, ['--download', full]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /isn't empty/);
    assert.ok(!downloaded(r));
    r = await runScript(s, signedFake, [
      '--download',
      path.join(s.root, 'no', 'such'),
    ]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /Couldn't make the folder/);
    assert.ok(!downloaded(r));
    writeFileSync(path.join(s.root, 'a-file'), 'x');
    r = await runScript(s, signedFake, [
      '--download',
      path.join(s.root, 'a-file'),
    ]);
    assert.match(r.out, /isn't a folder/);
  });

  test('a run without the artifact stops the download', async () => {
    const s = setup();
    const into = path.join(s.root, 'next');
    const r = await runScript(
      s,
      signedFake,
      ['--download', into, '--run', '5'],
      {
        FAKE_NO_ARTIFACT: '1',
      },
    );
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /Run 5 has no offlane-mac-arm64 artifact/);
    assert.deepEqual(readdirSync(into), []);
  });

  test('wrong uses of the options stop before anything is done', async () => {
    const s = setup();
    const cases: [string[], RegExp][] = [
      [['--download', 'a', '--from', 'b'], /not both/],
      [['--from', 'b', '--run', '5'], /give one or the other/],
      [['--download', 'a', '--unsigned'], /--unsigned is for installing/],
      [['--download'], /--download needs a folder/],
      [['--from', ''], /--from needs a folder/],
      [['--download', '--from', 'b'], /--download needs a folder/],
      [['--run'], /--run needs a run's id/],
      [['--run', '5;x'], /--run needs a run's id/],
      [['--fast'], /Unknown option: --fast/],
    ];
    for (const [args, message] of cases) {
      const r = await runScript(s, signedFake, args);
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.out}`);
      assert.match(r.out, message);
      assert.deepEqual(r.calls, [], args.join(' '));
    }
    assert.deepEqual(readdirSync(s.root).sort(), ['bin', 'state', 'tmp']);
  });

  test('without either option it downloads and installs, as before', async () => {
    const s = setup();
    const r = await runScript(s, signedFake, []);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /Downloading offlane-mac-arm64 from run 42/);
    assert.match(r.out, /SHA-256 checked/);
    assert.match(r.out, /The zip holds no Offlane\.app/);
    assert.ok(unpacked(r));
    assert.deepEqual(readdirSync(s.tmp), []);
  });

  test('needs Apple silicon', async () => {
    const s = setup();
    const r = await runScript(
      s,
      signedFake,
      ['--download', path.join(s.root, 'x')],
      {
        FAKE_ARM64: '0',
      },
    );
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /needs a Mac with Apple silicon/);
    assert.ok(!existsSync(path.join(s.root, 'x')));
  });
});
