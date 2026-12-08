// SPDX-License-Identifier: GPL-3.0-or-later
// The sidebar's foot: nothing without accounts, and the Offlane account once
// sign-in is on, worked out purely and then as it renders.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import type { AccountState } from 'offlane-core/shared/account/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AccountApi } from '../../shared/account';
import { sidebarAccount } from '../../renderer/settings/account/view';
import { navRow } from '../../renderer/components/sidebarRow';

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

/** A sign-in the browser has handed back, being finished. The core this
 *  app pins doesn't have the field in its type yet, so it is cast. */
const finishing = {
  kind: 'signingIn',
  since: 1,
  finishing: true,
} as unknown as AccountState;

describe('sidebarAccount', () => {
  test('before the account is known, it is nothing', () => {
    assert.deepEqual(sidebarAccount(null), { kind: 'none' });
  });

  test('with sign-in turned off, it is nothing', () => {
    assert.deepEqual(sidebarAccount({ kind: 'unavailable' }), {
      kind: 'none',
    });
  });

  test('signed out, it offers to sign in', () => {
    assert.deepEqual(sidebarAccount({ kind: 'signedOut' }), {
      kind: 'signedOut',
      label: 'Sign In',
      busy: false,
    });
  });

  test('while a sign-in is under way, it still offers to sign in', () => {
    assert.deepEqual(sidebarAccount({ kind: 'signingIn', since: 1 }), {
      kind: 'signedOut',
      label: 'Sign In',
      busy: false,
    });
  });

  test('once the browser hands the sign-in back, it is busy', () => {
    assert.deepEqual(sidebarAccount(finishing), {
      kind: 'signedOut',
      label: 'Sign In',
      busy: true,
    });
  });

  test('only a finishing that is true makes it busy', () => {
    for (const value of [false, 'true', 1, null, undefined]) {
      const state = {
        kind: 'signingIn',
        since: 1,
        finishing: value,
      } as unknown as AccountState;
      const shown = sidebarAccount(state);
      assert.equal(shown.kind === 'signedOut' && shown.busy, false);
    }
  });

  test('signed in with a name, it is the name', () => {
    assert.deepEqual(sidebarAccount(signedIn(sam)), {
      kind: 'signedIn',
      title: 'Sam Example',
      signInAgain: false,
    });
  });

  test('signed in with only an email address, it is the address', () => {
    assert.deepEqual(sidebarAccount(signedIn({ email: 'jo@example.com' })), {
      kind: 'signedIn',
      title: 'jo@example.com',
      signInAgain: false,
    });
  });

  test('signed in with neither, it says so', () => {
    assert.deepEqual(sidebarAccount(signedIn({})), {
      kind: 'signedIn',
      title: 'Signed In',
      signInAgain: false,
    });
  });

  test('when the session is over, it asks to sign in again', () => {
    const shown = sidebarAccount(signedIn(sam, 'signInAgain'));
    assert.equal(shown.kind === 'signedIn' && shown.signInAgain, true);
  });

  test('offline is no reason for a second line', () => {
    const shown = sidebarAccount(signedIn(sam, 'offline'));
    assert.equal(shown.kind === 'signedIn' && shown.signInAgain, false);
  });
});

/** Tells the page's one copy how the account stands. */
let tell: (state: AccountState) => void = () => {};
let render: () => string = () => '';
/** The foot as it first renders, before main has said how the account
 *  stands. */
let beforeKnown = '';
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
  // The fake's answer comes back on a later turn, so the account is still
  // unknown here.
  beforeKnown = render();
});

describe('the sidebar’s foot, as it renders', () => {
  /** The foot's one row: its tag, its classes and what is inside it. */
  const row = (html: string) => {
    const found = html.match(
      /^<div class="[^"]*"><(button|div)([^>]*)>(.*)<\/\1><\/div>$/s,
    );
    assert.ok(found, html);
    const classes = found[2].match(/class="([^"]*)"/)?.[1] ?? '';
    return { tag: found[1], attributes: found[2], classes, inner: found[3] };
  };
  const classSet = (classes: string) =>
    new Set(classes.split(/\s+/).filter(Boolean));

  test('before the account is known, it renders nothing', () => {
    assert.equal(beforeKnown, '');
  });

  test('with sign-in turned off, it renders nothing', () => {
    tell({ kind: 'unavailable' });
    assert.equal(render(), '');
  });

  test('signed out, it is a Sign In row like the tool groups, icon first', () => {
    tell({ kind: 'signedOut' });
    const { tag, attributes, classes, inner } = row(render());
    assert.equal(tag, 'button');
    assert.deepEqual(classSet(classes), classSet(navRow(false)));
    assert.match(inner, /^<svg[\s\S]*<\/svg>.*Sign In/);
    assert.doesNotMatch(attributes, /aria-busy|disabled/);
    assert.doesNotMatch(inner, /data-busy|animate-spin|Signing in/);
    // Its name, as a screen reader says it, is its text.
    assert.equal(
      inner.replace(/<svg[\s\S]*<\/svg>/, '').replace(/<[^>]+>/g, ''),
      'Sign In',
    );
  });

  test('while a sign-in is under way, it is still Sign In', () => {
    tell({ kind: 'signingIn', since: 1 });
    const { tag, attributes, inner } = row(render());
    assert.equal(tag, 'button');
    assert.doesNotMatch(inner, /browser/);
    assert.doesNotMatch(attributes, /aria-busy|disabled/);
    assert.doesNotMatch(inner, /data-busy|animate-spin|Signing in/);
    assert.equal(
      inner.replace(/<svg[\s\S]*<\/svg>/, '').replace(/<[^>]+>/g, ''),
      'Sign In',
    );
  });

  test('while the sign-in is finished, a ring runs in place of the icon', () => {
    tell(finishing);
    const { tag, attributes, classes, inner } = row(render());
    assert.equal(tag, 'button');
    // The same row, not dimmed, but pressing it does nothing.
    assert.deepEqual(classSet(classes), classSet(navRow(false)));
    assert.match(attributes, /aria-busy="true"/);
    assert.match(attributes, /disabled=""/);
    // The ring comes first, where the icon was, and is the only picture.
    assert.match(inner, /^<svg[^>]*data-busy=""[^>]*>/);
    assert.match(inner, /^<svg[^>]*width="19"[^>]*height="19"/);
    assert.match(inner, /^<svg[^>]*class="[^"]*animate-spin/);
    assert.match(inner, /motion-reduce:animate-none/);
    assert.equal(inner.match(/<svg/g)?.length, 1);
    assert.doesNotMatch(inner, /<path/);
    assert.match(inner, /<span class="sr-only">Signing in<\/span>/);
    // What shows is still Sign In.
    assert.equal(
      inner
        .replace(/<svg[\s\S]*<\/svg>/, '')
        .replace(/<span class="sr-only">[^<]*<\/span>/, '')
        .replace(/<[^>]+>/g, ''),
      'Sign In',
    );
  });

  test('signed in, it is the person’s name in a row like the tool groups', () => {
    tell(signedIn(sam));
    const { tag, attributes, classes, inner } = row(render());
    assert.equal(tag, 'button');
    assert.deepEqual(classSet(classes), classSet(navRow(false)));
    assert.match(
      inner,
      /^<svg[\s\S]*<\/svg><span class="truncate">Sam Example<\/span>$/,
    );
    assert.doesNotMatch(attributes, /title=/);
    assert.doesNotMatch(inner, /sign in again/i);
  });

  test('when the session is over, a dot asks to sign in again, with no second line', () => {
    tell(signedIn(sam, 'signInAgain'));
    const { attributes, inner } = row(render());
    assert.match(attributes, /title="Sign in again"/);
    assert.match(
      inner,
      /<span class="ml-auto size-1\.5 shrink-0 rounded-full bg-brand"><span class="sr-only">\(sign in again\)<\/span><\/span>$/,
    );
    // The name and the dot are all there is: nothing under the name.
    const text = inner
      .replace(/<svg[\s\S]*<\/svg>/, '')
      .replace(/<span class="sr-only">[^<]*<\/span>/, '')
      .replace(/<[^>]+>/g, '');
    assert.equal(text, 'Sam Example');
    assert.doesNotMatch(inner, /Sign In Again/);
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
