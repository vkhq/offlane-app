// SPDX-License-Identifier: GPL-3.0-or-later
// How the app finds Offlane's core and joins it. The core is a process of
// its own, the app's binary started with --core: the app looks for it at
// its socket, starts it when nothing answers, and is let in by answering
// the core's challenge with the secret only Offlane's own signed binary can
// open from the Keychain. The core it starts is no child of the app's, so it
// carries on when the app quits.
//
// Nothing here imports Electron, so tests run it as it is: what needs
// Electron (opening the sealed secret, the dialog) is passed in.
import { type ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Socket } from 'node:net';

import {
  backoffDelay,
  type Challenge,
  type ClientHello,
  connect,
  type ConnectFault,
  CoreConnectError,
  type CoreClient,
} from 'offlane-core/client';
import { CORE_ARG } from '../core';
import {
  type AdmissionWatch,
  TURNED_AWAY_FAULTS,
  TURNED_AWAY_WAIT_MS,
  watchAdmission,
} from './admission';

/** How long the app waits for a core it started, or found starting. */
export const START_WITHIN_MS = 5000;

/** The waits between tries while the core starts: short, as it is close. */
const WAITS = { minMs: 50, maxMs: 1000 };

/** Bytes in the challenge's nonce and in the app's secret. */
const SECRET_BYTES = 32;

/** The socket's name and its folder, as the core makes them. */
const SOCKET_NAME = 'core.sock';
const RUN_FOLDER = 'run';

/**
 * The longest socket path, in bytes. macOS keeps 104 bytes for it, the last
 * a terminating zero, and Node silently cuts a longer one short, so the app
 * would look somewhere the core never listens.
 */
const MAX_SOCKET_PATH_BYTES = 103;

/** The development secret's file, beside the socket. */
export const DEV_SECRET_FILE = 'dev-secret';

/** The app's secret, sealed by the core, in the data folder. */
export const APP_SECRET_FILE = path.join('core', 'app-secret');

/** The core's log, in the app's logs folder. */
export const CORE_LOG_FILE = 'core.log';

const fits = (file: string) =>
  Buffer.byteLength(file, 'utf8') <= MAX_SOCKET_PATH_BYTES;

/**
 * Where the core's socket is, by the core's own rule, so both look in the
 * same place: `<userData>/run/core.sock` when that fits, otherwise a folder
 * of the person's own in their temporary folder. Null when neither fits,
 * which the core refuses too.
 */
export function coreSocketPath(
  userData: string,
  tmpdir: string,
  uid: number,
): string | null {
  const usual = path.join(userData, RUN_FOLDER, SOCKET_NAME);
  if (fits(usual)) return usual;
  const fallback = path.join(tmpdir, `offlane-${uid}`, SOCKET_NAME);
  return fits(fallback) ? fallback : null;
}

/** What `lstat` says of the socket's folder, as far as judging it goes. */
export type FolderStat = {
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
  uid: number;
  mode: number;
};

/**
 * Whether the socket's folder is one the core made: a folder (not a link to
 * one), the person's own, mode 0700 exactly. Anything else may have been put
 * there to catch the app's hello, so the app never connects through it.
 */
export const folderIsCores = (stat: FolderStat, uid: number): boolean =>
  !stat.isSymbolicLink() &&
  stat.isDirectory() &&
  stat.uid === uid &&
  (stat.mode & 0o7777) === 0o700;

/** The socket's folder: the core's own, not made yet, or not to be used. */
export type FolderState = 'ok' | 'missing' | 'wrong';

export async function judgeFolder(
  dir: string,
  uid: number,
  look: (dir: string) => Promise<FolderStat> = lstat,
): Promise<FolderState> {
  try {
    return folderIsCores(await look(dir), uid) ? 'ok' : 'wrong';
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
      ? 'missing'
      : 'wrong';
  }
}

/**
 * The arguments that start the app's binary as the core. A packaged app's
 * binary is the app; while developing, the binary is Electron's own, which
 * must be told where the app is.
 */
export const coreArgs = (packaged: boolean, appPath: string): string[] =>
  packaged ? [CORE_ARG] : [appPath, CORE_ARG];

/** What starting the core needs; tests give their own `spawn`. */
export type StartCore = {
  execPath: string;
  args: readonly string[];
  spawn?: typeof nodeSpawn;
  log?: (line: string) => void;
};

/**
 * Starts the core so that it outlives the app: in a session of its own (so
 * a signal to the app's process group never reaches it), with nothing tied
 * to the app's output, and not waited on. Whether it really started is told
 * by the socket answering, not by this.
 */
export function startCore({
  execPath,
  args,
  spawn = nodeSpawn,
  log = () => {},
}: StartCore): () => boolean {
  let child: ChildProcess;
  try {
    child = spawn(execPath, [...args], {
      detached: true,
      stdio: 'ignore',
    });
  } catch (error) {
    log(`The core couldn't be started: ${String(error)}`);
    return () => false;
  }
  let ended = false;
  child.on('error', (error) => {
    ended = true;
    log(`The core couldn't be started: ${String(error)}`);
  });
  child.on('exit', () => {
    ended = true;
  });
  child.unref();
  // Whether the core started here is still running.
  return () => !ended;
}

const HEX_SECRET = /^[0-9a-f]{64}$/;

/**
 * The answer to the core's challenge: HMAC-SHA256 under the app's secret of
 * the nonce's 32 bytes followed by the connection id's UTF-8 bytes, as hex.
 * Null for a challenge that isn't one, so nothing is answered for it.
 */
export function proofFor(
  secret: Uint8Array,
  challenge: Challenge,
): string | null {
  if (secret.length !== SECRET_BYTES) return null;
  if (typeof challenge?.nonce !== 'string') return null;
  if (!HEX_SECRET.test(challenge.nonce)) return null;
  if (typeof challenge.connection !== 'string') return null;
  return createHmac('sha256', secret)
    .update(Buffer.from(challenge.nonce, 'hex'))
    .update(Buffer.from(challenge.connection, 'utf8'))
    .digest('hex');
}

/** Opens text the core sealed with the Keychain (Electron's safeStorage). */
export type Unseal = (sealed: Buffer) => Promise<string>;

/** An error's code, if it has one that is only a short word: all that is
 *  ever said of an error met on the way to a secret. */
const CODE = /^[A-Za-z0-9_-]{1,40}$/;
const codeOf = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'number' && Number.isSafeInteger(code)) {
    return String(code);
  }
  return typeof code === 'string' && CODE.test(code) ? code : null;
};

/** `step`, with the error's code after it when there is one. */
const reasonOf = (step: string, error: unknown): string => {
  const code = codeOf(error);
  return code ? `${step} ${code}` : step;
};

/**
 * The app's secret, as the core keeps it: the sealed base64 text of its 32
 * bytes. Null while there is none, or when it can't be opened: the core
 * makes it the first time it checks a proof, and makes a new one when its
 * own copy can't be opened. Read afresh for each connection, since the core
 * may have made a new one since. Never kept, and never in an error.
 *
 * `failed` is told which step gave none: reading the file ("read", with
 * the error's code, ENOENT while there is none yet), opening it with the
 * Keychain ("unseal", with a code if the error has one), or its size
 * ("size"). Only that: never the error's text, the file's bytes or the
 * secret.
 */
export async function readAppSecret(
  file: string,
  unseal: Unseal,
  read: (file: string) => Promise<Buffer> = readFile,
  failed: (why: string) => void = () => {},
): Promise<Uint8Array | null> {
  let sealed: Buffer;
  try {
    sealed = await read(file);
  } catch (error) {
    failed(reasonOf('read', error));
    return null;
  }
  let secret: Buffer;
  try {
    secret = Buffer.from(await unseal(sealed), 'base64');
  } catch (error) {
    failed(reasonOf('unseal', error));
    return null;
  }
  if (secret.length !== SECRET_BYTES) {
    failed('size');
    return null;
  }
  return secret;
}

/**
 * The development secret the core wrote beside its socket, as hex, or null
 * while there is none: a development core writes it just after it starts
 * listening, so for a moment the socket answers before it is there.
 */
export async function readDevSecret(
  file: string,
  read: (file: string) => Promise<Buffer> = readFile,
): Promise<string | null> {
  try {
    const secret = await read(file);
    return secret.length === SECRET_BYTES ? secret.toString('hex') : null;
  } catch {
    return null;
  }
}

/** What `hello` is made from. */
export type HelloDeps = {
  packaged: boolean;
  /** The app's own version. */
  version: string;
  /** The app's secret, for a packaged app. */
  appSecret: () => Promise<Uint8Array | null>;
  /** The development secret, for an app run from a checkout. */
  devSecret: () => Promise<string | null>;
  /** Told when `hello` had to go without the secret it needs. */
  lacked: () => void;
};

/**
 * The app's `hello` for one connection. A packaged app answers the
 * challenge with its proof. With no secret to answer with (the core hasn't
 * made one yet), it sends a proof that can't match: the core makes its
 * secret as it checks it, and turns this connection away, and the next is
 * let in. A development app sends the development secret instead: neither
 * side is signed, so the Keychain's secret would prove nothing.
 */
export function appHello(
  deps: HelloDeps,
): (challenge: Challenge) => Promise<ClientHello> {
  return async (challenge) => {
    const hello: ClientHello = {
      client: 'app',
      version: deps.version,
      build: deps.packaged ? 'packaged' : 'development',
    };
    if (deps.packaged) {
      const secret = await deps.appSecret();
      const proof = secret ? proofFor(secret, challenge) : null;
      if (!proof) deps.lacked();
      hello.proof = proof ?? randomBytes(SECRET_BYTES).toString('hex');
    } else {
      const dev = await deps.devSecret();
      if (dev) hello.dev = dev;
      else deps.lacked();
    }
    return hello;
  };
}

/** What to do after a try that failed. */
export type NextStep = 'start' | 'wait' | 'give-up';

/**
 * Decides what follows a failed try. Nothing at the socket: start the core,
 * once, then wait for it. Busy, slow, or turned away for want of a secret
 * the core makes as it starts: wait and try again, while there is time.
 * Something at the socket that isn't the core, or a core that turned away
 * a full `hello`: give up at once, since trying again can't change it, and
 * starting a core wouldn't either.
 */
export function nextStep(found: {
  fault: ConnectFault | 'folder';
  started: boolean;
  lacked: boolean;
  timeLeftMs: number;
}): NextStep {
  const { fault, started, lacked, timeLeftMs } = found;
  if (fault === 'unreachable' && !started) return 'start';
  const waitable =
    fault === 'unreachable' ||
    fault === 'busy' ||
    fault === 'timeout' ||
    (fault === 'refused' && lacked);
  return waitable && timeLeftMs > 0 ? 'wait' : 'give-up';
}

/** The core couldn't be reached; why, in a word, for the log. */
export class CoreUnreachable extends Error {
  readonly fault: ConnectFault | 'folder';
  constructor(fault: ConnectFault | 'folder') {
    super("Offlane's background part didn't start.");
    this.name = 'CoreUnreachable';
    this.fault = fault;
  }
}

/** Everything reaching the core needs; each has its real one in `reachCore`'s
 *  caller, and tests give their own. */
export type ReachDeps = {
  /** The socket's path. */
  file: string;
  uid: number;
  packaged: boolean;
  version: string;
  /** Starts the core; null to only wait for one that is starting, as a quit
   *  does. */
  start: (() => void) | null;
  /** Checks the program at the socket is the core before anything is said. */
  verifyServer: (socket: Socket) => boolean | Promise<boolean>;
  appSecret: () => Promise<Uint8Array | null>;
  /** Reads the development secret beside the socket. */
  devSecret?: () => Promise<string | null>;
  log?: (line: string) => void;
  /** Told of each connection the core turns away, and of each let in: for
   *  the app's own connection only (see admission.ts). */
  admission?: AdmissionWatch;
  /** For tests. */
  connectTo?: typeof connect;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  withinMs?: number;
};

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Finds the core and joins it as Offlane's app, starting it if nothing
 * answers (unless it is given no way to) and waiting for it up to
 * `START_WITHIN_MS`. Two apps doing this at once start at most one core that
 * lasts: the second core to start finds the first at the socket and stops.
 * Fails with CoreUnreachable.
 */
export async function reachCore(deps: ReachDeps): Promise<CoreClient> {
  const {
    file,
    uid,
    log = () => {},
    connectTo = connect,
    now = Date.now,
    sleep = pause,
    random = Math.random,
  } = deps;
  const devSecret =
    deps.devSecret ??
    (() => readDevSecret(path.join(path.dirname(file), DEV_SECRET_FILE)));
  const deadline = now() + (deps.withinMs ?? START_WITHIN_MS);
  // With nothing to start it with, it is waited for as one already started.
  let started = deps.start === null;
  for (let attempt = 0; ; attempt += 1) {
    let lacked = false;
    let fault: ConnectFault | 'folder';
    const folder = await judgeFolder(path.dirname(file), uid);
    if (folder === 'wrong') {
      // Never a hello through a folder the core didn't make; and a core
      // started now would refuse it too.
      fault = 'folder';
    } else if (folder === 'missing') {
      fault = 'unreachable';
    } else {
      const watched = deps.admission
        ? watchAdmission(deps.verifyServer, deps.admission)
        : null;
      try {
        const client = await connectTo(
          file,
          appHello({
            packaged: deps.packaged,
            version: deps.version,
            appSecret: deps.appSecret,
            devSecret,
            lacked: () => {
              lacked = true;
            },
          }),
          { verifyServer: watched?.verifyServer ?? deps.verifyServer, log },
        );
        watched?.follow(client);
        return client;
      } catch (error) {
        fault = error instanceof CoreConnectError ? error.fault : 'broken';
      }
    }
    const step = nextStep({
      fault,
      started,
      lacked,
      timeLeftMs: deadline - now(),
    });
    if (step === 'give-up') {
      log(`The core couldn't be reached (${fault}).`);
      throw new CoreUnreachable(fault);
    }
    if (step === 'start') {
      started = true;
      log('Nothing answered at the socket, so the core is started.');
      deps.start?.();
    }
    await sleep(
      Math.min(backoffDelay(attempt, random(), WAITS), deadline - now()),
    );
  }
}

/** The app's own signer, as the peer addon reads it. */
type Signer = { team: string; id: string };

const TEAM = /^[A-Z0-9]{10}$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/;

/** A signer a requirement can be made from, or null. */
export function signerOf(found: unknown): Signer | null {
  if (typeof found !== 'object' || found === null) return null;
  const { valid, team, id } = found as Record<string, unknown>;
  if (valid !== true) return null;
  if (typeof team !== 'string' || !TEAM.test(team)) return null;
  if (typeof id !== 'string' || !IDENTIFIER.test(id)) return null;
  return { team, id };
}

const requirementOf = (team: string, id: string) =>
  `anchor apple generic and certificate leaf[subject.OU] = "${team}" and identifier "${id}"`;

/** The requirement the core must pass (the app's own binary, which the
 *  core is) and the bridge's, which it must not: never one joined by `or`. */
export const requirementsOf = (signer: Signer) => ({
  own: requirementOf(signer.team, signer.id),
  bridge: requirementOf(signer.team, `${signer.id}.mcp`),
});

/**
 * Whether what the peer addon found of the program at the socket is the
 * core: the person's own process, validly signed, passing the app's own
 * requirement and not the bridge's.
 */
export function serverIsCore(found: unknown, uid: number): boolean {
  if (typeof found !== 'object' || found === null) return false;
  const { uid: theirs, valid, passes } = found as Record<string, unknown>;
  if (theirs !== uid || valid !== true) return false;
  if (!Array.isArray(passes) || passes.length !== 2) return false;
  return passes[0] === true && passes[1] === false;
}

/** The peer addon's functions the app uses. */
export type PeerAddon = {
  peerOf(fd: number, requirements: string[]): Promise<unknown> | unknown;
  self(): Promise<unknown> | unknown;
  checkSelf(requirement: string): Promise<unknown> | unknown;
};

/** The descriptor behind a connected socket, or null. */
export function fdOf(socket: Socket): number | null {
  const fd = (socket as unknown as { _handle?: { fd?: unknown } })._handle?.fd;
  return typeof fd === 'number' && Number.isSafeInteger(fd) && fd >= 0
    ? fd
    : null;
}

/**
 * The check that the program at the socket is the core, for a packaged app:
 * the core is the app's own binary, so it must pass the requirement made
 * from the app's own signature. Without the addon, or a signature of the
 * app's own to make the requirement from, nothing passes: a packaged app
 * never tells its proof to a program it couldn't check.
 */
export async function packagedServerCheck(
  addon: PeerAddon | null,
  uid: number,
): Promise<(socket: Socket) => Promise<boolean>> {
  const never = async () => false;
  if (!addon) return never;
  try {
    const signer = signerOf(await addon.self());
    if (!signer) return never;
    const { own, bridge } = requirementsOf(signer);
    if ((await addon.checkSelf(own)) !== true) return never;
    return async (socket) => {
      const fd = fdOf(socket);
      if (fd === null) return false;
      return serverIsCore(await addon.peerOf(fd, [own, bridge]), uid);
    };
  } catch {
    return never;
  }
}

/**
 * The check for an app run from a checkout: nothing it runs with is signed,
 * so the program at the socket can't be told by its code. The socket's
 * folder, the person's own and mode 0700, is what keeps others out.
 */
export const developmentServerCheck = (): boolean => true;

/** Loads the peer addon the core's build carries, or null where it can't. */
export function loadPeerAddon(
  file: string,
  load: (file: string) => unknown,
  platform: NodeJS.Platform = process.platform,
): PeerAddon | null {
  if (platform !== 'darwin') return null;
  try {
    const found = load(file) as Record<string, unknown> | null;
    if (!found) return null;
    for (const name of ['peerOf', 'self', 'checkSelf']) {
      if (typeof found[name] !== 'function') return null;
    }
    return found as unknown as PeerAddon;
  } catch {
    return null;
  }
}

/** The words shown when the core can't be reached, and its two choices. */
export function startFailure(logFile: string, home: string = os.homedir()) {
  const shown =
    logFile === home || logFile.startsWith(home + path.sep)
      ? `~${logFile.slice(home.length)}`
      : logFile;
  return {
    message: "Offlane's background part didn't start.",
    detail: `What happened is written in ${shown}.`,
    buttons: ['Try Again', 'Quit'],
    defaultId: 0,
    cancelId: 1,
  };
}

/**
 * Reaches the core, asking the person what to do each time it can't be
 * reached: Try Again, or Quit (null). Nothing is shown while it goes well.
 *
 * With `admission`, a core that turns the app away is tried again after a
 * wait, without asking, until the app gives up on being let in (see
 * admission.ts): then null, as for Quit. Asking would leave a dialog up that
 * nobody may be there to answer, as when the core opened the app itself.
 */
export async function reachCoreOrAsk(
  reach: () => Promise<CoreClient>,
  ask: (words: ReturnType<typeof startFailure>) => Promise<'retry' | 'quit'>,
  logFile: string,
  admission?: { readonly gaveUp: boolean },
  sleep: (ms: number) => Promise<void> = pause,
): Promise<CoreClient | null> {
  // A core that went away while it was being reached for the first time
  // (it stopped or crashed as it started) is started once more before the
  // person is asked: reaching it afresh starts a new one.
  let triedAgain = false;
  for (;;) {
    try {
      return await reach();
    } catch (error) {
      if (!(error instanceof CoreUnreachable)) throw error;
      if (error.fault === 'unreachable' && !triedAgain) {
        triedAgain = true;
        continue;
      }
      if (admission && TURNED_AWAY_FAULTS.has(error.fault)) {
        if (admission.gaveUp) return null;
        await sleep(TURNED_AWAY_WAIT_MS);
        if (admission.gaveUp) return null;
        continue;
      }
      if ((await ask(startFailure(logFile))) === 'quit') return null;
    }
  }
}
