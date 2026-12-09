// SPDX-License-Identifier: GPL-3.0-or-later
// The person's Offlane account, between the main window's page and the
// core: who may ask for what, which addresses are opened in the browser,
// what a page is told, and what a sign-in link does.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import { ACCOUNT_TOPIC } from 'offlane-core/shared/account/api';
import type { CallOutcome } from 'offlane-core/shared/core/errors';
import {
  browserAddress,
  finishLink,
  HOSTING_BASES,
  hostingBaseOf,
  registerAccountIpc,
} from '../../main/account';
import {
  appContext,
  type MethodTable,
  pageGuard,
} from '../../main/ipc/adapter';
import { parseDeepLink } from '../../main/deepLink';
import { channelOf, PAGE_CHANNELS, PAGE_EVENTS } from '../../main/ipc/pages';
import { sidebarAccount } from '../../renderer/settings/account/view';
import {
  ACCOUNT_IPC,
  accountStateOf,
  LINK_EXPIRED_TEXT,
} from '../../shared/account';
import { builtCore, builtCoreDir, fakeElectron, oneTool } from './builtCore';

const origin = 'app://bundle/main_window';
const launcherOrigin = 'app://bundle/launcher_window';
const base = HOSTING_BASES.staging;
const signInPage = `${base}/sign-in?state=s&challenge=c&v=2`;
const accountPage = `${base}/account`;

const signedIn = {
  kind: 'signedIn',
  user: {
    uid: 'uid-1',
    email: 'person@example.com',
    name: 'A Person',
    emailVerified: true,
  },
  plan: 'free',
  checkedAt: 1_700_000_000_000,
  problem: null,
} as const;

/** The channels a page sends, and not those main tells it. */
const SENT = [
  ACCOUNT_IPC.get,
  ACCOUNT_IPC.signIn,
  ACCOUNT_IPC.cancelSignIn,
  ACCOUNT_IPC.signOut,
  ACCOUNT_IPC.refresh,
  ACCOUNT_IPC.manage,
];

type Asked = { method: string; params: unknown };

/** The core's methods, answering from a table and noting what was asked.
 *  A method the table lacks is refused, as the core refuses one. */
function fakeCore(answers: Record<string, unknown>) {
  const asked: Asked[] = [];
  const registry: MethodTable = {
    has: () => true,
    call: async (method, _ctx, params): Promise<CallOutcome> => {
      asked.push({ method, params });
      if (!Object.hasOwn(answers, method)) {
        return { error: { code: -32000, message: 'Refused' } } as CallOutcome;
      }
      return { result: answers[method] };
    },
  };
  return { asked, registry };
}

type Handler = (event: unknown, ...args: unknown[]) => unknown;
type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

/** The handlers as main registers them, behind the guard main puts before
 *  every channel, and a page to call them from. */
function setup(
  answers: Record<string, unknown>,
  open: (address: string) => Promise<void> = async () => {},
) {
  const core = fakeCore(answers);
  const handlers = new Map<string, Handler>();
  const opened: string[] = [];
  registerAccountIpc({
    ipcMain: pageGuard(
      {
        handle: (channel: string, handler: Handler) =>
          void handlers.set(channel, handler),
        on: () => undefined as never,
      } as never,
      {
        main: origin,
        launcher: launcherOrigin,
        pad: 'app://bundle/pad_window',
      },
    ),
    appOrigin: origin,
    registry: core.registry,
    hostingBase: base,
    openExternal: async (address) => {
      opened.push(address);
      await open(address);
    },
  });
  const invoke = (channel: string, args: unknown[] = [], url = `${origin}/`) =>
    handlers.get(channel)!(
      { senderFrame: { url }, sender: { id: 7 } },
      ...args,
    ) as Promise<Answer>;
  return { ...core, handlers, opened, invoke };
}

const methods = (asked: Asked[]) => asked.map(({ method }) => method);

describe('who may ask about the account', () => {
  test('each channel is the main window’s, and names its method', () => {
    const named: Record<string, string> = {
      [ACCOUNT_IPC.get]: 'account.get',
      [ACCOUNT_IPC.signIn]: 'account.signIn',
      [ACCOUNT_IPC.cancelSignIn]: 'account.cancelSignIn',
      [ACCOUNT_IPC.signOut]: 'account.signOut',
      [ACCOUNT_IPC.refresh]: 'account.refresh',
      [ACCOUNT_IPC.manage]: 'account.manageUrl',
    };
    assert.deepEqual(Object.keys(named).sort(), [...SENT].sort());
    for (const channel of SENT) {
      assert.deepEqual(channelOf(channel), {
        page: 'main',
        method: named[channel],
      });
    }
  });

  test('the state, and a link that wasn’t taken, are told to the main window only', () => {
    assert.equal(ACCOUNT_IPC.changed, ACCOUNT_TOPIC);
    assert.equal(PAGE_EVENTS[ACCOUNT_IPC.changed], 'main');
    assert.equal(PAGE_EVENTS[ACCOUNT_IPC.linkExpired], 'main');
    assert.equal(channelOf(ACCOUNT_IPC.changed), undefined);
    assert.equal(channelOf(ACCOUNT_IPC.linkExpired), undefined);
  });

  test('every channel there is has a handler, and no other is registered', () => {
    const { handlers } = setup({});
    assert.deepEqual([...handlers.keys()].sort(), [...SENT].sort());
  });

  test('the launcher’s page is refused each one, and the core is not asked', async () => {
    const { invoke, asked, opened } = setup({
      'account.get': signedIn,
      'account.refresh': signedIn,
      'account.signIn': { url: signInPage },
      'account.cancelSignIn': {},
      'account.signOut': {},
      'account.manageUrl': { url: accountPage },
    });
    const strangers = [
      `${launcherOrigin}/index.html`,
      'https://example.com/',
      `${origin}2/`,
      '',
    ];
    for (const channel of SENT) {
      for (const url of strangers) {
        assert.deepEqual(await invoke(channel, [], url), {
          ok: false,
          error: { message: 'Forbidden' },
        });
      }
    }
    assert.deepEqual(asked, []);
    assert.deepEqual(opened, []);
  });

  test('no page can finish a sign-in', async () => {
    // No channel names the method, for either page.
    for (const [channel, { method }] of Object.entries(PAGE_CHANNELS)) {
      assert.notEqual(method, 'account.finishSignIn', channel);
    }
    // No preload speaks of it, so no page is handed a way to it.
    const preloads = path.resolve(__dirname, '../../preload');
    for (const file of readdirSync(preloads)) {
      const text = readFileSync(path.join(preloads, file), 'utf8');
      assert.doesNotMatch(text, /finishSignIn/i, file);
    }
    // Whatever the main window's page sends, a code and state among it,
    // the handlers never ask the core to finish one.
    const { invoke, asked } = setup({
      'account.get': { kind: 'signingIn', since: 1 },
      'account.refresh': { kind: 'signingIn', since: 1 },
      'account.signIn': { url: signInPage },
      'account.cancelSignIn': {},
      'account.signOut': {},
      'account.manageUrl': { url: accountPage },
      'account.finishSignIn': {},
    });
    const link = { code: 'c'.repeat(32), state: 's'.repeat(32) };
    for (const channel of SENT) {
      await invoke(channel, [link, 'account.finishSignIn']);
    }
    assert.equal(methods(asked).includes('account.finishSignIn'), false);
    // And what it sent went no further: every method was asked with nothing.
    for (const { params } of asked) assert.equal(params, undefined);
  });
});

describe('the pages opened in the browser', () => {
  test('Offlane’s own sign-in and account pages are opened', () => {
    assert.equal(browserAddress(signInPage, base, 'sign-in'), signInPage);
    assert.equal(browserAddress(accountPage, base, 'account'), accountPage);
  });

  test('they are on the website, by project', () => {
    assert.equal(HOSTING_BASES.prod, 'https://www.offlane.app');
    assert.equal(HOSTING_BASES.staging, 'https://staging.offlane.app');
    const prodPage = 'https://www.offlane.app/sign-in?state=s&challenge=c&v=2';
    const prod = HOSTING_BASES.prod;
    assert.equal(browserAddress(prodPage, prod, 'sign-in'), prodPage);
    assert.equal(
      browserAddress('https://www.offlane.app/account', prod, 'account'),
      'https://www.offlane.app/account',
    );
  });

  test('no address of the old pages is left in the app’s code', () => {
    // An old address left anywhere would be one the app could still be
    // told to trust, or send someone to.
    const src = path.resolve(__dirname, '../..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' });
    const here = path.relative(src, __filename);
    let read = 0;
    for (const file of files) {
      if (!/\.(ts|tsx|js|mjs|cjs|json|html|css)$/.test(file)) continue;
      if (file === here) continue;
      const text = readFileSync(path.join(src, file), 'utf8');
      assert.doesNotMatch(text, /\.web\.app\b/, file);
      read += 1;
    }
    assert.ok(read > 0);
  });

  test('anything else is not', () => {
    const others: unknown[] = [
      // Another site, however much it looks like ours.
      'https://example.com/sign-in?state=s',
      `${base}.example.com/sign-in?state=s`,
      `${base}@example.com/sign-in?state=s`,
      'https://someone:secret@staging.offlane.app/sign-in',
      'https://staging.offlane.app:8443/sign-in',
      'https://sub.staging.offlane.app/sign-in',
      'https://offlane.app/sign-in?state=s',
      // The other project's pages, which this run isn't built for.
      `${HOSTING_BASES.prod}/sign-in?state=s`,
      // The pages where they were before, on the old host and on this one.
      // An older core's address is not opened, however it is written.
      'https://offlane-staging.web.app/desktop/sign-in?state=s',
      'https://offlane-staging.web.app/sign-in?state=s',
      `${base}/desktop/sign-in?state=s&challenge=c&v=2`,
      `${base}/desktop/sign-in`,
      `${base}/desktop/account`,
      // Not https, or not an address of the web at all.
      'http://staging.offlane.app/sign-in?state=s',
      'file:///sign-in',
      'offlane://auth?code=x&state=y',
      'javascript:alert(1)',
      '/sign-in',
      '',
      // Ours, but another page.
      base,
      `${base}/`,
      `${base}/sign-in/`,
      `${base}/sign-in/more`,
      `${base}/sign-in/x`,
      `${base}/sign-in/x?state=s&challenge=c&v=2`,
      `${base}/sign-in/../../elsewhere`,
      `${base}/sign-in#fragment`,
      `${base}/Sign-In`,
      `${base}/sign-out`,
      `${base}//example.com/sign-in`,
      `${base}/account`,
      // Not text, or far too long.
      null,
      undefined,
      42,
      { url: signInPage },
      [signInPage],
      `${signInPage}&x=${'x'.repeat(4000)}`,
    ];
    for (const raw of others) {
      assert.equal(browserAddress(raw, base, 'sign-in'), null, String(raw));
    }
    // Each page only where it was asked for, and only at its own path.
    assert.equal(browserAddress(accountPage, base, 'sign-in'), null);
    assert.equal(browserAddress(signInPage, base, 'account'), null);
    for (const raw of [
      `${base}/account/`,
      `${base}/account/more`,
      `${base}/account#fragment`,
      `${base}/desktop/account`,
      `${base}/sign-in/x`,
      `${HOSTING_BASES.prod}/account`,
      'https://offlane-staging.web.app/account',
    ]) {
      assert.equal(browserAddress(raw, base, 'account'), null, raw);
    }
    // A base that is no address opens nothing.
    assert.equal(browserAddress(signInPage, '', 'sign-in'), null);
  });

  test('the base is the build’s, unless one is named', () => {
    assert.equal(hostingBaseOf(true, {}), HOSTING_BASES.prod);
    assert.equal(hostingBaseOf(false, {}), HOSTING_BASES.staging);
    assert.equal(
      hostingBaseOf(true, { OFFLANE_CLOUD: 'staging' }),
      HOSTING_BASES.staging,
    );
    assert.equal(
      hostingBaseOf(false, { OFFLANE_CLOUD: 'prod' }),
      HOSTING_BASES.prod,
    );
    // A name that is neither is not a choice.
    for (const name of ['', 'PROD', 'production', 'https://example.com']) {
      assert.equal(
        hostingBaseOf(true, { OFFLANE_CLOUD: name }),
        HOSTING_BASES.prod,
      );
      assert.equal(
        hostingBaseOf(false, { OFFLANE_CLOUD: name }),
        HOSTING_BASES.staging,
      );
    }
  });

  test('the pages the shipped core gives are ones the app opens', async () => {
    // The core chooses its project by the same names; were its addresses
    // to change, the app would open neither page, and this says so. Cores
    // before 1.13.0 give the old addresses, which the app no longer opens:
    // until the app pins one that gives the website's, this checks that the
    // old ones are refused, and from then on that the new ones are opened.
    const { version } = JSON.parse(
      readFileSync(path.join(builtCoreDir, '../package.json'), 'utf8'),
    ) as { version: string };
    const [major, minor] = version.split('.').map(Number);
    const onWebsite = major > 1 || (major === 1 && minor >= 13);
    for (const cloud of ['staging', 'prod'] as const) {
      const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
      const env = { OFFLANE_CLOUD: cloud, OFFLANE_ACCOUNTS: '1' };
      const core = builtCore().composeCore({
        dataRoot: path.join(root, 'data'),
        isPackaged: false,
        target: 'mac-arm64',
        electron: fakeElectron(path.join(root, 'home')),
        tools: oneTool(),
        launcher: false,
        pageOpen: () => true,
        tempDir: path.join(root, 'temp'),
        feed: null,
        env,
      });
      const ask = async (method: string) => {
        const outcome = await core.registry.call(
          method,
          appContext({ id: 1 }),
          undefined,
        );
        assert.ok('result' in outcome, JSON.stringify(outcome));
        return (outcome.result as { url?: unknown }).url;
      };
      try {
        const ours = hostingBaseOf(false, env);
        const signIn = browserAddress(
          await ask('account.signIn'),
          ours,
          'sign-in',
        );
        await ask('account.cancelSignIn');
        const manage = browserAddress(
          await ask('account.manageUrl'),
          ours,
          'account',
        );
        if (onWebsite) {
          assert.notEqual(signIn, null, version);
          assert.notEqual(manage, null, version);
        } else {
          assert.equal(signIn, null, version);
          assert.equal(manage, null, version);
        }
      } finally {
        await core.shutdown();
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});

describe('what the page asks for', () => {
  test('Sign In opens the core’s page in the browser, and the page isn’t given it', async () => {
    const { invoke, asked, opened } = setup({
      'account.signIn': { url: signInPage },
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.signIn), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(opened, [signInPage]);
    assert.deepEqual(methods(asked), ['account.signIn']);
  });

  test('an address outside Offlane’s pages is not opened, and no sign-in is left waiting', async () => {
    for (const url of [
      'https://example.com/sign-in?state=s&challenge=c&v=2',
      `${base}.example.com/sign-in`,
      `${base}/desktop/sign-in?state=s&challenge=c&v=2`,
      accountPage,
      undefined,
    ]) {
      const { invoke, asked, opened } = setup({
        'account.signIn': { url },
        'account.cancelSignIn': {},
      });
      const answer = await invoke(ACCOUNT_IPC.signIn);
      assert.equal(answer.ok, false);
      assert.equal(
        answer.error?.message,
        'The sign-in page couldn’t be opened. Try again.',
      );
      assert.deepEqual(opened, []);
      assert.deepEqual(methods(asked), [
        'account.signIn',
        'account.cancelSignIn',
      ]);
    }
  });

  test('a browser that won’t open leaves no sign-in waiting either', async () => {
    const { invoke, asked } = setup(
      { 'account.signIn': { url: signInPage }, 'account.cancelSignIn': {} },
      async () => {
        throw new Error(`No browser for ${signInPage}`);
      },
    );
    const answer = await invoke(ACCOUNT_IPC.signIn);
    assert.equal(answer.ok, false);
    // The address, which carries the sign-in's state, isn't in the words.
    assert.doesNotMatch(answer.error?.message ?? '', /state=|https:/);
    assert.deepEqual(methods(asked), [
      'account.signIn',
      'account.cancelSignIn',
    ]);
  });

  test('Manage Account opens only the account page', async () => {
    const good = setup({ 'account.manageUrl': { url: accountPage } });
    assert.equal((await good.invoke(ACCOUNT_IPC.manage)).ok, true);
    assert.deepEqual(good.opened, [accountPage]);

    for (const url of [
      'https://example.com/account',
      `${base}/desktop/account`,
      signInPage,
    ]) {
      const bad = setup({ 'account.manageUrl': { url } });
      const answer = await bad.invoke(ACCOUNT_IPC.manage);
      assert.equal(answer.ok, false);
      assert.deepEqual(bad.opened, []);
    }
  });

  test('the state is told as its own fields and nothing else', async () => {
    const { invoke } = setup({
      'account.get': {
        ...signedIn,
        user: { ...signedIn.user, idToken: 'secret', refreshToken: 'secret' },
        refreshToken: 'secret',
      },
      'account.refresh': { kind: 'signedOut', idToken: 'secret' },
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.get), {
      ok: true,
      value: signedIn,
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.refresh), {
      ok: true,
      value: { kind: 'signedOut' },
    });
  });

  test('signing out and cancelling ask the core and answer little', async () => {
    const { invoke, asked } = setup({
      'account.cancelSignIn': { anything: 'else' },
      'account.signOut': { anything: 'else' },
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.cancelSignIn), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.signOut), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(methods(asked), [
      'account.cancelSignIn',
      'account.signOut',
    ]);
  });

  test('what the core refuses, the page is refused', async () => {
    // As while sign-in is turned off: only the state is answered.
    const { invoke, opened } = setup({
      'account.get': { kind: 'unavailable' },
    });
    assert.deepEqual(await invoke(ACCOUNT_IPC.get), {
      ok: true,
      value: { kind: 'unavailable' },
    });
    for (const channel of SENT) {
      if (channel === ACCOUNT_IPC.get) continue;
      assert.equal((await invoke(channel)).ok, false, channel);
    }
    assert.deepEqual(opened, []);
  });

  test('the account is never deleted from the app', async () => {
    // The account is deleted only on its page on the website. No channel
    // a page can send names the core's deletion, whatever its name.
    assert.equal(Object.hasOwn(ACCOUNT_IPC, 'delete'), false);
    for (const channel of Object.values(ACCOUNT_IPC)) {
      assert.doesNotMatch(channel, /delete/i, channel);
    }
    for (const [channel, { method }] of Object.entries(PAGE_CHANNELS)) {
      assert.notEqual(method, 'account.delete', channel);
    }
    // Main registers no handler for one, and none of those it does register
    // asks the core to delete, even when the core would.
    const { handlers, invoke, asked } = setup({
      'account.get': signedIn,
      'account.refresh': signedIn,
      'account.signIn': { url: signInPage },
      'account.cancelSignIn': {},
      'account.signOut': {},
      'account.manageUrl': { url: accountPage },
      'account.delete': { done: true },
    });
    assert.equal(handlers.has('account:delete'), false);
    for (const channel of handlers.keys()) {
      assert.doesNotMatch(channel, /delete/i, channel);
      await invoke(channel, ['account.delete']);
    }
    assert.equal(methods(asked).includes('account.delete'), false);
    // The main window's preload hands its page no way to one.
    const text = readFileSync(
      path.resolve(__dirname, '../../preload/account.ts'),
      'utf8',
    );
    assert.doesNotMatch(text, /delete\s*:/);
    assert.doesNotMatch(text, /account:delete|account\.delete/);
  });
});

describe('the account’s state, as the page is told it', () => {
  test('each state the core has is passed on', () => {
    for (const state of [
      { kind: 'unavailable' },
      { kind: 'signedOut' },
      { kind: 'signingIn', since: 1_700_000_000_000 },
      signedIn,
      { ...signedIn, problem: 'offline' },
      { ...signedIn, problem: 'signInAgain' },
      {
        ...signedIn,
        user: { uid: 'u', email: null, name: null, emailVerified: false },
      },
    ]) {
      assert.deepEqual(accountStateOf(state), state);
    }
  });

  test('one that isn’t the shape it should be reads as sign-in turned off', () => {
    const off = { kind: 'unavailable' };
    for (const raw of [
      null,
      undefined,
      'signedIn',
      [],
      {},
      { kind: 'signedin' },
      { kind: 'signingIn' },
      { kind: 'signingIn', since: 'now' },
      { kind: 'signedIn' },
      { ...signedIn, user: null },
      { ...signedIn, user: { ...signedIn.user, uid: '' } },
      { ...signedIn, user: { ...signedIn.user, uid: 7 } },
      { ...signedIn, user: { ...signedIn.user, email: 7 } },
      { ...signedIn, user: { ...signedIn.user, name: 'x'.repeat(5000) } },
      { ...signedIn, plan: 'gold' },
      { ...signedIn, checkedAt: 'yesterday' },
      { ...signedIn, problem: 'other' },
    ]) {
      assert.deepEqual(accountStateOf(raw), off, JSON.stringify(raw));
    }
  });

  test('only a verified email is said to be', () => {
    for (const emailVerified of [false, 'true', 1, undefined]) {
      const state = accountStateOf({
        ...signedIn,
        user: { ...signedIn.user, emailVerified },
      });
      assert.equal(
        state.kind === 'signedIn' && state.user.emailVerified,
        false,
      );
    }
  });

  test('a sign-in being finished is said to be', () => {
    const since = 1_700_000_000_000;
    assert.deepEqual(
      accountStateOf({ kind: 'signingIn', since, finishing: true }),
      { kind: 'signingIn', since, finishing: true },
    );
  });

  test('only a finishing of exactly true is passed on', () => {
    const since = 1_700_000_000_000;
    for (const raw of [
      { kind: 'signingIn', since },
      { kind: 'signingIn', since, finishing: false },
      { kind: 'signingIn', since, finishing: 'yes' },
    ]) {
      const state = accountStateOf(raw);
      assert.deepEqual(
        state,
        { kind: 'signingIn', since },
        JSON.stringify(raw),
      );
      assert.equal(Object.hasOwn(state, 'finishing'), false);
    }
  });

  test('the sidebar is busy while a sign-in it was told of is finished', () => {
    const state = accountStateOf({
      kind: 'signingIn',
      since: 1_700_000_000_000,
      finishing: true,
    });
    const foot = sidebarAccount(state);
    assert.equal(foot.kind === 'signedOut' && foot.busy, true);
  });
});

describe('a sign-in link', () => {
  const link = { code: 'c'.repeat(32), state: 's'.repeat(32) };

  /** The core as the app itself reaches it, noting what was asked. */
  function core(answers: Record<string, unknown>) {
    const asked: Asked[] = [];
    const call = async (method: string, params?: unknown) => {
      asked.push({ method, params });
      if (!Object.hasOwn(answers, method)) throw new Error(`No ${method}`);
      const answer = answers[method];
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { asked, call };
  }

  test('hands the core its code and state, and nothing else', async () => {
    const { asked, call } = core({
      'account.get': { kind: 'signingIn', since: 1 },
      'account.finishSignIn': {},
    });
    assert.equal(
      await finishLink(call, { ...link, extra: 'x' } as never),
      'done',
    );
    assert.deepEqual(asked, [
      { method: 'account.get', params: undefined },
      { method: 'account.finishSignIn', params: link },
    ]);
  });

  test('while sign-in is turned off, asks the core for nothing but how it stands', async () => {
    const { asked, call } = core({
      'account.get': { kind: 'unavailable' },
      'account.finishSignIn': {},
    });
    assert.equal(await finishLink(call, link), 'off');
    assert.deepEqual(methods(asked), ['account.get']);
  });

  test('a state that can’t be read is as sign-in turned off', async () => {
    for (const state of [null, {}, { kind: 'signedIn' }, 'signedOut']) {
      const { asked, call } = core({
        'account.get': state,
        'account.finishSignIn': {},
      });
      assert.equal(await finishLink(call, link), 'off');
      assert.deepEqual(methods(asked), ['account.get']);
    }
  });

  test('one the core refuses has expired, whoever is signed in', async () => {
    for (const state of [
      { kind: 'signedOut' },
      { kind: 'signingIn', since: 1 },
      signedIn,
    ]) {
      const { asked, call } = core({
        'account.get': state,
        'account.finishSignIn': new Error(`Refused ${link.code}`),
      });
      assert.equal(await finishLink(call, link), 'expired');
      assert.deepEqual(methods(asked), ['account.get', 'account.finishSignIn']);
    }
  });

  test('with the core away, nothing is finished', async () => {
    const { asked, call } = core({});
    assert.equal(await finishLink(call, link), 'expired');
    assert.deepEqual(methods(asked), ['account.get']);
  });

  test('is one only with a code and a state of the right shape', () => {
    const tools = { ids: new Set<string>(), takeFiles: new Set<string>() };
    assert.deepEqual(
      parseDeepLink(
        `offlane://auth?code=${link.code}&state=${link.state}`,
        tools,
      ),
      { kind: 'sign-in', ...link },
    );
    for (const raw of [
      'offlane://auth',
      `offlane://auth?code=${link.code}`,
      `offlane://auth?code=short&state=${link.state}`,
      `offlane://auth?code=${link.code}&state=${'s'.repeat(600)}`,
      `offlane://auth/more?code=${link.code}&state=${link.state}`,
    ]) {
      assert.equal(parseDeepLink(raw, tools), null, raw);
    }
  });

  test('what Settings › Account says of one that wasn’t taken', () => {
    assert.equal(
      LINK_EXPIRED_TEXT,
      'That sign-in link has expired. Sign in again.',
    );
  });
});
