// SPDX-License-Identifier: GPL-3.0-or-later
// How the app finds Offlane's core, starts it and is let in. The decisions
// are tested alone; the joining is tested on real Unix sockets, against a
// small core that speaks the wire as a packaged core does, and against the
// released core itself, run in this process as a development core.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import type { CoreClient } from 'offlane-core/client';
import { CORE_ARG, type CoreMain, wantsCore } from '../../../main/core';
import {
  appHello,
  coreArgs,
  CoreUnreachable,
  coreSocketPath,
  DEV_SECRET_FILE,
  fdOf,
  folderIsCores,
  type FolderStat,
  judgeFolder,
  loadPeerAddon,
  nextStep,
  packagedServerCheck,
  type PeerAddon,
  proofFor,
  reachCore,
  type ReachDeps,
  reachCoreOrAsk,
  readAppSecret,
  readDevSecret,
  serverIsCore,
  startCore,
  startFailure,
} from '../../../main/core/connect';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from '../builtCore';

const uid = process.getuid?.() ?? 0;
const secret = Buffer.alloc(32, 7);
const nonce = 'ab'.repeat(32);
const challenge = { nonce, connection: 'c-1' };
const hmac = (key: Uint8Array, n: string, connection: string) =>
  createHmac('sha256', key)
    .update(Buffer.concat([Buffer.from(n, 'hex'), Buffer.from(connection)]))
    .digest('hex');

/** A folder of our own for one test, reached through no link. */
const scratch = () =>
  realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-connect-')));

describe('the --core argument', () => {
  test('only --core itself makes the binary the core', () => {
    assert.equal(wantsCore(['/Applications/Offlane.app', '--core']), true);
    for (const argv of [
      ['/x'],
      ['/x', '--core=1'],
      ['/x', '--cores'],
      ['/x', '-core'],
      ['/x', 'core'],
    ]) {
      assert.equal(wantsCore(argv), false, argv.join(' '));
    }
  });

  test('is the argument the released core reads', () => {
    builtCore();
    const main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
    assert.equal(CORE_ARG, main.CORE_ARG);
    for (const argv of [['/x', '--core'], ['/x', '--core=1'], ['/x']]) {
      assert.equal(wantsCore(argv), main.wantsCore(argv));
    }
  });

  test('starts a packaged binary as it is, and a checkout with its path', () => {
    assert.deepEqual(coreArgs(true, '/ignored'), ['--core']);
    assert.deepEqual(coreArgs(false, '/code/offlane'), [
      '/code/offlane',
      '--core',
    ]);
  });
});

describe('where the socket is', () => {
  test('in the data folder when it fits', () => {
    assert.equal(
      coreSocketPath(
        '/Users/someone/Library/Application Support/Offlane',
        '/tmp',
        501,
      ),
      '/Users/someone/Library/Application Support/Offlane/run/core.sock',
    );
  });

  test('in a folder of the person’s own when it doesn’t', () => {
    const long = `/Users/${'n'.repeat(60)}/Library/Application Support/Offlane`;
    assert.equal(
      coreSocketPath(long, '/var/folders/xy/T', 501),
      '/var/folders/xy/T/offlane-501/core.sock',
    );
  });

  test('nowhere when neither fits, rather than a path cut short', () => {
    const long = '/' + 'x'.repeat(120);
    assert.equal(coreSocketPath(long, long, 501), null);
  });
});

describe('the socket’s folder', () => {
  const stat = (
    over: Partial<FolderStat> & { link?: boolean; dir?: boolean },
  ) =>
    ({
      isSymbolicLink: () => over.link ?? false,
      isDirectory: () => over.dir ?? true,
      uid: over.uid ?? 501,
      mode: over.mode ?? 0o40700,
    }) as FolderStat;

  test('is used only when it is the person’s own folder, mode 0700', () => {
    assert.equal(folderIsCores(stat({}), 501), true);
  });

  test('is refused as a link, a file, another’s, or open to others', () => {
    for (const [why, found] of [
      ['a link', stat({ link: true })],
      ['a file', stat({ dir: false })],
      ['another person’s', stat({ uid: 502 })],
      ['readable by others', stat({ mode: 0o40755 })],
      ['searchable by the group', stat({ mode: 0o40710 })],
      ['sticky', stat({ mode: 0o41700 })],
    ] as const) {
      assert.equal(folderIsCores(found, 501), false, why);
    }
  });

  test('on disk: missing, wrong and right', async () => {
    const root = scratch();
    try {
      assert.equal(await judgeFolder(path.join(root, 'none'), uid), 'missing');
      const open = path.join(root, 'open');
      mkdirSync(open, { mode: 0o755 });
      chmodSync(open, 0o755);
      assert.equal(await judgeFolder(open, uid), 'wrong');
      const own = path.join(root, 'own');
      mkdirSync(own, { mode: 0o700 });
      assert.equal(await judgeFolder(own, uid), 'ok');
      const link = path.join(root, 'link');
      symlinkSync(own, link);
      assert.equal(await judgeFolder(link, uid), 'wrong');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('starting the core', () => {
  test('in a session of its own, tied to nothing of the app’s', () => {
    const seen: { file?: string; args?: string[]; options?: unknown } = {};
    let unrefs = 0;
    const listeners = new Map<string, () => void>();
    const running = startCore({
      execPath: '/Applications/Offlane.app/Contents/MacOS/Offlane',
      args: ['--core'],
      spawn: ((file: string, args: string[], options: unknown) => {
        Object.assign(seen, { file, args, options });
        return {
          on: (name: string, listener: () => void) =>
            listeners.set(name, listener),
          unref: () => (unrefs += 1),
        };
      }) as never,
    });
    assert.equal(seen.file, '/Applications/Offlane.app/Contents/MacOS/Offlane');
    assert.deepEqual(seen.args, ['--core']);
    assert.deepEqual(seen.options, { detached: true, stdio: 'ignore' });
    assert.equal(unrefs, 1);
    assert.deepEqual([...listeners.keys()].sort(), ['error', 'exit']);
    // It says whether the core it started still runs.
    assert.equal(running(), true);
    listeners.get('exit')?.();
    assert.equal(running(), false);
  });

  test('a binary that can’t be started is written down, not thrown', () => {
    const lines: string[] = [];
    startCore({
      execPath: '/nowhere',
      args: [],
      spawn: (() => {
        throw new Error('EACCES');
      }) as never,
      log: (line) => lines.push(line),
    });
    assert.equal(lines.length, 1);
  });

  test('a binary that can’t be started is not running', () => {
    const running = startCore({
      execPath: '/nowhere',
      args: [],
      spawn: (() => {
        throw new Error('EACCES');
      }) as never,
    });
    assert.equal(running(), false);
  });
});

describe('the proof', () => {
  test('is HMAC-SHA256 of the nonce’s bytes and the connection id', () => {
    assert.equal(proofFor(secret, challenge), hmac(secret, nonce, 'c-1'));
  });

  test('differs for another connection or another nonce', () => {
    const mine = proofFor(secret, challenge);
    assert.notEqual(proofFor(secret, { nonce, connection: 'c-2' }), mine);
    assert.notEqual(
      proofFor(secret, { nonce: 'cd'.repeat(32), connection: 'c-1' }),
      mine,
    );
  });

  test('is not made for a secret or a challenge that isn’t one', () => {
    assert.equal(proofFor(Buffer.alloc(16), challenge), null);
    for (const bad of [
      { nonce: 'ab'.repeat(31), connection: 'c' },
      { nonce: 'AB'.repeat(32), connection: 'c' },
      { nonce: 'zz'.repeat(32), connection: 'c' },
      { nonce, connection: 5 },
      null,
    ]) {
      assert.equal(proofFor(secret, bad as never), null);
    }
  });
});

describe('the secrets', () => {
  const sealed = (text: string) => Buffer.from(`sealed:${text}`);
  const unseal = async (data: Buffer) => {
    const text = data.toString();
    if (!text.startsWith('sealed:')) throw new Error('not ours');
    return text.slice('sealed:'.length);
  };

  test('the app’s is opened as the core sealed it', async () => {
    const read = async () => sealed(secret.toString('base64'));
    assert.deepEqual(
      Buffer.from((await readAppSecret('/x', unseal, read))!),
      secret,
    );
  });

  test('the app’s is none when missing, unopenable or the wrong size', async () => {
    const missing = async () => {
      throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    };
    assert.equal(await readAppSecret('/x', unseal, missing), null);
    assert.equal(
      await readAppSecret('/x', unseal, async () => Buffer.from('plain')),
      null,
    );
    assert.equal(
      await readAppSecret('/x', unseal, async () =>
        sealed(Buffer.alloc(16).toString('base64')),
      ),
      null,
    );
  });

  test('the app’s says which step gave none, and nothing of the error but its code', async () => {
    const whys: string[] = [];
    const failed = (why: string) => whys.push(why);
    const failing = (error: unknown) => async () => {
      throw error;
    };
    const whole = async () => sealed(secret.toString('base64'));
    await readAppSecret(
      '/x',
      unseal,
      failing(Object.assign(new Error('no /x'), { code: 'ENOENT' })),
      failed,
    );
    await readAppSecret(
      '/x',
      unseal,
      failing(
        Object.assign(new Error('x'), { code: 'not a code, a sentence' }),
      ),
      failed,
    );
    await readAppSecret(
      '/x',
      failing(new Error(`couldn't open ${secret.toString('base64')}`)),
      whole,
      failed,
    );
    await readAppSecret(
      '/x',
      failing(Object.assign(new Error('refused'), { code: -25308 })),
      whole,
      failed,
    );
    await readAppSecret(
      '/x',
      unseal,
      async () => sealed(Buffer.alloc(16).toString('base64')),
      failed,
    );
    assert.deepEqual(whys, [
      'read ENOENT',
      'read',
      'unseal',
      'unseal -25308',
      'size',
    ]);
    // One that is read says nothing.
    whys.length = 0;
    assert.ok(await readAppSecret('/x', unseal, whole, failed));
    assert.deepEqual(whys, []);
  });

  test('the development one is read as hex, and only whole', async () => {
    assert.equal(
      await readDevSecret('/x', async () => secret),
      secret.toString('hex'),
    );
    assert.equal(await readDevSecret('/x', async () => Buffer.alloc(5)), null);
    assert.equal(await readDevSecret(path.join(scratch(), 'none')), null);
  });
});

describe('hello', () => {
  const deps = (over: Partial<Parameters<typeof appHello>[0]> = {}) => {
    const told = { lacked: 0 };
    return {
      told,
      hello: appHello({
        packaged: true,
        version: '2.0.0',
        appSecret: async () => secret,
        devSecret: async () => 'ee'.repeat(32),
        lacked: () => (told.lacked += 1),
        ...over,
      }),
    };
  };

  test('a packaged app answers the challenge, and sends no development secret', async () => {
    const { hello, told } = deps();
    assert.deepEqual(await hello(challenge), {
      client: 'app',
      version: '2.0.0',
      build: 'packaged',
      proof: hmac(secret, nonce, 'c-1'),
    });
    assert.equal(told.lacked, 0);
  });

  test('with no secret yet, a proof that can’t match, and says so', async () => {
    const { hello, told } = deps({ appSecret: async () => null });
    const said = await hello(challenge);
    assert.match(said.proof ?? '', /^[0-9a-f]{64}$/);
    assert.notEqual(said.proof, hmac(secret, nonce, 'c-1'));
    assert.equal(told.lacked, 1);
  });

  test('a development app sends the development secret, and no proof', async () => {
    const { hello } = deps({ packaged: false });
    const said = await hello(challenge);
    assert.equal(said.build, 'development');
    assert.equal(said.dev, 'ee'.repeat(32));
    assert.equal(said.proof, undefined);
  });

  test('a development app never opens the Keychain’s secret', async () => {
    const { hello } = deps({
      packaged: false,
      appSecret: async () => assert.fail('opened'),
    });
    await hello(challenge);
  });
});

describe('what follows a failed try', () => {
  const step = (over: Partial<Parameters<typeof nextStep>[0]>) =>
    nextStep({
      fault: 'unreachable',
      started: false,
      lacked: false,
      timeLeftMs: 1000,
      ...over,
    });

  test('nothing at the socket: start the core once, then wait', () => {
    assert.equal(step({}), 'start');
    assert.equal(step({ started: true }), 'wait');
    assert.equal(step({ started: true, timeLeftMs: 0 }), 'give-up');
  });

  test('busy or slow: wait while there is time', () => {
    assert.equal(step({ fault: 'busy', started: true }), 'wait');
    assert.equal(step({ fault: 'timeout' }), 'wait');
    assert.equal(step({ fault: 'busy', timeLeftMs: 0 }), 'give-up');
  });

  test('turned away for a secret the core makes as it starts: wait', () => {
    assert.equal(step({ fault: 'refused', lacked: true }), 'wait');
  });

  test('turned away with a full hello, or not the core: give up, start nothing', () => {
    for (const fault of [
      'refused',
      'not-core',
      'broken',
      'closed',
      'folder',
    ] as const) {
      assert.equal(step({ fault }), 'give-up', fault);
    }
  });
});

describe('the check that the core is the core', () => {
  const good = { uid: 501, pid: 9, valid: true, passes: [true, false] };

  test('passes the app’s own signed binary, run by the person', () => {
    assert.equal(serverIsCore(good, 501), true);
  });

  test('refuses anything else', () => {
    for (const [why, found] of [
      ['another person’s', { ...good, uid: 502 }],
      ['an invalid signature', { ...good, valid: false }],
      ['the bridge', { ...good, passes: [false, true] }],
      ['both at once', { ...good, passes: [true, true] }],
      ['neither', { ...good, passes: [false, false] }],
      ['a short answer', { ...good, passes: [true] }],
      ['a truthy answer', { ...good, passes: [1, 0] }],
      ['nothing', null],
    ] as const) {
      assert.equal(serverIsCore(found, 501), false, why);
    }
  });

  const signed = (over: Partial<PeerAddon> = {}): PeerAddon => ({
    self: async () => ({
      valid: true,
      team: 'ABCDE12345',
      id: 'app.offlane.desktop',
    }),
    checkSelf: async () => true,
    peerOf: async () => ({ ...good, uid }),
    ...over,
  });

  /** A connected socket, for the check to read the descriptor of. */
  const withSocket = async (use: (socket: net.Socket) => Promise<void>) => {
    const root = scratch();
    const file = path.join(root, 's.sock');
    const server = net.createServer();
    await new Promise<void>((done) => server.listen(file, done));
    const socket = net.connect(file);
    await new Promise((done) => socket.once('connect', done));
    try {
      assert.notEqual(fdOf(socket), null);
      await use(socket);
    } finally {
      socket.destroy();
      server.close();
      rmSync(root, { recursive: true, force: true });
    }
  };

  test('a packaged app with the addon and its own signature checks the peer', async () => {
    await withSocket(async (socket) => {
      const asked: string[][] = [];
      const check = await packagedServerCheck(
        signed({
          peerOf: async (_fd, requirements) => {
            asked.push(requirements);
            return { ...good, uid };
          },
        }),
        uid,
      );
      assert.equal(await check(socket), true);
      assert.deepEqual(asked, [
        [
          'anchor apple generic and certificate leaf[subject.OU] = "ABCDE12345" and identifier "app.offlane.desktop"',
          'anchor apple generic and certificate leaf[subject.OU] = "ABCDE12345" and identifier "app.offlane.desktop.mcp"',
        ],
      ]);
    });
  });

  test('a packaged app trusts nothing it can’t check', async () => {
    await withSocket(async (socket) => {
      for (const [why, addon] of [
        ['no addon', null],
        ['unsigned', signed({ self: async () => null })],
        ['ad hoc', signed({ self: async () => ({ valid: true, id: 'x' }) })],
        ['its own requirement fails', signed({ checkSelf: async () => false })],
        [
          'the addon throws',
          signed({
            self: async () => {
              throw new Error('no');
            },
          }),
        ],
        [
          'the peer is the bridge',
          signed({
            peerOf: async () => ({ ...good, uid, passes: [false, true] }),
          }),
        ],
      ] as const) {
        const check = await packagedServerCheck(addon, uid);
        assert.equal(await check(socket), false, why);
      }
    });
  });

  test('the addon loads only on a Mac, and only whole', () => {
    const whole = { peerOf() {}, self() {}, checkSelf() {} };
    assert.equal(
      loadPeerAddon('/a.node', () => whole, 'linux'),
      null,
    );
    assert.equal(
      loadPeerAddon('/a.node', () => whole, 'darwin'),
      whole,
    );
    assert.equal(
      loadPeerAddon('/a.node', () => ({ peerOf() {} }), 'darwin'),
      null,
    );
    assert.equal(
      loadPeerAddon(
        '/a.node',
        () => {
          throw new Error('wrong machine');
        },
        'darwin',
      ),
      null,
    );
  });
});

describe('when it fails', () => {
  test('the words, with the log where the person can find it', () => {
    const words = startFailure(
      '/Users/someone/Library/Logs/Offlane/core.log',
      '/Users/someone',
    );
    assert.equal(words.message, "Offlane's background part didn't start.");
    assert.equal(
      words.detail,
      'What happened is written in ~/Library/Logs/Offlane/core.log.',
    );
    assert.deepEqual(words.buttons, ['Try Again', 'Quit']);
    assert.equal(
      startFailure('/Users/someone2/core.log', '/Users/someone').detail,
      'What happened is written in /Users/someone2/core.log.',
    );
  });

  test('a core gone as it was first reached is started once more, unasked', async () => {
    const client = {} as CoreClient;
    let tries = 0;
    let asked = 0;
    const reached = await reachCoreOrAsk(
      async () => {
        tries += 1;
        if (tries < 2) throw new CoreUnreachable('unreachable');
        return client;
      },
      async () => {
        asked += 1;
        return 'quit';
      },
      '/l',
    );
    assert.equal(reached, client);
    assert.deepEqual({ tries, asked }, { tries: 2, asked: 0 });
  });

  test('Try Again tries again; Quit gives up', async () => {
    const client = {} as CoreClient;
    let tries = 0;
    let asked = 0;
    const answers: ('retry' | 'quit')[] = ['retry'];
    const reached = await reachCoreOrAsk(
      async () => {
        tries += 1;
        if (tries < 3) throw new CoreUnreachable('unreachable');
        return client;
      },
      async () => {
        asked += 1;
        return answers.shift() ?? 'quit';
      },
      '/l',
    );
    assert.equal(reached, client);
    // Once more on its own, then once the person said to.
    assert.deepEqual({ tries, asked }, { tries: 3, asked: 1 });
    assert.equal(
      await reachCoreOrAsk(
        async () => {
          throw new CoreUnreachable('not-core');
        },
        async () => 'quit',
        '/l',
      ),
      null,
    );
  });
});

/**
 * A core that speaks the wire as a packaged core does: a challenge, then
 * `hello` checked against its secret, which it makes and seals the first
 * time it checks a proof, as the core does.
 */
function fakePackagedCore(file: string, secretFile: string) {
  let made: Buffer | null = null;
  const heard: unknown[] = [];
  let count = 0;
  const frame = (message: unknown) => {
    const body = Buffer.from(JSON.stringify(message));
    const head = Buffer.alloc(5);
    head.writeUInt32BE(body.length, 0);
    return Buffer.concat([head, body]);
  };
  const server = net.createServer((socket) => {
    count += 1;
    // A client that hangs up at once (one that judged this isn't the core)
    // resets the connection.
    socket.on('error', () => {});
    const connection = `conn-${count}`;
    const n = Buffer.alloc(32, count).toString('hex');
    socket.write(
      frame({
        jsonrpc: '2.0',
        method: 'challenge',
        params: { nonce: n, connection },
      }),
    );
    let buffered = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk]);
      while (buffered.length >= 5) {
        const size = buffered.readUInt32BE(0);
        if (buffered.length < 5 + size) return;
        const message = JSON.parse(buffered.subarray(5, 5 + size).toString());
        buffered = buffered.subarray(5 + size);
        heard.push(message);
        const { proof, build } = message.params;
        if (proof && !made) {
          made = Buffer.alloc(32, 9);
          writeFileSync(secretFile, `sealed:${made.toString('base64')}`);
        }
        const ok =
          build === 'packaged' &&
          made !== null &&
          proof === hmac(made, n, connection);
        socket.write(
          frame(
            ok
              ? {
                  jsonrpc: '2.0',
                  id: message.id,
                  result: {
                    protocol: 1,
                    core: '1.2.0',
                    principal: { kind: 'app', name: 'Offlane' },
                    scopes: ['catalog.read'],
                    connection,
                  },
                }
              : {
                  jsonrpc: '2.0',
                  id: message.id,
                  error: { code: -32001, message: 'Not let in.' },
                },
          ),
        );
      }
    });
  });
  return {
    heard,
    listen: () =>
      new Promise<void>((done) => server.listen(file, () => done())),
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

describe('joining a packaged core', () => {
  let root: string;
  let run: string;
  let file: string;
  let secretFile: string;
  const clients: CoreClient[] = [];

  before(() => {
    root = scratch();
    run = path.join(root, 'run');
    file = path.join(run, 'core.sock');
    secretFile = path.join(root, 'app-secret');
  });
  after(() => {
    for (const client of clients) client.close();
    rmSync(root, { recursive: true, force: true });
  });

  const deps = (over: Partial<ReachDeps> = {}): ReachDeps => ({
    file,
    uid,
    packaged: true,
    version: '2.0.0',
    start: () => assert.fail('started a core'),
    verifyServer: () => true,
    appSecret: () =>
      readAppSecret(secretFile, async (sealed) =>
        sealed.toString().replace(/^sealed:/, ''),
      ),
    withinMs: 2000,
    ...over,
  });

  test('the first time, it is let in once the core has made its secret', async () => {
    mkdirSync(run, { mode: 0o700 });
    const core = fakePackagedCore(file, secretFile);
    await core.listen();
    try {
      const client = await reachCore(deps());
      clients.push(client);
      assert.equal(client.welcome?.principal.kind, 'app');
      assert.equal(core.heard.length, 2);
      // And from then on at the first try.
      const again = await reachCore(deps());
      clients.push(again);
      assert.equal(core.heard.length, 3);
    } finally {
      for (const client of clients.splice(0)) client.close();
      await core.close();
    }
  });

  test('a program at the socket that isn’t the core hears nothing, and no core is started', async () => {
    const core = fakePackagedCore(file, secretFile);
    await core.listen();
    try {
      await assert.rejects(
        reachCore(deps({ verifyServer: () => false })),
        (error: unknown) =>
          error instanceof CoreUnreachable && error.fault === 'not-core',
      );
      assert.equal(core.heard.length, 0);
    } finally {
      await core.close();
    }
  });

  test('a socket folder the core didn’t make is never used', async () => {
    chmodSync(run, 0o755);
    const core = fakePackagedCore(file, secretFile);
    await core.listen();
    try {
      await assert.rejects(
        reachCore(deps()),
        (error: unknown) =>
          error instanceof CoreUnreachable && error.fault === 'folder',
      );
      assert.equal(core.heard.length, 0);
    } finally {
      await core.close();
      chmodSync(run, 0o700);
    }
  });

  test('nothing answers: the core is started once, and joined when it listens', async () => {
    rmSync(run, { recursive: true, force: true });
    const core = fakePackagedCore(file, secretFile);
    let starts = 0;
    const client = await reachCore(
      deps({
        start: () => {
          starts += 1;
          setTimeout(() => {
            mkdirSync(run, { mode: 0o700 });
            void core.listen();
          }, 150);
        },
      }),
    );
    try {
      assert.equal(starts, 1);
      assert.equal(client.welcome?.principal.kind, 'app');
    } finally {
      client.close();
      await core.close();
    }
  });

  test('a core that never comes is given up on, having been started once', async () => {
    rmSync(run, { recursive: true, force: true });
    let starts = 0;
    const began = Date.now();
    await assert.rejects(
      reachCore(deps({ start: () => (starts += 1), withinMs: 300 })),
      (error: unknown) =>
        error instanceof CoreUnreachable && error.fault === 'unreachable',
    );
    assert.equal(starts, 1);
    assert.ok(Date.now() - began < 2000);
  });
});

describe('joining the released core, run as a development core', () => {
  let root: string;
  let data: string;
  let willQuit: ((hold: () => void) => void) | undefined;
  const exits: number[] = [];
  const clients: CoreClient[] = [];
  let main: CoreMain;

  before(() => {
    root = scratch();
    data = path.join(root, 'data');
    // Loaded after builtCore(), which gives the core's own requires of
    // Electron an empty module.
    builtCore();
    main = createRequire(__filename)(
      path.join(builtCoreDir, 'main.js'),
    ) as CoreMain;
  });

  after(async () => {
    for (const client of clients) client.close();
    if (willQuit) {
      willQuit(() => {});
      for (let i = 0; i < 100 && exits.length === 0; i += 1) {
        await new Promise((done) => setTimeout(done, 50));
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  /** Starts the released core in this process, as `Offlane --core` would. */
  const runIt = () => {
    const { composeCore } = builtCore();
    void main.runCore({
      host: {
        packaged: false,
        getPath: (name) => path.join(root, name === 'logs' ? 'logs' : 'data'),
        moveProfile: () => {},
        stayOutOfDock: () => {},
        // macOS never asks these to open anything.
        onOpen: () => {},
        onActive: () => {},
        whenReady: async () => {},
        onWillQuit: (listener) => {
          willQuit = listener;
        },
        exit: (code) => exits.push(code),
      },
      compose: (options) =>
        composeCore({
          ...options,
          tempDir: path.join(root, 'temp'),
          feed: null,
          env: {},
        }),
      electron: () => fakeElectron(path.join(root, 'home')),
      tools: oneTool,
      openLog: () => ({ write: () => {}, close: () => {} }),
      route: () => {},
      life: null,
      bundle: null,
    });
  };

  const file = () => coreSocketPath(data, tmpdir(), uid)!;
  const deps = (over: Partial<ReachDeps> = {}): ReachDeps => ({
    file: file(),
    uid,
    packaged: false,
    version: '2.0.0',
    start: runIt,
    verifyServer: () => true,
    appSecret: async () => assert.fail('a development app opened the Keychain'),
    ...over,
  });

  test('is started when nothing answers, and lets the app in', async () => {
    let starts = 0;
    const client = await reachCore(
      deps({
        start: () => {
          starts += 1;
          runIt();
        },
      }),
    );
    clients.push(client);
    assert.equal(starts, 1);
    assert.equal(client.welcome?.principal.kind, 'app');
    assert.ok(client.scopes.includes('downloads'));
    assert.deepEqual(await client.call('dl.list'), []);
  });

  test('turns away a development secret that isn’t its own', async () => {
    await assert.rejects(
      reachCore(deps({ devSecret: async () => 'ab'.repeat(32) })),
      (error: unknown) =>
        error instanceof CoreUnreachable && error.fault === 'refused',
    );
  });

  test('turns away a packaged app’s hello', async () => {
    await assert.rejects(
      reachCore(
        deps({
          packaged: true,
          appSecret: async () => secret,
          devSecret: () =>
            readDevSecret(path.join(path.dirname(file()), DEV_SECRET_FILE)),
        }),
      ),
      (error: unknown) =>
        error instanceof CoreUnreachable && error.fault === 'refused',
    );
  });

  test('a second app finds the running core and starts none', async () => {
    const client = await reachCore(
      deps({ start: () => assert.fail('started a second core') }),
    );
    clients.push(client);
    assert.notEqual(client.welcome?.connection, clients[0].welcome?.connection);
  });
});
