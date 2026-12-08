// SPDX-License-Identifier: GPL-3.0-or-later
// The sidebar's foot: the Mac user's name without accounts, and the Offlane
// account once sign-in is on, worked out purely and then as it renders.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { AccountState } from 'offlane-core/shared/account/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AccountApi } from '../../shared/account';
import { sidebarAccount } from '../../renderer/settings/account/view';

const signedIn = (
  user: { name?: string; email?: string },
  problem: null | 'offline' | 'signInAgain' = null,
): AccountState =>
  ({
    kind: 'signedIn',
    user: { uid: 'uid-1', emailVerified: true, ...user },
    plan: 'free',
    checkedAt: 1_700_000_000_000,
    problem,
  }) as AccountState;

const sam = { name: 'Sam Example', email: 'sam@example.com' };

describe('sidebarAccount', () => {
  test('before the account is known, it is the Mac user', () => {
    assert.deepEqual(sidebarAccount(null, 'Robin'), {
      kind: 'mac',
      name: 'Robin',
    });
    assert.deepEqual(sidebarAccount(null, ''), { kind: 'none' });
  });

  test('with sign-in turned off, it is the Mac user, or nothing', () => {
    const off: AccountState = { kind: 'unavailable' };
    assert.deepEqual(sidebarAccount(off, 'Robin'), {
      kind: 'mac',
      name: 'Robin',
    });
    assert.deepEqual(sidebarAccount(off, ''), { kind: 'none' });
    assert.deepEqual(sidebarAccount(off, '   '), { kind: 'none' });
  });

  test('signed out, it offers to sign in, whatever the Mac user is called', () => {
    assert.deepEqual(sidebarAccount({ kind: 'signedOut' }, 'Robin'), {
      kind: 'signedOut',
      label: 'Sign In',
    });
  });

  test('signing in, it says to finish in the browser', () => {
    assert.deepEqual(sidebarAccount({ kind: 'signingIn', since: 1 }, ''), {
      kind: 'signingIn',
      label: 'Finish in your browser',
    });
  });

  test('signed in with a name, it is the name', () => {
    assert.deepEqual(sidebarAccount(signedIn(sam), 'Robin'), {
      kind: 'signedIn',
      title: 'Sam Example',
      initial: 'S',
      signInAgain: false,
    });
  });

  test('signed in with only an email address, it is the address', () => {
    assert.deepEqual(
      sidebarAccount(signedIn({ email: 'jo@example.com' }), ''),
      {
        kind: 'signedIn',
        title: 'jo@example.com',
        initial: 'J',
        signInAgain: false,
      },
    );
  });

  test('signed in with neither, it says so', () => {
    assert.deepEqual(sidebarAccount(signedIn({}), 'Robin'), {
      kind: 'signedIn',
      title: 'Signed In',
      initial: 'S',
      signInAgain: false,
    });
  });

  test('when the session is over, it asks to sign in again', () => {
    const shown = sidebarAccount(signedIn(sam, 'signInAgain'), '');
    assert.equal(shown.kind === 'signedIn' && shown.signInAgain, true);
  });

  test('offline is no reason for a second line', () => {
    const shown = sidebarAccount(signedIn(sam, 'offline'), '');
    assert.equal(shown.kind === 'signedIn' && shown.signInAgain, false);
  });
});

/** Tells the page's one copy how the account stands. */
let tell: (state: AccountState) => void = () => {};
let render: () => string = () => '';
let startSignIn: typeof import('../../renderer/components/SidebarFoot').startSignIn;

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
  const foot = await import('../../renderer/components/SidebarFoot');
  const { SidebarFoot } = foot;
  startSignIn = foot.startSignIn;
  const { account } =
    await import('../../renderer/settings/account/useAccount');
  account.subscribe(() => {});
  render = () => renderToStaticMarkup(createElement(SidebarFoot));
});

describe('the sidebar’s foot, as it renders', () => {
  test('signed out, it is a Sign In button with its icon first', () => {
    tell({ kind: 'signedOut' });
    const html = render();
    const button = html.match(/^<button type="button"[^>]*>(.*)<\/button>$/s);
    assert.ok(button, html);
    assert.match(button[1], /^<svg[\s\S]*<\/svg>.*Sign In/);
    // Its name, as a screen reader says it, is its text.
    assert.equal(
      button[1].replace(/<svg[\s\S]*<\/svg>/, '').replace(/<[^>]+>/g, ''),
      'Sign In',
    );
  });

  test('signed in, it shows the person’s name', () => {
    tell(signedIn(sam));
    const html = render();
    assert.match(html, /^<button type="button"/);
    assert.match(html, />Sam Example</);
    assert.doesNotMatch(html, /Sign In Again/);
    tell(signedIn(sam, 'signInAgain'));
    assert.match(render(), />Sign In Again</);
  });
});

describe('pressing the signed-out Sign In', () => {
  test('starts the sign-in in the browser and leaves Settings closed', async () => {
    let signIns = 0;
    let opened = 0;
    await startSignIn(
      async () => {
        signIns += 1;
      },
      () => {
        opened += 1;
      },
    );
    assert.equal(signIns, 1);
    assert.equal(opened, 0);
  });

  test('opens Settings › Account when the browser’s page couldn’t be opened', async () => {
    const warn = console.warn;
    const warned: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warned.push(args);
    };
    let opened = 0;
    try {
      await startSignIn(
        async () => {
          throw new Error('no browser');
        },
        () => {
          opened += 1;
        },
      );
    } finally {
      console.warn = warn;
    }
    assert.equal(opened, 1);
    assert.equal(warned.length, 1);
  });
});
