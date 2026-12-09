// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Account as it renders, for each way the account can stand: the
// buttons it offers, and that none of them deletes the account. An account is
// deleted only on its page on the website, which Manage Account opens.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { AccountState } from 'offlane-core/shared/account/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AccountApi } from '../../shared/account';

const signedIn = (problem: null | 'offline' | 'signInAgain' = null) =>
  ({
    kind: 'signedIn',
    user: {
      uid: 'uid-1',
      email: 'sam@example.com',
      name: 'Sam Example',
      emailVerified: true,
    },
    plan: 'free',
    checkedAt: 1_700_000_000_000,
    problem,
  }) as const;

const STATES: ReadonlyArray<[string, AccountState]> = [
  ['signed out', { kind: 'signedOut' }],
  ['signing in', { kind: 'signingIn', since: 1_700_000_000_000 }],
  ['signed in', signedIn()],
  ['offline', signedIn('offline')],
  ['session over', signedIn('signInAgain')],
];

/** Tells the page's one copy how the account stands. */
let tell: (state: AccountState) => void = () => {};
let render: () => string = () => '';

before(async () => {
  // The page's copy is made from `window.account` as its module loads, so the
  // fake is in place first.
  const api: AccountApi = {
    get: async () => ({ kind: 'signedOut' }),
    signIn: async () => {},
    cancelSignIn: async () => {},
    signOut: async () => {},
    refresh: async () => ({ kind: 'signedOut' }),
    manage: async () => {},
    onState: (listener) => {
      tell = listener;
      return () => {};
    },
    onLinkExpired: () => () => {},
  };
  Object.assign(globalThis, { window: { account: api } });
  const { Account } = await import('../../renderer/settings/account/Account');
  const { account } =
    await import('../../renderer/settings/account/useAccount');
  account.subscribe(() => {});
  render = () => renderToStaticMarkup(createElement(Account));
});

/** The words on each button the pane shows. */
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, text]) => text);

describe('Settings › Account, as it renders', () => {
  test('no face of it offers to delete the account', () => {
    for (const [name, state] of STATES) {
      tell(state);
      const html = render();
      assert.notEqual(html, '', name);
      assert.doesNotMatch(html, /delete/i, name);
      for (const label of buttons(html)) {
        assert.doesNotMatch(label, /delete|remove/i, name);
      }
    }
  });

  test('signed in, the ways on are Sign Out and Manage Account', () => {
    tell(signedIn());
    assert.deepEqual(buttons(render()), ['Sign Out', 'Manage Account']);
    tell(signedIn('signInAgain'));
    assert.deepEqual(buttons(render()).sort(), [
      'Manage Account',
      'Sign In Again',
      'Sign Out',
    ]);
  });

  test('signed out and signing in are as they were', () => {
    tell({ kind: 'signedOut' });
    assert.deepEqual(buttons(render()), ['Sign In']);
    tell({ kind: 'signingIn', since: 1 });
    assert.deepEqual(buttons(render()), ['Cancel', 'Open Browser Again']);
  });

  test('while the sign-in is finished, it says so with a ring and Cancel', () => {
    tell({
      kind: 'signingIn',
      since: 1,
      finishing: true,
    } as unknown as AccountState);
    const html = render();
    assert.match(html, /Signing In/);
    assert.match(html, /Getting your account details\./);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /<svg aria-hidden="true" data-busy=""/);
    assert.doesNotMatch(html, /Finish signing in in your browser/);
    assert.deepEqual(buttons(html), ['Cancel']);
  });

  test('while still in the browser, it waits with both buttons', () => {
    tell({ kind: 'signingIn', since: 1 });
    const html = render();
    assert.match(html, /Finish signing in in your browser/);
    assert.doesNotMatch(html, /data-busy/);
    assert.doesNotMatch(html, /aria-busy/);
    assert.doesNotMatch(html, /Signing In/);
    assert.deepEqual(buttons(html), ['Cancel', 'Open Browser Again']);
  });

  test('with sign-in turned off it shows nothing', () => {
    tell({ kind: 'unavailable' });
    assert.equal(render(), '');
  });
});
