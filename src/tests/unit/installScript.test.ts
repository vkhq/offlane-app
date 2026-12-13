// SPDX-License-Identifier: GPL-3.0-or-later
// The install script, run with sh against fake macOS tools: uname, sw_vers,
// sysctl, curl, ditto, codesign, spctl, plutil, osascript, launchctl, pkill,
// pgrep, open, id and sudo are small scripts on a PATH of their own, which
// log what they were asked and serve releases from a temporary folder. The
// "zips" are tar files the fake ditto unpacks, holding an Info.plist written
// as JSON, which the fake plutil reads. Nothing here touches the real
// /Applications, the network or a running app.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const SCRIPT = path.resolve('scripts/install.sh');
const SH = '/bin/sh';
const MIB = 1024 * 1024;
const REAL_MV = '/bin/mv';
const asRoot = process.getuid?.() === 0;

const roots: string[] = [];
after(() => {
  for (const root of roots) {
    // A folder a test made read-only must be writable again to be removed.
    spawnSync('chmod', ['-R', 'u+w', root]);
    rmSync(root, { recursive: true, force: true });
  }
});

/** Finds the running processes that pkill or pgrep's arguments match,
 *  writes them to $FAKE_STATE/matched, and fails when there are none. */
const MATCH = `how=; pattern=
for a in "$@"; do
  case "$a" in -x) how=x ;; -f) how=f ;; -*) ;; *) pattern=$a ;; esac
done
: > "$FAKE_STATE/matched"
[ -e "$FAKE_STATE/running" ] || exit 1
while IFS= read -r line; do
  if [ "$how" = f ]; then
    printf '%s\\n' "$line" | grep -q -E -- "$pattern" || continue
  elif [ "$how" = x ]; then
    [ "\${line##*/}" = "$pattern" ] || continue
  else
    continue
  fi
  printf '%s\\n' "$line" >> "$FAKE_STATE/matched"
done < "$FAKE_STATE/running"
[ -s "$FAKE_STATE/matched" ] || exit 1`;

/** The fake tools. Each logs its name and arguments, one call a line. */
const FAKES: Record<string, string> = {
  uname: `case "$1" in -s) echo "\${FAKE_OS:-Darwin}" ;; -m) echo "\${FAKE_MACHINE:-arm64}" ;; *) echo Darwin ;; esac`,
  sw_vers: `echo "\${FAKE_MACOS:-14.5}"`,
  // Whether the hardware is Apple silicon: 1 unless FAKE_ARM64 says 0, as
  // a newer Intel Mac answers, or is empty, as on one with no such value.
  sysctl: `[ "$*" = "-n hw.optional.arm64" ] || exit 1
if [ -z "\${FAKE_ARM64-1}" ]; then
  echo "sysctl: unknown oid 'hw.optional.arm64'" >&2
  exit 1
fi
echo "\${FAKE_ARM64-1}"`,
  id: `echo "\${FAKE_UID:-501}"`,
  // Like the real curl, it refuses a scheme --proto doesn't allow (exit 1)
  // and a file larger than --max-filesize (exit 63), writing nothing.
  curl: `out=; url=; proto=; max=
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out=$2; shift 2 ;;
    --proto) proto=$2; shift 2 ;;
    --max-filesize) max=$2; shift 2 ;;
    -*) shift ;;
    *) url=$1; shift ;;
  esac
done
echo "url $url proto $proto" >> "$FAKE_STATE/calls"
case ",\${proto#=}," in *",\${url%%://*},"*) ;; *) exit 1 ;; esac
case "$url" in file://*) ;; *) exit 7 ;; esac
file=\${url#file://}
[ -f "$file" ] || exit 22
if [ -n "$max" ] && [ "$(wc -c < "$file" | tr -d ' ')" -gt "$max" ]; then
  echo "curl: (63) Maximum file size exceeded" >&2
  exit 63
fi
cat "$file" > "$out"`,
  // The "zips" are tar files, so their names are listed with tar.
  zipinfo: `[ "$1" = -1 ] && tar -tf "$2"`,
  ditto: `if [ "$1" = -x ]; then mkdir -p "$4" && tar -xf "$3" -C "$4"; else cp -R "$1" "$2"; fi`,
  codesign: `[ -z "\${FAKE_CODESIGN_FAIL:-}" ]`,
  spctl: `[ -z "\${FAKE_SPCTL_FAIL:-}" ]`,
  plutil: `exec "$FAKE_NODE" "$FAKE_BIN/plutil.cjs" "$@"`,
  // Quits every Offlane that is running, unless FAKE_QUIT_IGNORED says the
  // app doesn't answer, so that pkill has to stop it.
  osascript: `[ -n "\${FAKE_QUIT_IGNORED:-}" ] || rm -f "$FAKE_STATE/running"`,
  // The core's job is loaded until it is booted out. With FAKE_JOB_BACK, the
  // app puts it back as pkill stops it.
  launchctl: `case "$1" in
  print) [ ! -f "$FAKE_STATE/job-gone" ] ;;
  bootout) : > "$FAKE_STATE/job-gone" ;;
esac`,
  // The running processes are the lines of $FAKE_STATE/running, each a
  // command line. As with the real tools, -x matches the process's name
  // exactly and -f matches the whole command line as a regular expression;
  // pkill stops only the processes that match.
  pkill: `${MATCH}
[ -z "\${FAKE_JOB_BACK:-}" ] || rm -f "$FAKE_STATE/job-gone"
[ -s "$FAKE_STATE/running" ] || exit 1
grep -v -x -F -f "$FAKE_STATE/matched" "$FAKE_STATE/running" > "$FAKE_STATE/left" || :
${REAL_MV} "$FAKE_STATE/left" "$FAKE_STATE/running"`,
  pgrep: MATCH,
  open: `:`,
  sudo: `exec "$@"`,
  // The real mv, unless FAKE_MV_FAIL names part of the path being moved.
  mv: `if [ -n "\${FAKE_MV_FAIL:-}" ]; then
  for a in "$@"; do case "$a" in *"$FAKE_MV_FAIL"*) echo "mv: refused" >&2; exit 1 ;; esac; break; done
fi
exec ${REAL_MV} "$@"`,
};

/** plutil -extract <key.path> raw -o - <file>, for JSON files only. */
const PLUTIL = `const [, , flag, keyPath, , , , file] = process.argv;
if (flag !== '-extract') process.exit(2);
let value;
try { value = JSON.parse(require('fs').readFileSync(file, 'utf8')); } catch { process.exit(1); }
for (const key of keyPath.split('.')) {
  if (value === null || typeof value !== 'object' || !(key in value)) process.exit(1);
  value = value[key];
}
if (typeof value === 'object') process.exit(1);
process.stdout.write(String(value) + '\\n');
`;

type Setup = {
  root: string;
  bin: string;
  state: string;
  server: string;
  apps: string;
  home: string;
  userApps: string;
  tmp: string;
};

const setup = (): Setup => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'install-sh-')));
  roots.push(root);
  const s: Setup = {
    root,
    bin: path.join(root, 'bin'),
    state: path.join(root, 'state'),
    server: path.join(root, 'server'),
    apps: path.join(root, 'Applications'),
    // A home folder with a space in it, as some are.
    home: path.join(root, 'Home Folder'),
    userApps: path.join(root, 'Home Folder', 'Applications'),
    tmp: path.join(root, 'tmp'),
  };
  for (const dir of [s.bin, s.state, s.server, s.apps, s.home, s.tmp]) {
    mkdirSync(dir, { recursive: true });
  }
  for (const [name, body] of Object.entries(FAKES)) {
    const logged = `#!/bin/sh\nprintf '%s' ${name} >> "$FAKE_STATE/calls"; for a in "$@"; do printf ' [%s]' "$a" >> "$FAKE_STATE/calls"; done; echo >> "$FAKE_STATE/calls"\n${body}\n`;
    writeFileSync(path.join(s.bin, name), logged, { mode: 0o755 });
  }
  writeFileSync(path.join(s.bin, 'plutil.cjs'), PLUTIL);
  return s;
};

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');

/** An app folder as a release holds it: an Info.plist (as JSON) and an
 *  executable that says which build it is. A padded app is a little over
 *  1 MiB, so its zip is too, as a real release's is: a download capped at
 *  1 MiB fails. */
const makeApp = (
  where: string,
  version: string,
  arch: string,
  id = 'app.offlane.desktop',
  padded = false,
) => {
  mkdirSync(path.join(where, 'Contents', 'MacOS'), { recursive: true });
  writeFileSync(
    path.join(where, 'Contents', 'Info.plist'),
    JSON.stringify({
      CFBundleIdentifier: id,
      CFBundleShortVersionString: version,
    }),
  );
  writeFileSync(
    path.join(where, 'Contents', 'MacOS', 'Offlane'),
    `Offlane ${version} ${arch}\n`,
  );
  if (padded) {
    mkdirSync(path.join(where, 'Contents', 'Resources'), { recursive: true });
    writeFileSync(
      path.join(where, 'Contents', 'Resources', 'padding'),
      Buffer.alloc(MIB + 4096),
    );
  }
};

type Publish = {
  latest?: boolean;
  appVersion?: string;
  appId?: string;
  json?: (latest: Record<string, unknown>) => Record<string, unknown>;
  corrupt?: string;
  /** A file beside Offlane.app in the zip. */
  stray?: boolean;
  /** Also an Intel build, which releases had before they were for Apple
   *  silicon only. */
  x64?: boolean;
};

/** Publishes a release on the fake server: the zip, its .sha256 file and
 *  latest.json, under download/v<version>/ and, for the newest,
 *  latest/download/. */
const publish = (s: Setup, version: string, options: Publish = {}) => {
  const dir = path.join(s.server, 'download', `v${version}`);
  mkdirSync(dir, { recursive: true });
  const latest: Record<string, unknown> = { version };
  for (const arch of options.x64 ? ['arm64', 'x64'] : ['arm64']) {
    const build = path.join(s.root, `build-${version}-${arch}`);
    rmSync(build, { recursive: true, force: true });
    makeApp(
      path.join(build, 'Offlane.app'),
      options.appVersion ?? version,
      arch,
      options.appId,
      true,
    );
    const file = `Offlane-${version}-mac-${arch}.zip`;
    const zip = path.join(dir, file);
    const names = ['Offlane.app'];
    if (options.stray) {
      writeFileSync(path.join(build, 'stray.txt'), 'x');
      names.push('stray.txt');
    }
    const made = spawnSync('tar', ['-cf', zip, '-C', build, ...names]);
    assert.equal(made.status, 0, made.stderr.toString());
    assert.ok(statSync(zip).size > MIB);
    const sum = sha(readFileSync(zip));
    writeFileSync(`${zip}.sha256`, `${sum}  ${file}\n`);
    if (options.corrupt === arch) writeFileSync(zip, 'not the zip');
    latest[arch] = {
      file,
      url: `file://${s.server}/download/v${version}/${file}`,
      sha256: sum,
    };
  }
  const json = options.json ? options.json(latest) : latest;
  writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(json));
  if (options.latest !== false) {
    mkdirSync(path.join(s.server, 'latest', 'download'), { recursive: true });
    writeFileSync(
      path.join(s.server, 'latest', 'download', 'latest.json'),
      JSON.stringify(json),
    );
  }
};

type Run = { status: number | null; out: string; calls: string[] };

/** Runs the script with sh against the fakes. Piped, it is fed to
 *  sh -s -- on stdin, as curl … | sh -s -- does, instead of named as a
 *  file. */
const run = (
  s: Setup,
  args: string[] = [],
  env: Record<string, string> = {},
  script = SCRIPT,
  piped = false,
): Run => {
  rmSync(path.join(s.state, 'calls'), { force: true });
  const result = spawnSync(
    SH,
    piped ? ['-s', '--', ...args] : [script, ...args],
    {
      input: piped ? readFileSync(script, 'utf8') : '',
      encoding: 'utf8',
      env: {
        PATH: `${s.bin}:/usr/bin:/bin`,
        HOME: s.home,
        TMPDIR: s.tmp,
        FAKE_STATE: s.state,
        FAKE_BIN: s.bin,
        FAKE_NODE: process.execPath,
        OFFLANE_INSTALL_RELEASES: `file://${s.server}`,
        OFFLANE_INSTALL_APPLICATIONS: s.apps,
        ...env,
      },
    },
  );
  const log = path.join(s.state, 'calls');
  return {
    status: result.status,
    out: `${result.stdout}${result.stderr}`,
    calls: existsSync(log)
      ? readFileSync(log, 'utf8').split('\n').filter(Boolean)
      : [],
  };
};

const ok = (r: Run) => assert.equal(r.status, 0, r.out);
const refused = (r: Run, message: RegExp) => {
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, message);
};

/** Which build is at a path: "Offlane <version> <arch>". */
const buildAt = (app: string) =>
  readFileSync(path.join(app, 'Contents', 'MacOS', 'Offlane'), 'utf8').trim();

/** Everything in a folder, so a test can say nothing was added or left. */
const listing = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

/** Marks processes as running, by their command lines. */
const running = (s: Setup, ...lines: string[]) =>
  writeFileSync(
    path.join(s.state, 'running'),
    lines.map((l) => `${l}\n`).join(''),
  );
const stillRunning = (s: Setup) => {
  const file = path.join(s.state, 'running');
  return existsSync(file)
    ? readFileSync(file, 'utf8').split('\n').filter(Boolean)
    : [];
};
const LAUNCHER =
  '/Applications/Offlane Launcher.app/Contents/MacOS/Offlane Launcher';

const touched = (r: Run) =>
  r.calls.filter((c) => /^(osascript|launchctl|pkill|open|sudo)\b/.test(c));

describe('which Macs it installs on', () => {
  test('Apple silicon gets the arm64 build', () => {
    const s = setup();
    publish(s, '1.2.0');
    ok(run(s, ['--no-open']));
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
  });

  test('an Intel Mac is refused before anything is downloaded', () => {
    // A newer Intel Mac answers 0; an older one has no such value.
    for (const arm64 of ['0', '']) {
      const s = setup();
      // Even a release that has an Intel build isn't installed.
      publish(s, '1.2.0', { x64: true });
      const r = run(s, ['--no-open'], {
        FAKE_MACHINE: 'x86_64',
        FAKE_ARM64: arm64,
      });
      refused(r, /Offlane needs a Mac with Apple silicon/);
      assert.ok(!r.calls.some((c) => c.startsWith('curl')), r.calls.join('\n'));
      assert.deepEqual(touched(r), []);
      assert.deepEqual(listing(s.apps), []);
      assert.deepEqual(listing(s.tmp), []);
    }
  });

  test('a Rosetta shell on Apple silicon is accepted', () => {
    const s = setup();
    publish(s, '1.2.0');
    // The shell says x86_64 there; the hardware is still Apple silicon.
    const r = run(s, ['--no-open'], { FAKE_MACHINE: 'x86_64' });
    ok(r);
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
    assert.ok(r.calls.includes('sysctl [-n] [hw.optional.arm64]'));
    assert.ok(!r.calls.includes('uname [-m]'), r.calls.join('\n'));
  });

  test('another system or an old macOS is refused', () => {
    const s = setup();
    publish(s, '1.2.0');
    refused(run(s, [], { FAKE_OS: 'Linux' }), /for macOS only/);
    refused(run(s, [], { FAKE_MACOS: '12.7.4' }), /needs macOS 13/);
    assert.deepEqual(listing(s.apps), []);
  });

  test('root is refused without --system', () => {
    const s = setup();
    publish(s, '1.2.0');
    refused(run(s, [], { FAKE_UID: '0' }), /don't run this as root/);
    refused(
      run(s, ['--uninstall', '--zap', '--system', '--yes'], { FAKE_UID: '0' }),
      /not as root/,
    );
    assert.deepEqual(listing(s.apps), []);
  });
});

describe('a fresh install', () => {
  test('goes into /Applications, fetched over HTTPS only, then opens', () => {
    const s = setup();
    publish(s, '1.2.0');
    const r = run(s);
    ok(r);
    const app = path.join(s.apps, 'Offlane.app');
    assert.equal(buildAt(app), 'Offlane 1.2.0 arm64');
    assert.deepEqual(listing(s.apps), ['Offlane.app']);
    assert.ok(r.calls.includes(`open [${app}]`), r.calls.join('\n'));
    assert.match(r.out, /installed at .*Applications\/Offlane\.app/);
    // Only the test's local folder is let through besides HTTPS.
    for (const call of r.calls.filter((c) => c.startsWith('url '))) {
      assert.match(call, /proto =https,file$/);
    }
    assert.ok(
      r.calls.some((c) => c.startsWith('curl') && c.includes('[--tlsv1.2]')),
    );
    assert.ok(
      r.calls.some((c) => c.startsWith('codesign') && c.includes('JXN3BBVV75')),
    );
    assert.ok(r.calls.some((c) => c.startsWith('spctl')));
    // The temporary folder is gone.
    assert.deepEqual(listing(s.tmp), []);
  });

  test('goes into ~/Applications when /Applications can’t be written', () => {
    const s = setup();
    publish(s, '1.2.0');
    // Root can write anywhere, so there the folder is missing instead.
    let apps = s.apps;
    if (asRoot) apps = path.join(s.root, 'missing', 'Applications');
    else chmodSync(s.apps, 0o555);
    const r = run(s, ['--no-open'], { OFFLANE_INSTALL_APPLICATIONS: apps });
    ok(r);
    assert.equal(
      buildAt(path.join(s.userApps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
    assert.deepEqual(listing(apps), []);
    assert.ok(!r.calls.some((c) => c.startsWith('sudo')));
  });

  test('--dir installs there, and --version picks that release', () => {
    const s = setup();
    publish(s, '1.1.0', { latest: false });
    publish(s, '1.2.0');
    const dir = path.join(s.root, 'Other Apps');
    ok(run(s, ['--no-open', '--dir', dir, '--version', 'v1.1.0']));
    assert.equal(buildAt(path.join(dir, 'Offlane.app')), 'Offlane 1.1.0 arm64');
    assert.deepEqual(listing(s.apps), []);
  });
});

describe('an upgrade', () => {
  test('replaces the copy in ~/Applications where it is, quitting it first', () => {
    const s = setup();
    publish(s, '1.2.0');
    makeApp(path.join(s.userApps, 'Offlane.app'), '1.1.0', 'arm64');
    running(
      s,
      path.join(s.userApps, 'Offlane.app', 'Contents', 'MacOS', 'Offlane'),
    );
    const r = run(s, ['--no-open']);
    ok(r);
    assert.equal(
      buildAt(path.join(s.userApps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
    assert.deepEqual(listing(s.userApps), ['Offlane.app']);
    assert.deepEqual(listing(s.apps), []);
    assert.ok(!existsSync(path.join(s.state, 'running')));
    assert.ok(
      r.calls.includes(
        'launchctl [bootout] [gui/501/app.offlane.desktop.core]',
      ),
      r.calls.join('\n'),
    );
    assert.ok(r.calls.some((c) => c.startsWith('osascript')));
    assert.match(
      r.out,
      /Offlane 1\.1\.0 is at .*; it will be replaced by 1\.2\.0/,
    );
  });

  test('an Offlane that ignores Quit is stopped, and only that copy', () => {
    const s = setup();
    publish(s, '1.2.0');
    makeApp(path.join(s.userApps, 'Offlane.app'), '1.1.0', 'arm64');
    const old = path.join(
      s.userApps,
      'Offlane.app',
      'Contents',
      'MacOS',
      'Offlane',
    );
    const helper = path.join(
      s.userApps,
      'Offlane.app',
      'Contents',
      'Frameworks',
      'Offlane Helper.app',
      'Contents',
      'MacOS',
      'Offlane Helper',
    );
    // Another copy, in a folder whose name the old copy's path starts with.
    const other = path.join(
      `${s.userApps} 2`,
      'Offlane.app',
      'Contents',
      'MacOS',
      'Offlane',
    );
    running(s, old, helper, LAUNCHER, other);
    const r = run(s, ['--no-open'], { FAKE_QUIT_IGNORED: '1' });
    ok(r);
    assert.deepEqual(stillRunning(s), [other]);
    assert.equal(
      buildAt(path.join(s.userApps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
  });

  test('replaces the copy in /Applications and leaves exactly one', () => {
    const s = setup();
    publish(s, '1.2.0');
    makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
    ok(run(s, ['--no-open']));
    ok(run(s, ['--no-open']));
    assert.deepEqual(listing(s.apps), ['Offlane.app']);
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
    assert.ok(!existsSync(s.userApps));
  });

  test('an Offlane.app that is a link is refused and left alone', () => {
    const s = setup();
    publish(s, '1.2.0');
    const elsewhere = path.join(s.root, 'elsewhere');
    makeApp(elsewhere, '1.0.0', 'arm64');
    symlinkSync(elsewhere, path.join(s.apps, 'Offlane.app'));
    refused(run(s, ['--no-open']), /is a link, not an app/);
    assert.ok(lstatSync(path.join(s.apps, 'Offlane.app')).isSymbolicLink());
    assert.equal(buildAt(elsewhere), 'Offlane 1.0.0 arm64');
  });

  test('a swap that fails puts the old copy back', () => {
    const s = setup();
    publish(s, '1.2.0');
    makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
    const r = run(s, ['--no-open'], { FAKE_MV_FAIL: '.Offlane.app.new-' });
    refused(r, /the old copy is back at/);
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.1.0 arm64',
    );
    assert.deepEqual(listing(s.apps), ['Offlane.app']);
    assert.deepEqual(listing(s.tmp), []);
  });
});

describe('nothing is touched when a check fails', () => {
  const failing: [string, Publish, Record<string, string>, RegExp][] = [
    ['a checksum mismatch', { corrupt: 'arm64' }, {}, /SHA-256 doesn't match/],
    [
      'a failed signature check',
      {},
      { FAKE_CODESIGN_FAIL: '1' },
      /signature didn't check out/,
    ],
    ['a failed notarization check', {}, { FAKE_SPCTL_FAIL: '1' }, /notarized/],
    [
      'a zip with files outside the app',
      { stray: true },
      {},
      /outside Offlane/,
    ],
    [
      'an app that isn’t Offlane',
      { appId: 'com.example.other' },
      {},
      /isn't Offlane/,
    ],
    [
      'an app of another version',
      { appVersion: '1.1.9' },
      {},
      /isn't version 1\.2\.0/,
    ],
  ];
  for (const [what, options, env, message] of failing) {
    test(what, () => {
      const s = setup();
      publish(s, '1.2.0', options);
      makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
      writeFileSync(path.join(s.state, 'running'), '');
      const r = run(s, [], env);
      refused(r, message);
      assert.deepEqual(listing(s.apps), ['Offlane.app']);
      assert.equal(
        buildAt(path.join(s.apps, 'Offlane.app')),
        'Offlane 1.1.0 arm64',
      );
      assert.deepEqual(touched(r), []);
      assert.ok(existsSync(path.join(s.state, 'running')), 'Offlane was quit');
      assert.deepEqual(listing(s.tmp), []);
    });
  }
});

describe('latest.json', () => {
  test('an older one that also lists x64 still works, read for arm64 only', () => {
    const s = setup();
    publish(s, '1.0.1', { x64: true });
    const r = run(s, ['--no-open']);
    ok(r);
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.0.1 arm64',
    );
    assert.ok(!r.calls.some((c) => c.includes('x64')), r.calls.join('\n'));
  });

  test('whatever its x64 entry says is ignored', () => {
    const s = setup();
    publish(s, '1.2.0', {
      json: (l) => ({ ...l, x64: { file: '../../evil.zip', url: 'x' } }),
    });
    ok(run(s, ['--no-open']));
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
  });

  test('its disk image entry is ignored, whatever it says', () => {
    // Releases list their disk image under `dmg`; the script installs only
    // from the arm64 zip.
    const s = setup();
    publish(s, '1.2.0', {
      json: (l) => ({
        ...l,
        dmg: { file: '../../evil.dmg', url: 'file:///etc/passwd', sha256: 'x' },
      }),
    });
    const r = run(s, ['--no-open']);
    ok(r);
    assert.equal(
      buildAt(path.join(s.apps, 'Offlane.app')),
      'Offlane 1.2.0 arm64',
    );
    assert.ok(!r.calls.some((c) => c.includes('.dmg')), r.calls.join('\n'));
  });

  test('one with no arm64 entry is refused', () => {
    const s = setup();
    publish(s, '1.2.0', {
      x64: true,
      json: ({ arm64: _arm64, ...rest }) => rest,
    });
    refused(run(s, ['--no-open']), /unexpected file for arm64/);
    assert.deepEqual(listing(s.apps), []);
  });

  test('a version other than the one asked for is refused', () => {
    const s = setup();
    publish(s, '1.2.0', { json: (l) => ({ ...l, version: '1.3.0' }) });
    refused(
      run(s, ['--version', '1.2.0']),
      /asked for 1\.2\.0, but the release says it is 1\.3\.0/,
    );
    assert.deepEqual(listing(s.apps), []);
  });

  test('an odd version, a path in file or another address is refused', () => {
    const cases: [
      (l: Record<string, unknown>) => Record<string, unknown>,
      RegExp,
    ][] = [
      [(l) => ({ ...l, version: '1.2.0/../../x' }), /odd version/],
      [(l) => ({ ...l, version: '1.2.0\nrm -rf /' }), /odd version/],
      [(l) => ({ ...l, version: '$(touch pwned)' }), /odd version/],
      [
        (l) => ({
          ...l,
          arm64: { ...(l.arm64 as object), file: '../../evil.zip' },
        }),
        /unexpected file/,
      ],
      [
        (l) => ({
          ...l,
          arm64: { ...(l.arm64 as object), url: 'file:///etc/passwd' },
        }),
        /unexpected address/,
      ],
      [
        (l) => ({ ...l, arm64: { ...(l.arm64 as object), sha256: 'x' } }),
        /no SHA-256/,
      ],
    ];
    for (const [json, message] of cases) {
      const s = setup();
      publish(s, '1.2.0', { json });
      const r = run(s, ['--no-open']);
      refused(r, message);
      assert.deepEqual(listing(s.apps), []);
      assert.ok(!existsSync(path.join(s.root, 'pwned')));
    }
  });

  test('one over 1 MiB is refused', () => {
    const s = setup();
    publish(s, '1.2.0', {
      json: (l) => ({ ...l, padding: 'x'.repeat(MIB) }),
    });
    refused(run(s, ['--no-open']), /couldn't download .*latest\.json/);
    assert.deepEqual(listing(s.apps), []);
  });

  test('a releases address that isn’t HTTPS is refused', () => {
    const s = setup();
    refused(
      run(s, [], { OFFLANE_INSTALL_RELEASES: 'http://example.invalid' }),
      /must start with https/,
    );
  });
});

describe('removing it', () => {
  const ZAP = [
    'Library/Application Support/Offlane',
    'Library/Caches/app.offlane.desktop',
    'Library/Caches/app.offlane.desktop.ShipIt',
    'Library/Caches/offlane-helper',
    'Library/HTTPStorages/app.offlane.desktop',
    'Library/Logs/Offlane',
    'Library/Preferences/app.offlane.desktop.plist',
    'Library/Preferences/app.offlane.launcher.plist',
    'Library/Saved Application State/app.offlane.desktop.savedState',
  ];
  const withData = (s: Setup) => {
    for (const p of ZAP) {
      const full = path.join(s.home, p);
      mkdirSync(path.dirname(full), { recursive: true });
      if (p.endsWith('.plist')) writeFileSync(full, 'x');
      else mkdirSync(full, { recursive: true });
    }
    writeFileSync(
      path.join(s.home, 'Library', 'Preferences', 'other.plist'),
      'x',
    );
    makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
    makeApp(path.join(s.userApps, 'Offlane.app'), '1.1.0', 'arm64');
  };

  test('--uninstall removes every copy and stops the core, keeping data', () => {
    const s = setup();
    withData(s);
    running(
      s,
      path.join(s.apps, 'Offlane.app', 'Contents', 'MacOS', 'Offlane'),
      path.join(s.userApps, 'Offlane.app', 'Contents', 'MacOS', 'Offlane'),
      LAUNCHER,
    );
    const r = run(s, ['--uninstall'], { FAKE_QUIT_IGNORED: '1' });
    ok(r);
    assert.deepEqual(stillRunning(s), []);
    assert.deepEqual(listing(s.apps), []);
    assert.deepEqual(listing(s.userApps), []);
    assert.ok(
      r.calls.includes(
        'launchctl [bootout] [gui/501/app.offlane.desktop.core]',
      ),
    );
    for (const p of ZAP) assert.ok(existsSync(path.join(s.home, p)), p);
    assert.ok(!r.calls.some((c) => c.startsWith('url ')), 'nothing downloaded');
  });

  test('a core’s job put back while Offlane quits is removed too', () => {
    const s = setup();
    withData(s);
    running(
      s,
      path.join(s.apps, 'Offlane.app', 'Contents', 'MacOS', 'Offlane'),
    );
    const r = run(s, ['--uninstall'], {
      FAKE_QUIT_IGNORED: '1',
      FAKE_JOB_BACK: '1',
    });
    ok(r);
    assert.deepEqual(stillRunning(s), []);
    assert.ok(existsSync(path.join(s.state, 'job-gone')), r.calls.join('\n'));
  });

  test('--uninstall --zap also deletes the data, and nothing else', () => {
    const s = setup();
    withData(s);
    const r = run(s, ['--uninstall', '--zap', '--yes']);
    ok(r);
    assert.deepEqual(listing(s.apps), []);
    for (const p of ZAP) assert.ok(!existsSync(path.join(s.home, p)), p);
    assert.ok(
      existsSync(path.join(s.home, 'Library', 'Preferences', 'other.plist')),
    );
    // Each path is named before it goes.
    for (const p of ZAP) assert.ok(r.out.includes(path.join(s.home, p)), p);
  });

  test('--uninstall --zap --yes works through the pipe too', () => {
    const s = setup();
    withData(s);
    ok(run(s, ['--uninstall', '--zap', '--yes'], {}, SCRIPT, true));
    assert.deepEqual(listing(s.apps), []);
    assert.deepEqual(listing(s.userApps), []);
    for (const p of ZAP) assert.ok(!existsSync(path.join(s.home, p)), p);
  });

  test('--uninstall and --zap work on an Intel Mac too', () => {
    for (const arm64 of ['0', '']) {
      const s = setup();
      withData(s);
      const intel = { FAKE_MACHINE: 'x86_64', FAKE_ARM64: arm64 };
      ok(run(s, ['--uninstall'], intel));
      assert.deepEqual(listing(s.apps), []);
      assert.deepEqual(listing(s.userApps), []);
      for (const p of ZAP) assert.ok(existsSync(path.join(s.home, p)), p);
      ok(run(s, ['--uninstall', '--zap', '--yes'], intel));
      for (const p of ZAP) assert.ok(!existsSync(path.join(s.home, p)), p);
    }
  });

  test('--zap without --yes, with no one to ask, deletes nothing', () => {
    const s = setup();
    withData(s);
    refused(run(s, ['--uninstall', '--zap']), /add --yes/);
    assert.deepEqual(listing(s.apps), ['Offlane.app']);
    for (const p of ZAP) assert.ok(existsSync(path.join(s.home, p)), p);
  });

  test('the script and the cask list the same data', () => {
    const script = readFileSync(SCRIPT, 'utf8');
    const listed = script
      .split("zap_paths() {\n  cat <<'EOF'\n")[1]
      .split('\nEOF')[0]
      .split('\n');
    assert.deepEqual(
      listed,
      ZAP.map((p) => `~/${p}`),
    );
  });
});

describe('where people get it', () => {
  test('the one-liner fetches the copy attached to the newest release', () => {
    const script = readFileSync(SCRIPT, 'utf8');
    assert.ok(
      script.includes(
        'curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh',
      ),
    );
    // Never the branch's copy, which no release was tested with.
    assert.doesNotMatch(script, /raw\.githubusercontent\.com/);
  });

  test('options after sh -s -- reach it through the pipe', () => {
    const s = setup();
    publish(s, '1.0.1', { latest: false });
    publish(s, '1.2.0');
    const dir = path.join(s.root, 'Other Apps');
    const r = run(
      s,
      ['--version', '1.0.1', '--dir', dir, '--no-open'],
      {},
      SCRIPT,
      true,
    );
    ok(r);
    assert.equal(buildAt(path.join(dir, 'Offlane.app')), 'Offlane 1.0.1 arm64');
    assert.deepEqual(listing(s.apps), []);
    assert.ok(!r.calls.some((c) => c.startsWith('open')), r.calls.join('\n'));
  });

  test('--help shows how to pass options through the pipe', () => {
    const s = setup();
    const r = run(s, ['--help'], {}, SCRIPT, true);
    ok(r);
    assert.match(r.out, /\| sh -s -- --version 1\.0\.1$/m);
    assert.match(r.out, /\| sh -s -- --uninstall --zap --yes$/m);
    assert.deepEqual(r.calls, []);
  });
});

describe('what it says', () => {
  const ESC = '\u001b';

  test('after an install, how to start, with the launcher’s shortcut', () => {
    const s = setup();
    publish(s, '1.2.0');
    const opened = run(s);
    ok(opened);
    assert.match(opened.out, /Offlane is open now\. Press ⌥Space/);
    const app = path.join(s.root, 'Other Apps');
    const closed = run(s, ['--no-open', '--dir', app]);
    ok(closed);
    assert.match(
      closed.out,
      /Next: open Offlane from .*Other Apps, then press ⌥Space/,
    );
    assert.doesNotMatch(closed.out, /open now/);
  });

  test('after --uninstall, that it is gone and what --zap would add', () => {
    const s = setup();
    makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
    const kept = run(s, ['--uninstall']);
    ok(kept);
    assert.match(kept.out, /^Offlane is removed\.$/m);
    assert.match(kept.out, /--uninstall --zap also deletes them/);
    makeApp(path.join(s.apps, 'Offlane.app'), '1.1.0', 'arm64');
    const zapped = run(s, ['--uninstall', '--zap', '--yes']);
    ok(zapped);
    assert.match(zapped.out, /Offlane is removed, with its data and settings/);
    assert.doesNotMatch(zapped.out, /also deletes/);
  });

  test('output to a pipe or a file has no colour codes', () => {
    const s = setup();
    publish(s, '1.2.0');
    const piped = [
      run(s),
      run(s, ['--uninstall']),
      run(s, [], { FAKE_CODESIGN_FAIL: '1' }),
    ];
    for (const r of piped) assert.ok(!r.out.includes(ESC), r.out);
    assert.equal(piped[2].status, 1);

    const file = path.join(s.root, 'output.txt');
    const fd = openSync(file, 'w');
    try {
      spawnSync(SH, [SCRIPT, '--no-open', '--version', '9'], {
        stdio: ['ignore', fd, fd],
        env: { PATH: `${s.bin}:/usr/bin:/bin`, HOME: s.home },
      });
      spawnSync(SH, [SCRIPT, '--help'], {
        stdio: ['ignore', fd, fd],
        env: { PATH: `${s.bin}:/usr/bin:/bin`, HOME: s.home },
      });
    } finally {
      closeSync(fd);
    }
    const written = readFileSync(file, 'utf8');
    assert.match(written, /isn't a version/);
    assert.match(written, /Usage:/);
    assert.ok(!written.includes(ESC), written);
  });
});

describe('a script cut off part way', () => {
  test('runs nothing', () => {
    const s = setup();
    publish(s, '1.2.0');
    const full = readFileSync(SCRIPT, 'utf8');
    const last = full.lastIndexOf('main "$@"');
    const cuts = [
      200,
      Math.floor(full.length / 4),
      Math.floor(full.length / 2),
      Math.floor((full.length * 3) / 4),
      last - 1,
      last + 'main "$'.length,
    ];
    for (const cut of cuts) {
      const file = path.join(s.root, `cut-${cut}.sh`);
      writeFileSync(file, full.slice(0, cut));
      const r = run(s, [], {}, file);
      assert.deepEqual(r.calls, [], `cut at ${cut}: ${r.out}`);
      assert.deepEqual(listing(s.apps), [], `cut at ${cut}`);
    }
  });
});
