import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { brand } from 'offlane-core/shared/brand';
import {
  agentLoaded,
  agentTarget,
  appOpenedAtLogin,
  CORE_AGENT_LABEL,
  CORE_AGENT_PLIST,
  launchdStartedCoreAt,
  LAUNCHCTL,
  loginKindOf,
  loginMoveOf,
  openAtLogin,
  reloadCoreAgent,
  setOpenAtLogin,
  settleLoginItem,
  startsInBackground,
} from '../../main/loginItem';

type Status = 'not-registered' | 'enabled' | 'requires-approval' | 'not-found';
type Service = 'agentService' | 'mainAppService';
type Asked = { openAtLogin?: boolean; type?: string; serviceName?: string };

/**
 * A stand-in for Electron's app: what macOS answers for the app's own login
 * item and for the core's agent, each kept apart, and what it does when
 * asked to add or remove one.
 */
const fake = (
  statuses: Partial<Record<Service, Status>> = {},
  {
    isPackaged = true,
    wasOpenedAtLogin = false,
    added = 'enabled' as Status,
    removed = 'not-registered' as Status,
    refuse = [] as Service[],
  } = {},
) => {
  const state = {
    status: {
      agentService: 'not-registered',
      mainAppService: 'not-registered',
      ...statuses,
    } as Record<Service, Status>,
    asked: [] as Asked[],
  };
  const serviceOf = (options?: Asked): Service => {
    if (options?.type === 'agentService') {
      // An agent is found only by its plist's name.
      assert.equal(options.serviceName, CORE_AGENT_PLIST);
      return 'agentService';
    }
    return 'mainAppService';
  };
  return {
    state,
    isPackaged,
    getLoginItemSettings: (options?: Asked) => {
      const status = state.status[serviceOf(options)];
      return {
        status,
        openAtLogin: status === 'enabled',
        wasOpenedAtLogin,
        executableWillLaunchAtLogin: false,
        launchItems: [],
      };
    },
    setLoginItemSettings: (settings: Asked) => {
      state.asked.push(settings);
      const service = serviceOf(settings);
      if (refuse.includes(service)) return;
      state.status[service] = settings.openAtLogin ? added : removed;
    },
  };
};

const AGENT = {
  type: 'agentService',
  serviceName: CORE_AGENT_PLIST,
} as const;
const APP = { type: 'mainAppService' } as const;

test('with the core in its own process, its agent starts at login', () => {
  assert.equal(loginKindOf('socket'), 'core');
  assert.equal(loginKindOf('inproc'), 'app');
  assert.equal(CORE_AGENT_PLIST, 'app.offlane.desktop.core.plist');
});

test('how it stands is what macOS says, for the one asked about', () => {
  const app = fake({
    agentService: 'enabled',
    mainAppService: 'requires-approval',
  });
  assert.equal(openAtLogin(app, 'core'), 'on');
  assert.equal(openAtLogin(app, 'app'), 'needs-approval');
  assert.equal(openAtLogin(fake(), 'core'), 'off');
  assert.equal(openAtLogin(fake({ agentService: 'not-found' }), 'core'), 'off');
});

test('in development it is never touched', () => {
  const app = fake({}, { isPackaged: false });
  assert.equal(openAtLogin(app, 'core'), null);
  assert.equal(openAtLogin(app, 'app'), null);
  assert.throws(() => setOpenAtLogin(app, 'core', true), /installed app/);
  assert.equal(
    settleLoginItem(
      fake({ mainAppService: 'enabled' }, { isPackaged: false }),
      'core',
    ),
    null,
  );
  assert.deepEqual(app.state.asked, []);
});

test('turning it on registers the agent; off unregisters it', () => {
  const app = fake();
  setOpenAtLogin(app, 'core', true);
  assert.equal(openAtLogin(app, 'core'), 'on');
  setOpenAtLogin(app, 'core', false);
  assert.equal(openAtLogin(app, 'core'), 'off');
  assert.deepEqual(app.state.asked, [
    { openAtLogin: true, ...AGENT },
    { openAtLogin: false, ...AGENT },
  ]);
  // The app's own login item is left alone.
  assert.equal(app.state.status.mainAppService, 'not-registered');
});

test('with the core in the app, the app itself starts at login, as before', () => {
  const app = fake();
  setOpenAtLogin(app, 'app', true);
  assert.deepEqual(app.state.asked, [{ openAtLogin: true, ...APP }]);
  assert.equal(app.state.status.agentService, 'not-registered');
});

test('macOS may want it approved, which is not a failure', () => {
  const app = fake({}, { added: 'requires-approval' });
  setOpenAtLogin(app, 'core', true);
  assert.equal(openAtLogin(app, 'core'), 'needs-approval');
});

test('a silent refusal is said', () => {
  assert.throws(
    () =>
      setOpenAtLogin(
        fake({ agentService: 'not-found' }, { added: 'not-found' }),
        'core',
        true,
      ),
    /didn’t add/,
  );
  assert.throws(
    () =>
      setOpenAtLogin(
        fake({ agentService: 'enabled' }, { removed: 'enabled' }),
        'core',
        false,
      ),
    /didn’t remove/,
  );
});

test('what moves: the other one, only when it was asked for', () => {
  assert.deepEqual(loginMoveOf('core', { core: 'off', app: 'on' }), {
    from: 'app',
    to: 'core',
  });
  assert.deepEqual(
    loginMoveOf('core', { core: 'off', app: 'needs-approval' }),
    {
      from: 'app',
      to: 'core',
    },
  );
  assert.deepEqual(loginMoveOf('app', { core: 'on', app: 'off' }), {
    from: 'core',
    to: 'app',
  });
  // The other is off: nothing to move, whatever this one is.
  assert.equal(loginMoveOf('core', { core: 'off', app: 'off' }), null);
  assert.equal(loginMoveOf('core', { core: 'on', app: 'off' }), null);
  assert.equal(loginMoveOf('app', { core: 'off', app: 'on' }), null);
});

test('the app’s old login item becomes the agent, once', () => {
  const app = fake({ mainAppService: 'enabled' });
  assert.deepEqual(settleLoginItem(app, 'core'), { from: 'app', to: 'core' });
  assert.equal(app.state.status.agentService, 'enabled');
  assert.equal(app.state.status.mainAppService, 'not-registered');
  // The agent first, so the person's choice is never lost on the way.
  assert.deepEqual(app.state.asked, [
    { openAtLogin: true, ...AGENT },
    { openAtLogin: false, ...APP },
  ]);
  // The next start finds nothing to move.
  assert.equal(settleLoginItem(app, 'core'), null);
  assert.equal(app.state.asked.length, 2);
});

test('with nothing on at login, nothing is registered', () => {
  const app = fake();
  assert.equal(settleLoginItem(app, 'core'), null);
  assert.equal(settleLoginItem(app, 'app'), null);
  assert.deepEqual(app.state.asked, []);
});

test('if macOS won’t take the agent, the app’s login item stays on', () => {
  const app = fake({ mainAppService: 'enabled' }, { refuse: ['agentService'] });
  assert.throws(() => settleLoginItem(app, 'core'), /didn’t add/);
  assert.equal(app.state.status.mainAppService, 'enabled');
  assert.deepEqual(app.state.asked, [{ openAtLogin: true, ...AGENT }]);
});

test('with the core in the app, the agent moves back to the app', () => {
  // Otherwise a core started at login would be a second owner of the data
  // the app's own core holds.
  const app = fake({ agentService: 'enabled' });
  assert.deepEqual(settleLoginItem(app, 'app'), { from: 'core', to: 'app' });
  assert.equal(app.state.status.mainAppService, 'enabled');
  assert.equal(app.state.status.agentService, 'not-registered');
});

test('opened at login by the app’s own item only if it was asked to', () => {
  const opened = { wasOpenedAtLogin: true };
  assert.equal(
    appOpenedAtLogin(fake({ mainAppService: 'enabled' }, opened)),
    true,
  );
  assert.equal(appOpenedAtLogin(fake({ mainAppService: 'enabled' })), false);
  // It was open at logout, and macOS opened it again.
  assert.equal(appOpenedAtLogin(fake({}, opened)), false);
  // The agent's start comes with --background, not this.
  assert.equal(
    appOpenedAtLogin(fake({ agentService: 'enabled' }, opened)),
    false,
  );
  assert.equal(
    appOpenedAtLogin(
      fake({ mainAppService: 'enabled' }, { ...opened, isPackaged: false }),
    ),
    false,
  );
});

test('the agent’s plist starts the app’s own binary as the core, at login', () => {
  const root = path.resolve(__dirname, '../../..');
  const plist = readFileSync(
    path.join(root, 'build', CORE_AGENT_PLIST),
    'utf8',
  );
  /** The string after a key. */
  const after = (key: string) =>
    new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(
      plist,
    )?.[1];
  // The core knows launchd started it by this label.
  assert.equal(after('Label'), CORE_AGENT_PLIST.replace(/\.plist$/, ''));
  assert.equal(after('BundleProgram'), `Contents/MacOS/${brand.productName}`);
  assert.match(
    plist,
    /<key>ProgramArguments<\/key>\s*<array>\s*<string>[^<]+<\/string>\s*<string>--core<\/string>\s*<string>--login<\/string>\s*<\/array>/,
  );
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  // Started again after a crash, never after Stop.
  assert.match(
    plist,
    /<key>KeepAlive<\/key>\s*<dict>\s*<key>SuccessfulExit<\/key>\s*<false\/>\s*<\/dict>/,
  );
  assert.match(
    plist,
    new RegExp(
      `<key>AssociatedBundleIdentifiers</key>\\s*<array>\\s*<string>${brand.appBundleId.replaceAll('.', '\\.')}</string>`,
    ),
  );
  // Packaged where macOS finds an agent the app registers.
  const forge = readFileSync(path.join(root, 'forge.config.mts'), 'utf8');
  assert.match(forge, /'Library',\s*'LaunchAgents'/);
  assert.match(forge, /path\.join\('build', CORE_AGENT_PLIST\)/);
});

test('--background makes no window, nor does the app’s own login item', () => {
  // The core's agent opens the app so at login.
  assert.equal(startsInBackground(['Offlane', '--background'], false), true);
  assert.equal(startsInBackground(['Offlane'], true), true);
  assert.equal(startsInBackground(['Offlane'], false), false);
  // Only the argument itself, not one that begins like it.
  assert.equal(startsInBackground(['Offlane', '--backgrounds'], false), false);
});

test('launchd knows the agent by its plist’s name, in the person’s session', () => {
  assert.equal(CORE_AGENT_LABEL, 'app.offlane.desktop.core');
  assert.equal(agentTarget(501), 'gui/501/app.offlane.desktop.core');
});

test('whether the agent is loaded is what launchctl print says', async () => {
  const ran: [string, string[]][] = [];
  const exits =
    (code: number | null) => async (file: string, args: string[]) => {
      ran.push([file, args]);
      return { code };
    };
  assert.equal(await agentLoaded(501, exits(0)), true);
  assert.equal(await agentLoaded(501, exits(113)), false);
  // Stopped, or not run at all: not known, so nothing is done on a guess.
  assert.equal(await agentLoaded(501, exits(null)), null);
  assert.equal(
    await agentLoaded(501, async () => {
      throw new Error('no launchctl');
    }),
    null,
  );
  assert.deepEqual(ran[0], [
    LAUNCHCTL,
    ['print', 'gui/501/app.offlane.desktop.core'],
  ]);
});

test('an agent on but not loaded is registered again', async () => {
  const app = fake({ agentService: 'enabled' });
  const answers = [false, true];
  assert.equal(
    await reloadCoreAgent(app, async () => answers.shift() ?? null),
    'registered',
  );
  assert.deepEqual(app.state.asked, [{ openAtLogin: true, ...AGENT }]);
  // Said when registering it again didn't load it either.
  const stuck = fake({ agentService: 'enabled' });
  assert.equal(
    await reloadCoreAgent(stuck, async () => false),
    'still-missing',
  );
});

test('an agent loaded, off, waiting for approval or not known is left alone', async () => {
  const loaded = fake({ agentService: 'enabled' });
  assert.equal(await reloadCoreAgent(loaded, async () => true), 'loaded');
  const unknown = fake({ agentService: 'enabled' });
  assert.equal(await reloadCoreAgent(unknown, async () => null), 'unknown');
  for (const status of ['not-registered', 'requires-approval'] as const) {
    const app = fake({ agentService: status });
    assert.equal(
      await reloadCoreAgent(app, async () => assert.fail('looked')),
      'off',
    );
    assert.deepEqual(app.state.asked, []);
  }
  const dev = fake({ agentService: 'enabled' }, { isPackaged: false });
  assert.equal(await reloadCoreAgent(dev, async () => false), 'off');
  for (const app of [loaded, unknown, dev]) {
    assert.deepEqual(app.state.asked, []);
  }
});

test('when launchd was made to start a core is known: as its agent is turned on, only', async () => {
  const since = async (act: () => unknown) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = Date.now();
    await act();
    return (launchdStartedCoreAt() ?? 0) >= before;
  };
  const app = fake();
  assert.equal(await since(() => setOpenAtLogin(app, 'app', true)), false);
  assert.equal(await since(() => setOpenAtLogin(app, 'core', true)), true);
  assert.equal(await since(() => setOpenAtLogin(app, 'core', false)), false);
  const on = fake({ agentService: 'enabled' });
  assert.equal(await since(() => reloadCoreAgent(on, async () => true)), false);
  assert.equal(await since(() => reloadCoreAgent(on, async () => false)), true);
  const old = fake({ mainAppService: 'enabled' });
  assert.equal(await since(() => settleLoginItem(old, 'core')), true);
});
