#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// `npm run dev`: the app running on a checkout of offlane-core, so every
// change to the core shows in the app and its launcher as soon as it is
// saved, or pulled in from elsewhere.
//
// - The checkout is OFFLANE_CORE_DIR, or ../offlane-core beside this one.
// - Its packages are installed again (npm ci) whenever its package-lock.json
//   changes, so a pull that changes them is taken in.
// - node_modules/offlane-core becomes a link to it while this runs, so the
//   pages and main are built from its shared/ and tools/ (and rebuilt as
//   they change); the released package is kept aside and put back on exit.
// - The core's `npm run dev` keeps its dist/ built; after each good rebuild
//   the running core is stopped and the app restarted, and the app starts
//   the new core.
// - The app and its core keep their data in "Offlane Dev", apart from the
//   installed app's, so the installed app's core can never be the one this
//   app talks to. --shared-data uses the installed app's folder instead.
// - The Electron app it starts is named "Offlane Dev" and given the grey
//   icon (dev-name.mjs), so macOS shows that name and icon rather than
//   Electron's.
//
// Type `rs` and Enter to restart the app by hand, as with `npm start`.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  watchFile,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareDevApp } from './dev-name.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = path.resolve(
  APP,
  process.env.OFFLANE_CORE_DIR?.trim() || path.join('..', 'offlane-core'),
);
const LINK = path.join(APP, 'node_modules', 'offlane-core');
/** The released package, kept here while the link is in its place. */
const PINNED = path.join(APP, 'node_modules', '.offlane-core-pinned');
const STAMP = path.join(CORE, 'dist', '.dev-build');
const LOCK = path.join(CORE, 'package-lock.json');
const LOCK_SEEN = path.join(CORE, 'node_modules', '.offlane-dev-lock');
const sharedData = process.argv.includes('--shared-data');

const say = (line) => console.log(`\x1b[36m[dev]\x1b[0m ${line}`);
const fail = (line) => {
  console.error(`[dev] ${line}`);
  process.exit(1);
};

// The checkout.

function checkCheckout() {
  let name;
  try {
    name = JSON.parse(
      readFileSync(path.join(CORE, 'package.json'), 'utf8'),
    ).name;
  } catch {
    fail(
      `No offlane-core checkout at ${CORE}. Clone it there, or set OFFLANE_CORE_DIR.`,
    );
  }
  if (name !== 'offlane-core') fail(`${CORE} isn't offlane-core (${name}).`);
}

const lockHash = () =>
  createHash('sha256').update(readFileSync(LOCK)).digest('hex');

/** Installs the core's packages when its lockfile isn't the one installed. */
function installCore() {
  const hash = lockHash();
  // Read rather than first asked whether it is there, so nothing can come
  // or go between the two.
  let seen = '';
  try {
    seen = readFileSync(LOCK_SEEN, 'utf8');
  } catch {
    // Not installed by this script yet.
  }
  if (existsSync(path.join(CORE, 'node_modules')) && seen === hash) return;
  say('Installing the core’s packages…');
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], {
    cwd: CORE,
    stdio: 'inherit',
  });
  writeFileSync(LOCK_SEEN, hash);
}

// The link.

const isLink = (file) => {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};

function link() {
  if (isLink(LINK)) {
    if (path.resolve(APP, 'node_modules', readlinkSync(LINK)) === CORE) return;
    unlinkSync(LINK);
  } else if (existsSync(LINK)) {
    rmSync(PINNED, { recursive: true, force: true });
    renameSync(LINK, PINNED);
  }
  if (!existsSync(PINNED)) {
    fail('The released offlane-core package is missing: run npm install.');
  }
  symlinkSync(CORE, LINK, 'dir');
  say(`Linked node_modules/offlane-core → ${CORE}`);
}

function unlink() {
  if (!isLink(LINK)) return;
  unlinkSync(LINK);
  if (existsSync(PINNED)) renameSync(PINNED, LINK);
  say('Put the released offlane-core package back.');
}

// The processes.

const children = new Set();

function run(command, args, options) {
  const child = spawn(command, args, options);
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

/** The dev core's processes: Electron from this checkout, started --core. */
function devCores() {
  const electron = path.join(APP, 'node_modules', 'electron');
  return execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
    .filter(
      (match) =>
        match && match[2].includes(electron) && / --core(\s|$)/.test(match[2]),
    )
    .map((match) => Number(match[1]));
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Stops the dev core, letting it shut down as at any quit. */
async function stopCore() {
  const pids = devCores();
  for (const pid of pids) process.kill(pid, 'SIGTERM');
  const until = Date.now() + 10_000;
  while (pids.some(alive) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const pid of pids.filter(alive)) process.kill(pid, 'SIGKILL');
  return pids.length;
}

let coreWatch;

function startCoreWatch() {
  const native = path.join(PINNED, 'dist', 'native');
  // A group of its own, so stopping it stops npm, tsx and the build alike.
  coreWatch = run('npm', ['run', 'dev', '--', '--native-from', native], {
    cwd: CORE,
    stdio: 'inherit',
    detached: true,
  });
}

function stopCoreWatch() {
  if (!coreWatch || coreWatch.exitCode !== null) return;
  try {
    process.kill(-coreWatch.pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
}

function restartCoreWatch() {
  stopCoreWatch();
  installCore();
  startCoreWatch();
}

async function waitForStamp() {
  while (!existsSync(STAMP)) {
    if (coreWatch.exitCode !== null) fail('The core’s first build failed.');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Another `npm start` or `npm run dev` of this checkout, which the link
 *  would change under and stop-dev.sh would stop. */
function otherRun() {
  const forge = path.join(APP, 'node_modules', '@electron-forge', 'cli');
  return execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .some((line) => line.includes(forge));
}

// Start.

if (otherRun()) {
  fail(
    'Another dev run of this checkout is going (npm start or npm run dev): stop it first with npm run stop.',
  );
}
checkCheckout();
installCore();
link();
rmSync(STAMP, { force: true });
startCoreWatch();
say('Building the core…');
await waitForStamp();

execFileSync(path.join(APP, 'scripts', 'stop-dev.sh'), { stdio: 'inherit' });
await stopCore();

// The electron package unpacks Electron.app only when it is first required,
// and Electron Forge requires it only after this, so the app is installed
// here first: on a fresh install there would otherwise be no bundle to name,
// and the dev app would start as Electron with Electron's icon.
prepareDevApp({
  bundle: path.join(APP, 'node_modules', 'electron', 'dist', 'Electron.app'),
  icon: path.join(APP, 'assets', 'brand', 'icon-dev.icns'),
  say,
});

const env = { ...process.env, OFFLANE_CORE_DIR: CORE };
if (!sharedData) env.OFFLANE_DEV_DATA = '1';
say(
  sharedData
    ? 'Sharing the installed app’s data folder.'
    : 'Data folder: ~/Library/Application Support/Offlane Dev',
);
const forge = run(
  path.join(APP, 'node_modules', '.bin', 'electron-forge'),
  ['start'],
  { cwd: APP, env, stdio: ['pipe', 'inherit', 'inherit'] },
);
process.stdin.pipe(forge.stdin, { end: false });

// Restart the core and the app after each good rebuild of the core.
let lastStamp = readFileSync(STAMP, 'utf8');
let restarting = false;
let again = false;
let timer;

async function restart() {
  if (restarting) {
    again = true;
    return;
  }
  restarting = true;
  const stopped = await stopCore();
  say(
    `The core changed: ${stopped ? 'stopped its process and ' : ''}restarting the app.`,
  );
  forge.stdin.write('rs\n');
  restarting = false;
  if (again) {
    again = false;
    void restart();
  }
}

// Polled, as the core's build replaces dist/ whole when it starts again.
watchFile(STAMP, { interval: 250 }, () => {
  if (!existsSync(STAMP)) return;
  const now = readFileSync(STAMP, 'utf8');
  if (now === lastStamp) return;
  lastStamp = now;
  clearTimeout(timer);
  timer = setTimeout(() => void restart(), 300);
});

// A pull that changes the core's packages installs them and starts its
// build again.
let lastLock = lockHash();
watchFile(LOCK, { interval: 1000 }, () => {
  if (!existsSync(LOCK)) return;
  const now = lockHash();
  if (now === lastLock) return;
  lastLock = now;
  say('The core’s packages changed.');
  restartCoreWatch();
});

// Stop.

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  stopCoreWatch();
  for (const child of children) child.kill('SIGTERM');
  await stopCore();
  unlink();
  process.exit(code);
}
forge.on('exit', (code) => void stop(code ?? 0));
process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));
process.on('uncaughtException', (error) => {
  console.error(error);
  void stop(1);
});
