// SPDX-License-Identifier: GPL-3.0-or-later
// The native launcher beside the app's own: the choice and where it is
// kept, which one a start of the app uses, finding, opening and quitting
// the native one by its whole path, switching so that exactly one holds the
// hotkey, and Settings › Launcher's messages, refused from anywhere else.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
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

import { registerLauncherKindIpc } from '../../../main/launcher/screen/kindIpc';
import {
  kindViewOf,
  NATIVE_LAUNCHER_IN_CONTENTS,
  NativeLauncher,
  nativeLauncherIn,
  pidsOf,
  readLauncherKind,
  type RunResult,
  startPlanOf,
  storedKindOf,
  switchLauncher,
  type SwitchDeps,
  writeLauncherKind,
} from '../../../main/launcher/screen/nativeLauncher';
import {
  LAUNCHER_KIND_IPC,
  type LauncherKind,
  launcherKindOf,
} from '../../../shared/launcherKind';

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'native-launcher-')));
after(() => rmSync(temp, { recursive: true, force: true }));

const APP = '/Applications/Offlane.app';
const BUNDLE = path.join(APP, 'Contents', NATIVE_LAUNCHER_IN_CONTENTS);
const PROGRAM = path.join(BUNDLE, 'Contents', 'MacOS', 'Offlane Launcher');

describe('the choice', () => {
  test('Classic unless the file says Native, exactly', () => {
    assert.equal(storedKindOf(null), 'classic');
    assert.equal(storedKindOf(''), 'classic');
    assert.equal(storedKindOf('native'), 'native');
    assert.equal(storedKindOf('native\n'), 'native');
    assert.equal(storedKindOf('Native'), 'classic');
    assert.equal(storedKindOf('native please'), 'classic');
    assert.equal(storedKindOf('classic'), 'classic');
  });

  test('kept in a file only the person can read, and read back', () => {
    const file = path.join(temp, 'kind');
    assert.equal(readLauncherKind(file), 'classic');
    writeLauncherKind(file, 'native');
    assert.equal(readLauncherKind(file), 'native');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    writeLauncherKind(file, 'classic');
    assert.equal(readFileSync(file, 'utf8'), 'classic');
  });

  test('a file that is a link isn’t followed', () => {
    const real = path.join(temp, 'elsewhere');
    writeFileSync(real, 'native');
    const link = path.join(temp, 'linked-kind');
    symlinkSync(real, link);
    assert.equal(readLauncherKind(link), 'classic');
  });

  test('the page may name one of the two, nothing else', () => {
    assert.equal(launcherKindOf('classic'), 'classic');
    assert.equal(launcherKindOf('native'), 'native');
    for (const raw of [
      'Native',
      '',
      null,
      undefined,
      1,
      true,
      {},
      ['native'],
    ]) {
      assert.throws(() => launcherKindOf(raw), /Invalid request/);
    }
  });

  test('Settings shows it only where the native launcher is', () => {
    assert.deepEqual(kindViewOf('native', true), {
      kind: 'native',
      offered: true,
    });
    assert.deepEqual(kindViewOf('native', false), {
      kind: 'classic',
      offered: false,
    });
  });
});

describe('where the native launcher is', () => {
  const dirs =
    (...present: string[]) =>
    (folder: string) =>
      present.includes(folder);

  test('inside the running Offlane.app', () => {
    assert.equal(
      nativeLauncherIn(
        path.join(APP, 'Contents', 'MacOS', 'Offlane'),
        dirs(BUNDLE),
      ),
      BUNDLE,
    );
  });

  test('none in a build without it, in development, or from a relative path', () => {
    const exec = path.join(APP, 'Contents', 'MacOS', 'Offlane');
    assert.equal(nativeLauncherIn(exec, dirs()), null);
    assert.equal(
      nativeLauncherIn(
        '/repo/node_modules/electron/dist/electron',
        dirs(BUNDLE),
      ),
      null,
    );
    assert.equal(
      nativeLauncherIn('Offlane.app/Contents/MacOS/Offlane', () => true),
      null,
    );
  });
});

describe('what a start of the app does', () => {
  test('off by default: the app’s own launcher, and the app stays', () => {
    for (const background of [false, true]) {
      assert.deepEqual(
        startPlanOf({
          kind: readLauncherKind(path.join(temp, 'none')),
          offered: true,
          background,
        }),
        { native: false, quitApp: false },
      );
    }
  });

  test('chosen, but not in this copy: the app’s own', () => {
    assert.deepEqual(
      startPlanOf({ kind: 'native', offered: false, background: true }),
      { native: false, quitApp: false },
    );
  });

  test('chosen: the native one; started at login, the app then goes', () => {
    assert.deepEqual(
      startPlanOf({ kind: 'native', offered: true, background: false }),
      { native: true, quitApp: false },
    );
    assert.deepEqual(
      startPlanOf({ kind: 'native', offered: true, background: true }),
      { native: true, quitApp: true },
    );
  });
});

/** Processes as pgrep would see them, and the programs run. */
function fakeMac(given: { running?: number[]; startsOnOpen?: boolean } = {}) {
  const state = {
    running: [...(given.running ?? [])],
    ran: [] as { file: string; args: string[] }[],
    killed: [] as number[],
    /** pids that ignore SIGTERM. */
    stubborn: new Set<number>(),
    openCode: 0,
    pgrepCode: null as number | null,
  };
  const launcher = new NativeLauncher({
    bundle: BUNDLE,
    uid: 501,
    run: async (file, args): Promise<RunResult> => {
      state.ran.push({ file, args });
      if (file === '/usr/bin/pgrep') {
        if (state.pgrepCode !== null)
          return { code: state.pgrepCode, stdout: '' };
        return state.running.length > 0
          ? { code: 0, stdout: `${state.running.join('\n')}\n` }
          : { code: 1, stdout: '' };
      }
      if (file === '/usr/bin/open') {
        if (state.openCode === 0 && given.startsOnOpen !== false) {
          state.running.push(900);
        }
        return { code: state.openCode, stdout: '' };
      }
      throw new Error(`unexpected ${file}`);
    },
    kill: (pid) => {
      state.killed.push(pid);
      if (!state.stubborn.has(pid)) {
        state.running = state.running.filter((one) => one !== pid);
      }
    },
    wait: async () => {},
  });
  const opens = () => state.ran.filter(({ file }) => file === '/usr/bin/open');
  return { launcher, state, opens };
}

describe('finding the native launcher', () => {
  test('only the person’s own processes, matched by the whole path', async () => {
    const { launcher, state } = fakeMac({ running: [812] });
    assert.deepEqual(await launcher.pids(), [812]);
    const [{ file, args }] = state.ran;
    assert.equal(file, '/usr/bin/pgrep');
    assert.deepEqual(args.slice(0, 3), ['-U', '501', '-f']);
    // pgrep's pattern is an extended regular expression, as JavaScript's.
    const pattern = new RegExp(args[3]!);
    assert.ok(pattern.test(PROGRAM));
    assert.ok(pattern.test(`${PROGRAM} --some-argument`));
    // Not another copy, a program of the same name elsewhere, or a longer
    // name beside it.
    assert.ok(!pattern.test(PROGRAM.replace('/Applications/', '/Users/a/')));
    assert.ok(!pattern.test('/tmp/Offlane Launcher'));
    assert.ok(!pattern.test(`${PROGRAM}2`));
    assert.ok(!pattern.test(PROGRAM.replace('Offlane.app', 'OfflaneXapp')));
  });

  test('none running, or pgrep failing', async () => {
    const { launcher, state } = fakeMac();
    assert.equal(await launcher.running(), false);
    state.pgrepCode = 2;
    await assert.rejects(launcher.running(), /couldn’t see/);
  });

  test('only whole process ids are taken from pgrep', () => {
    assert.deepEqual(
      pidsOf('12\n 34 \n\nabc\n-5\n1\n0\n99999999999\n7x\n'),
      [12, 34],
    );
  });
});

describe('opening and quitting it', () => {
  test('opened in the background, and waited for', async () => {
    const { launcher, opens } = fakeMac();
    await launcher.open();
    assert.deepEqual(opens(), [
      { file: '/usr/bin/open', args: ['-g', BUNDLE] },
    ]);
    assert.equal(await launcher.running(), true);
  });

  test('running already: not opened again', async () => {
    const { launcher, opens } = fakeMac({ running: [812] });
    await launcher.open();
    assert.deepEqual(opens(), []);
  });

  test('one that can’t be opened, or doesn’t start, is said so', async () => {
    const failing = fakeMac();
    failing.state.openCode = 1;
    await assert.rejects(failing.launcher.open(), /couldn’t be opened/);
    const silent = fakeMac({ startsOnOpen: false });
    await assert.rejects(silent.launcher.open(), /didn’t start/);
  });

  test('quit: each of its processes asked to stop, and waited for', async () => {
    const { launcher, state } = fakeMac({ running: [812, 813] });
    await launcher.quit();
    assert.deepEqual(state.killed, [812, 813]);
    assert.equal(await launcher.running(), false);
  });

  test('not running: nothing is signalled', async () => {
    const { launcher, state } = fakeMac();
    await launcher.quit();
    assert.deepEqual(state.killed, []);
  });

  test('one that won’t go is said so', async () => {
    const { launcher, state } = fakeMac({ running: [812] });
    state.stubborn.add(812);
    await assert.rejects(launcher.quit(), /didn’t quit/);
  });
});

/** The switch's surroundings, noting what was done in order. */
function fakeSwitch(
  given: {
    inUse?: LauncherKind;
    native?: boolean;
    opens?: boolean;
    quits?: boolean;
    saves?: boolean;
  } = {},
) {
  const done: string[] = [];
  let inUse: LauncherKind = given.inUse ?? 'classic';
  const deps: SwitchDeps = {
    native:
      given.native === false
        ? null
        : {
            open: async () => {
              done.push('open');
              if (given.opens === false) throw new Error('won’t open');
            },
            quit: async () => {
              done.push('quit');
              if (given.quits === false) throw new Error('won’t quit');
            },
          },
    screen: {
      standDown: () => void done.push('standDown'),
      stepIn: async () => void done.push('stepIn'),
    },
    inUse: () => inUse,
    save: (kind) => {
      if (given.saves === false) throw new Error('can’t write');
      done.push(`save:${kind}`);
      inUse = kind;
    },
    log: (line) => void done.push(`log:${line.slice(0, 20)}`),
  };
  return { deps, done, inUse: () => inUse };
}

describe('switching', () => {
  test('to Native: the app’s panel lets go before the native one starts', async () => {
    const { deps, done, inUse } = fakeSwitch();
    await switchLauncher('native', deps);
    assert.deepEqual(done, ['save:native', 'standDown', 'open']);
    assert.equal(inUse(), 'native');
  });

  test('to Classic: the native one quits before the app’s panel steps in', async () => {
    const { deps, done, inUse } = fakeSwitch({ inUse: 'native' });
    await switchLauncher('classic', deps);
    assert.deepEqual(done, ['save:classic', 'quit', 'stepIn']);
    assert.equal(inUse(), 'classic');
  });

  test('to Classic, the native one not going: the app’s panel still takes it', async () => {
    const { deps, done } = fakeSwitch({ inUse: 'native', quits: false });
    await switchLauncher('classic', deps);
    assert.equal(done.at(-1), 'stepIn');
  });

  test('refused where there is no native launcher: nothing changes', async () => {
    const { deps, done, inUse } = fakeSwitch({ native: false });
    await assert.rejects(switchLauncher('native', deps), /doesn’t have/);
    assert.deepEqual(done, []);
    assert.equal(inUse(), 'classic');
  });

  test('a choice that can’t be kept changes nothing', async () => {
    const { deps, done } = fakeSwitch({ saves: false });
    await assert.rejects(switchLauncher('native', deps), /can’t write/);
    assert.deepEqual(done, []);
  });

  test('a native launcher that won’t start: the app’s own is back, and it is said', async () => {
    const { deps, done, inUse } = fakeSwitch({ opens: false });
    await assert.rejects(switchLauncher('native', deps), /won’t open/);
    assert.deepEqual(done, [
      'save:native',
      'standDown',
      'open',
      'save:classic',
      'quit',
      'stepIn',
    ]);
    assert.equal(inUse(), 'classic');
  });

  test('choosing the one in use changes nothing', async () => {
    const classic = fakeSwitch();
    await switchLauncher('classic', classic.deps);
    assert.deepEqual(classic.done, []);
    const native = fakeSwitch({ inUse: 'native' });
    await switchLauncher('native', native.deps);
    // Only made sure it runs.
    assert.deepEqual(native.done, ['open']);
  });
});

describe('Settings › Launcher’s messages', () => {
  function registered(choose: (kind: LauncherKind) => Promise<void>) {
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => unknown
    >();
    let inUse: LauncherKind = 'classic';
    registerLauncherKindIpc({
      ipcMain: {
        handle: (
          channel: string,
          fn: (event: unknown, ...args: unknown[]) => unknown,
        ) => void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      view: () => kindViewOf(inUse, true),
      choose: async (kind) => {
        await choose(kind);
        inUse = kind;
      },
    });
    const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
    return {
      get: handlers.get(LAUNCHER_KIND_IPC.get)!,
      set: handlers.get(LAUNCHER_KIND_IPC.set)!,
      main: from('app://bundle/main_window/'),
      launcherPage: from('app://bundle/launcher_window/'),
      elsewhere: from('https://example.com/'),
    };
  }

  test('the main window switches, and is told how it then stands', async () => {
    const chosen: LauncherKind[] = [];
    const ipc = registered(async (kind) => void chosen.push(kind));
    assert.deepEqual(await ipc.get(ipc.main), {
      ok: true,
      value: { kind: 'classic', offered: true },
    });
    assert.deepEqual(await ipc.set(ipc.main, 'native'), {
      ok: true,
      value: { kind: 'native', offered: true },
    });
    assert.deepEqual(chosen, ['native']);
  });

  test('refused from any other page, and for anything but the two names', async () => {
    const chosen: LauncherKind[] = [];
    const ipc = registered(async (kind) => void chosen.push(kind));
    for (const page of [ipc.elsewhere, ipc.launcherPage]) {
      const answer = (await ipc.set(page, 'native')) as { ok: boolean };
      assert.equal(answer.ok, false);
      assert.equal(((await ipc.get(page)) as { ok: boolean }).ok, false);
    }
    for (const raw of ['Native', 'electron', 1, null, { kind: 'native' }]) {
      const answer = (await ipc.set(ipc.main, raw)) as { ok: boolean };
      assert.equal(answer.ok, false);
    }
    assert.deepEqual(chosen, []);
  });

  test('a second switch while one is under way is refused', async () => {
    let finish = () => {};
    const ipc = registered(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const first = ipc.set(ipc.main, 'native');
    const second = (await ipc.set(ipc.main, 'classic')) as {
      ok: boolean;
      error?: { message: string };
    };
    assert.equal(second.ok, false);
    assert.match(second.error!.message, /already/);
    finish();
    assert.equal(((await first) as { ok: boolean }).ok, true);
  });
});
