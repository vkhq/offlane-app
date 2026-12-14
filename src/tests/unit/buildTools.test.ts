// SPDX-License-Identifier: GPL-3.0-or-later
// The development tools that package.json's overrides move past a major
// version their parent asks for: node-gyp under @electron/rebuild, the
// websocket driver and uuid under the dev server's SockJS, and css-what under
// the selector engine that prints webpack's template errors. Each is driven
// here the way its parent drives it, so that an override that no longer fits
// fails here rather than in the middle of packaging or of a dev session.
// Everything runs against this machine only: the downloads come from a
// server on 127.0.0.1.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const root = path.resolve(__dirname, '..', '..', '..');
const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'build-tools-')));
after(() => rmSync(temp, { recursive: true, force: true }));

/** The folder of the copy of each named package that the one before it
 *  gets, found the way Node finds it. Some of these packages don't export
 *  their package.json, so the folders are looked for rather than resolved. */
const packageDir = (...chain: string[]) => {
  let found = root;
  for (const name of chain) {
    let dir = found;
    while (!existsSync(path.join(dir, 'node_modules', name, 'package.json'))) {
      const up = path.dirname(dir);
      assert.notEqual(up, dir, `${name} isn't installed for ${found}`);
      dir = up;
    }
    found = path.join(dir, 'node_modules', name);
  }
  return found;
};

/** A require that resolves as the last named package does, so the copy
 *  found is the one that package gets, overridden or not. */
const requireFrom = (...chain: string[]) =>
  createRequire(path.join(packageDir(...chain), 'package.json'));

/** Serves the given files, each under its path, and nothing else. */
const serve = async (files: Map<string, Buffer>) => {
  const server = createServer((request, response) => {
    const body = files.get(request.url ?? '');
    response.writeHead(body ? 200 : 404).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
};

const portOf = (server: Server) => (server.address() as AddressInfo).port;

const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });

describe('node-gyp under @electron/rebuild', () => {
  const version = '44.12.2';

  /** A headers archive shaped like Electron's: a top folder, the headers and
   *  gyp files that node-gyp keeps, and a file it must leave out. */
  const headersArchive = () => {
    const source = path.join(temp, 'headers-source');
    const top = path.join(source, `node-v${version}`);
    mkdirSync(path.join(top, 'include', 'node'), { recursive: true });
    writeFileSync(
      path.join(top, 'include', 'node', 'node.h'),
      '#define FAKE 1\n',
    );
    writeFileSync(path.join(top, 'include', 'node', 'common.gypi'), '{}\n');
    writeFileSync(path.join(top, 'README.md'), 'not a header\n');
    const file = path.join(temp, 'headers.tar.gz');
    // macOS's tar would otherwise add a ._ entry for each file's metadata.
    execFileSync('tar', ['-czf', file, '-C', source, `node-v${version}`], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    return readFileSync(file);
  };

  /** Runs node-gyp's install in @electron/rebuild's own worker, with the
   *  arguments the rebuilder gives it, and resolves with the exit code. */
  const install = (distUrl: string, devDir: string) => {
    const worker = path.join(
      packageDir('@electron-forge/core-utils', '@electron/rebuild'),
      'lib',
      'module-type',
      'node-gyp',
      'worker.js',
    );
    assert.ok(existsSync(worker), `no rebuild worker at ${worker}`);
    // Only the local server is reached, never through a proxy, and npm's
    // settings (a tarball, a headers folder) can't steer node-gyp elsewhere.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !/proxy/i.test(key) && !/^npm_config_/i.test(key),
      ),
    );
    const child = fork(worker, { cwd: temp, env, stdio: 'pipe' });
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => (output += chunk));
    child.stderr?.on('data', (chunk: Buffer) => (output += chunk));
    child.send({
      nodeGypArgs: [
        'node',
        'node-gyp',
        'install',
        '--runtime=electron',
        `--target=${version}`,
        `--dist-url=${distUrl}`,
        '--silent',
      ],
      extraNodeGypArgs: [],
      devDir,
    });
    return new Promise<{ code: number | null; output: string }>((resolve) =>
      child.on('exit', (code) => resolve({ code, output })),
    );
  };

  const filesFor = (archive: Buffer, checksum: string) => {
    const name = `node-v${version}-headers.tar.gz`;
    return new Map([
      [`/v${version}/${name}`, archive],
      [`/v${version}/SHASUMS256.txt`, Buffer.from(`${checksum}  ${name}\n`)],
    ]);
  };

  test('downloads, checks and unpacks the headers', async () => {
    const archive = headersArchive();
    const checksum = createHash('sha256').update(archive).digest('hex');
    const server = await serve(filesFor(archive, checksum));
    const devDir = path.join(temp, 'gyp-good');
    try {
      const { code, output } = await install(
        `http://127.0.0.1:${portOf(server)}`,
        devDir,
      );
      assert.equal(code, 0, output);
    } finally {
      await close(server);
    }
    const installed = path.join(devDir, version);
    assert.equal(
      readFileSync(path.join(installed, 'include', 'node', 'node.h'), 'utf8'),
      '#define FAKE 1\n',
    );
    assert.ok(
      existsSync(path.join(installed, 'include', 'node', 'common.gypi')),
    );
    assert.ok(existsSync(path.join(installed, 'installVersion')));
    assert.ok(!existsSync(path.join(installed, 'README.md')));
  });

  test('refuses headers whose checksum does not match', async () => {
    const archive = headersArchive();
    const server = await serve(filesFor(archive, '0'.repeat(64)));
    const devDir = path.join(temp, 'gyp-bad');
    try {
      const { code } = await install(
        `http://127.0.0.1:${portOf(server)}`,
        devDir,
      );
      assert.notEqual(code, 0);
    } finally {
      await close(server);
    }
    assert.ok(!existsSync(path.join(devDir, version, 'include')));
  });
});

describe("the dev server's SockJS", () => {
  test('answers over a WebSocket and names the connection', async () => {
    const sockjs = requireFrom(
      '@electron-forge/plugin-webpack',
      'webpack-dev-server',
    )('sockjs') as {
      createServer: (options: object) => {
        on: (
          event: 'connection',
          listener: (connection: {
            id: string;
            on: (event: 'data', listener: (message: string) => void) => void;
            write: (message: string) => void;
          }) => void,
        ) => void;
        installHandlers: (server: Server, options: object) => void;
      };
    };
    const ids: string[] = [];
    const echo = sockjs.createServer({ log: () => {} });
    echo.on('connection', (connection) => {
      ids.push(connection.id);
      connection.on('data', (message) => connection.write(`echo ${message}`));
    });
    const server = await serve(new Map());
    // SockJS takes the requests under its prefix before the file server.
    server.removeAllListeners('request');
    echo.installHandlers(server, { prefix: '/sock' });
    try {
      const socket = new WebSocket(
        `ws://127.0.0.1:${portOf(server)}/sock/websocket`,
      );
      const reply = await new Promise<string>((resolve, reject) => {
        socket.addEventListener('open', () => socket.send('hello'));
        socket.addEventListener('message', (event) =>
          resolve(String(event.data)),
        );
        socket.addEventListener('error', () =>
          reject(new Error('the WebSocket failed')),
        );
      });
      socket.close();
      assert.equal(reply, 'echo hello');
    } finally {
      await close(server);
    }
    assert.equal(ids.length, 1);
    assert.match(
      ids[0],
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("the error page's selectors", () => {
  test('pretty-error still styles an error by its selectors', () => {
    const PrettyError = requireFrom(
      '@electron-forge/plugin-webpack',
      'html-webpack-plugin',
    )('pretty-error') as {
      new (): {
        withoutColors: () => void;
        appendStyle: (style: object) => void;
        render: (error: Error) => string;
      };
    };
    const pretty = new PrettyError();
    pretty.withoutColors();
    const error = new Error('template failed');
    const plain = pretty.render(error);
    assert.match(plain, /buildTools\.test/);
    // A child and a descendant selector, each parsed by css-what: the
    // message moves right and the stack trace goes.
    pretty.appendStyle({
      'pretty-error > header > message': { marginLeft: 5 },
      'pretty-error trace': { display: 'none' },
    });
    const styled = pretty.render(error);
    const gap = (text: string) =>
      /Error:( +)template failed/.exec(text)?.[1].length ?? 0;
    assert.ok(gap(plain) > 0);
    assert.ok(gap(styled) > gap(plain), styled);
    assert.doesNotMatch(styled, /buildTools\.test/);
  });

  test('the selector engine matches what it parses', () => {
    const renderkid = requireFrom(
      '@electron-forge/plugin-webpack',
      'html-webpack-plugin',
      'pretty-error',
      'renderkid',
    );
    const { selectAll } = renderkid('css-select') as {
      selectAll: (selector: string, nodes: unknown) => { name: string }[];
    };
    const { parseDocument } = renderkid('htmlparser2') as {
      parseDocument: (html: string) => unknown;
    };
    const document = parseDocument(
      '<a><b class="x"></b><c><b class="x"></b></c><b></b></a>',
    );
    assert.equal(selectAll('a > b.x', document).length, 1);
    assert.equal(selectAll('a b.x', document).length, 2);
    assert.equal(selectAll('b:not(.x)', document).length, 1);
  });
});

describe('the packaging tools', () => {
  test('load with the overridden packages', async () => {
    for (const name of [
      '@electron-forge/core',
      '@electron-forge/plugin-webpack',
      '@electron/rebuild',
    ]) {
      await assert.doesNotReject(import(name), name);
    }
  });
});
