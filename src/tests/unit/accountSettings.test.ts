// SPDX-License-Identifier: GPL-3.0-or-later
// Settings › Account: whether Settings lists it, what it shows for each way
// the account can stand, and that the page's copy keeps nothing of someone
// who signed out and asks the core nothing while sign-in is turned off.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type {
  AccountDeleted,
  AccountState,
} from 'offlane-core/shared/account/api';
import { createAccount } from '../../renderer/settings/account/store';
import {
  accountView,
  checkedWords,
  DELETE_NEEDS_SIGN_IN,
  DELETED,
  hasAccountEntry,
  type Notice,
  noticeFor,
  OFFLINE_NOTE,
  SIGN_IN,
  SIGN_IN_AGAIN_NOTE,
} from '../../renderer/settings/account/view';
import { type AccountApi, LINK_EXPIRED_TEXT } from '../../shared/account';

const OFF: AccountState = { kind: 'unavailable' };
const OUT: AccountState = { kind: 'signedOut' };
const WAITING: AccountState = { kind: 'signingIn', since: 1_700_000_000_000 };

// 3 December 2026, 10:42, local time.
const NOW = new Date(2026, 11, 3, 12, 0).getTime();
const CHECKED = new Date(2026, 11, 3, 10, 42).getTime();

const signedIn = (
  over: {
    name?: string | null;
    email?: string | null;
    emailVerified?: boolean;
    problem?: null | 'offline' | 'signInAgain';
    uid?: string;
  } = {},
): AccountState => ({
  kind: 'signedIn',
  user: {
    uid: over.uid ?? 'uid-1',
    email: over.email === undefined ? 'sam@example.com' : over.email,
    name: over.name === undefined ? 'Sam Example' : over.name,
    emailVerified: over.emailVerified ?? true,
  },
  plan: 'free',
  checkedAt: CHECKED,
  problem: over.problem ?? null,
});

/** Lets what was promised settle. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

describe('Settings lists Account', () => {
  test('only where this build has sign-in, and once that is known', () => {
    assert.equal(hasAccountEntry(null), false);
    assert.equal(hasAccountEntry(OFF), false);
    assert.equal(hasAccountEntry(OUT), true);
    assert.equal(hasAccountEntry(WAITING), true);
    assert.equal(hasAccountEntry(signedIn()), true);
  });
});

describe('what Settings › Account shows', () => {
  test('nothing while sign-in is turned off or not known', () => {
    assert.deepEqual(accountView(OFF), { kind: 'none' });
    assert.deepEqual(accountView(null), { kind: 'none' });
    // Whatever was to be said, none of it shows either.
    assert.deepEqual(accountView(OFF, 'linkExpired'), { kind: 'none' });
    assert.deepEqual(accountView(null, 'deleted'), { kind: 'none' });
  });

  test('signed out, and signing in', () => {
    assert.deepEqual(accountView(OUT), {
      kind: 'signedOut',
      action: 'Sign In',
      notice: '',
    });
    assert.deepEqual(accountView(WAITING), { kind: 'signingIn', notice: '' });
  });

  test('signed out there is one way in, whatever was just said', () => {
    const notices: Notice[] = [
      'none',
      'linkExpired',
      'deleteNeedsSignIn',
      'deleted',
    ];
    for (const notice of notices) {
      const view = accountView(OUT, notice);
      assert.equal(view.kind, 'signedOut');
      // The notice aside, the button is all there is: nothing else to press.
      assert.deepEqual(
        Object.keys(view).filter((key) => key !== 'notice'),
        ['kind', 'action'],
      );
      assert.equal(view.kind === 'signedOut' && view.action, SIGN_IN);
    }
    // Nothing on any face offers to make an account, or names who signs
    // the person in.
    const faces = [OUT, WAITING, signedIn(), signedIn({ problem: 'offline' })];
    for (const state of faces)
      assert.doesNotMatch(
        JSON.stringify(accountView(state, 'none', NOW, 'en-GB')),
        /create|google|apple|github|twitter/i,
      );
  });

  test('signed in: name, email and the last check', () => {
    assert.deepEqual(accountView(signedIn(), 'none', NOW, 'en-GB'), {
      kind: 'signedIn',
      title: 'Sam Example',
      email: 'sam@example.com',
      checked: 'Last checked 10:42',
      problem: '',
      signInAgain: false,
      notice: '',
    });
  });

  test('with no name the email address is the title, said once', () => {
    const view = accountView(signedIn({ name: null }));
    assert.equal(view.kind, 'signedIn');
    if (view.kind !== 'signedIn') return;
    assert.equal(view.title, 'sam@example.com');
    assert.equal(view.email, '');
    // A name of spaces is no name.
    const blank = accountView(signedIn({ name: '  ' }));
    assert.equal(blank.kind === 'signedIn' && blank.title, 'sam@example.com');
  });

  test('with neither it still says someone is signed in', () => {
    const view = accountView(signedIn({ name: null, email: null }));
    assert.equal(view.kind === 'signedIn' && view.title, 'Signed In');
    assert.equal(view.kind === 'signedIn' && view.email, '');
  });

  test('an address that isn’t verified shows exactly as one that is', () => {
    // With a name, without one, with no address, and with each problem.
    const people = [
      {},
      { name: null },
      { name: null, email: null },
      { problem: 'offline' as const },
      { problem: 'signInAgain' as const },
    ];
    for (const person of people) {
      const not = accountView(
        signedIn({ ...person, emailVerified: false }),
        'none',
        NOW,
        'en-GB',
      );
      const is = accountView(
        signedIn({ ...person, emailVerified: true }),
        'none',
        NOW,
        'en-GB',
      );
      assert.deepEqual(not, is);
      assert.doesNotMatch(JSON.stringify(not), /verif/i);
    }
  });

  test('offline, and a session that is over', () => {
    const offline = accountView(signedIn({ problem: 'offline' }));
    assert.equal(offline.kind, 'signedIn');
    if (offline.kind !== 'signedIn') return;
    assert.equal(offline.problem, OFFLINE_NOTE);
    assert.equal(offline.signInAgain, false);

    const over = accountView(signedIn({ problem: 'signInAgain' }));
    assert.equal(over.kind, 'signedIn');
    if (over.kind !== 'signedIn') return;
    assert.equal(over.problem, SIGN_IN_AGAIN_NOTE);
    assert.equal(over.signInAgain, true);
  });

  test('the last check, by day', () => {
    assert.equal(checkedWords(CHECKED, NOW, 'en-GB'), 'Last checked 10:42');
    const dayBefore = new Date(2026, 11, 2, 18, 5).getTime();
    assert.equal(
      checkedWords(dayBefore, NOW, 'en-GB'),
      'Last checked yesterday, 18:05',
    );
    const earlier = new Date(2026, 10, 20, 18, 5).getTime();
    assert.equal(
      checkedWords(earlier, NOW, 'en-GB'),
      'Last checked 20 Nov, 18:05',
    );
  });
});

describe('the line about what just happened', () => {
  const every: [string, AccountState | null][] = [
    ['not known', null],
    ['off', OFF],
    ['signed out', OUT],
    ['signing in', WAITING],
    ['signed in', signedIn()],
    ['offline', signedIn({ problem: 'offline' })],
    ['session over', signedIn({ problem: 'signInAgain' })],
  ];
  const kept = (notice: Notice) =>
    every
      .filter(([, state]) => noticeFor(notice, state) === notice)
      .map(([name]) => name);

  test('an expired link is never said under a good sign-in', () => {
    assert.deepEqual(kept('linkExpired'), [
      'not known',
      'signed out',
      'signing in',
      'session over',
    ]);
    assert.equal(accountView(OUT, 'linkExpired').kind, 'signedOut');
    assert.deepEqual(accountView(OUT, 'linkExpired'), {
      kind: 'signedOut',
      action: SIGN_IN,
      notice: LINK_EXPIRED_TEXT,
    });
    const good = accountView(signedIn(), 'linkExpired');
    assert.equal(good.kind === 'signedIn' && good.notice, '');
  });

  test('"sign in again to delete" lasts while signing or signed in', () => {
    assert.deepEqual(kept('deleteNeedsSignIn'), [
      'not known',
      'signing in',
      'signed in',
      'offline',
      'session over',
    ]);
    assert.deepEqual(accountView(WAITING, 'deleteNeedsSignIn'), {
      kind: 'signingIn',
      notice: DELETE_NEEDS_SIGN_IN,
    });
  });

  test('"your account was deleted" only while nobody is signed in', () => {
    assert.deepEqual(kept('deleted'), ['not known', 'signed out']);
    assert.deepEqual(accountView(OUT, 'deleted'), {
      kind: 'signedOut',
      action: SIGN_IN,
      notice: DELETED,
    });
    const someone = accountView(signedIn(), 'deleted');
    assert.equal(someone.kind === 'signedIn' && someone.notice, '');
  });
});

/** Main and the core, as the page meets them. */
function fakeApi(start: AccountState) {
  let state = start;
  const calls: string[] = [];
  const stateListeners = new Set<(state: AccountState) => void>();
  const linkListeners = new Set<() => void>();
  let deleting: AccountDeleted = { done: true };
  let failing = false;
  /** An answer to `get` held back until the test lets it go. */
  let heldGet: (() => void) | null = null;
  let holdGet = false;

  const refuseIfOff = () => {
    if (state.kind === 'unavailable')
      throw new Error('Offlane accounts aren’t available yet.');
    if (failing) throw new Error('The background part is away.');
  };
  const tell = (next: AccountState) => {
    state = next;
    stateListeners.forEach((listener) => listener(next));
  };

  const api: AccountApi = {
    get: () => {
      calls.push('get');
      const answer = state;
      if (!holdGet) return Promise.resolve(answer);
      return new Promise((resolve) => {
        heldGet = () => resolve(answer);
      });
    },
    signIn: async () => {
      calls.push('signIn');
      refuseIfOff();
      tell({ kind: 'signingIn', since: 1 });
    },
    cancelSignIn: async () => {
      calls.push('cancelSignIn');
      refuseIfOff();
      tell(OUT);
    },
    signOut: async () => {
      calls.push('signOut');
      refuseIfOff();
      tell(OUT);
    },
    delete: async () => {
      calls.push('delete');
      refuseIfOff();
      if ('done' in deleting) tell(OUT);
      return deleting;
    },
    refresh: async () => {
      calls.push('refresh');
      refuseIfOff();
      return state;
    },
    manage: async () => {
      calls.push('manage');
      refuseIfOff();
    },
    onState: (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    onLinkExpired: (listener) => {
      linkListeners.add(listener);
      return () => linkListeners.delete(listener);
    },
  };

  return {
    api,
    calls,
    tell,
    linkExpired: () => linkListeners.forEach((listener) => listener()),
    deleteAnswers: (answer: AccountDeleted) => {
      deleting = answer;
    },
    fail: (on: boolean) => {
      failing = on;
    },
    holdGet: () => {
      holdGet = true;
    },
    releaseGet: () => heldGet?.(),
  };
}

/** The page's copy, already read by something (the Settings list). */
async function opened(start: AccountState) {
  const fake = fakeApi(start);
  const store = createAccount(fake.api);
  store.subscribe(() => {});
  await settle();
  return { ...fake, store };
}

describe('the page’s copy of the account', () => {
  test('asks once, when first read, then is told', async () => {
    const fake = fakeApi(OUT);
    const store = createAccount(fake.api);
    assert.deepEqual(fake.calls, []);
    assert.equal(store.get().state, null);
    store.subscribe(() => {});
    store.subscribe(() => {});
    await settle();
    assert.deepEqual(fake.calls, ['get']);
    assert.deepEqual(store.get().state, OUT);
    fake.tell(signedIn());
    assert.deepEqual(store.get().state, signedIn());
  });

  test('while sign-in is off the core is asked nothing more', async () => {
    const { store, calls } = await opened(OFF);
    store.opened();
    await settle();
    assert.deepEqual(calls, ['get']);
    assert.equal(hasAccountEntry(store.get().state), false);
  });

  test('a refusal reaches the pane and changes nothing', async () => {
    const { store, fail } = await opened(signedIn());
    fail(true);
    await assert.rejects(store.signOut(), /away/);
    await assert.rejects(store.delete(), /away/);
    await assert.rejects(store.signIn(), /away/);
    await settle();
    assert.deepEqual(store.get(), { state: signedIn(), notice: 'none' });
  });

  test('opening the pane looks a signed-in person up again', async () => {
    const { store, calls } = await opened(signedIn());
    store.opened();
    await settle();
    assert.deepEqual(calls, ['get', 'refresh']);
    // Nobody signed in: nobody to look up.
    const out = await opened(OUT);
    out.store.opened();
    await settle();
    assert.deepEqual(out.calls, ['get']);
  });

  test('an answer older than what was told since is dropped', async () => {
    const fake = fakeApi(signedIn());
    fake.holdGet();
    const store = createAccount(fake.api);
    store.subscribe(() => {});
    fake.tell(OUT);
    fake.releaseGet();
    await settle();
    assert.deepEqual(store.get().state, OUT);
  });

  test('signing out leaves nothing of the person on the page', async () => {
    const { store } = await opened(signedIn());
    await store.signOut();
    await settle();
    assert.deepEqual(store.get(), { state: OUT, notice: 'none' });
    assert.doesNotMatch(JSON.stringify(store.get()), /sam|uid-1/i);
  });

  test('turned off while it showed: nothing of the person is left', async () => {
    const { store, tell, linkExpired } = await opened(signedIn());
    linkExpired();
    tell(OFF);
    assert.deepEqual(store.get(), { state: OFF, notice: 'none' });
    assert.deepEqual(accountView(store.get().state, store.get().notice), {
      kind: 'none',
    });
  });

  test('an expired link is said, until a new sign-in starts', async () => {
    const { store, linkExpired } = await opened(OUT);
    linkExpired();
    assert.equal(store.get().notice, 'linkExpired');
    await store.signIn();
    await settle();
    assert.equal(store.get().state?.kind, 'signingIn');
    assert.equal(store.get().notice, 'none');
  });

  test('an expired link says nothing under a good sign-in', async () => {
    const { store, linkExpired, tell } = await opened(signedIn());
    linkExpired();
    assert.equal(store.get().notice, 'none');
    // And nothing is left to show up once they sign out.
    tell(OUT);
    assert.equal(store.get().notice, 'none');
  });

  test('a sign-in that worked drops the expired link’s line', async () => {
    const { store, linkExpired, tell } = await opened(WAITING);
    linkExpired();
    assert.equal(store.get().notice, 'linkExpired');
    tell(signedIn());
    assert.equal(store.get().notice, 'none');
  });

  test('deleting: done says so, with nobody left signed in', async () => {
    const { store, calls } = await opened(signedIn());
    await store.delete();
    await settle();
    assert.deepEqual(store.get(), { state: OUT, notice: 'deleted' });
    assert.ok(!calls.includes('signIn'));
  });

  test('deleting: where a fresh sign-in is needed, one starts and the pane says why; nothing is deleted by itself', async () => {
    const { store, calls, deleteAnswers, tell } = await opened(signedIn());
    deleteAnswers({ signInAgain: true });
    await store.delete();
    await settle();
    assert.deepEqual(calls, ['get', 'delete', 'signIn', 'get']);
    assert.equal(store.get().state?.kind, 'signingIn');
    assert.equal(store.get().notice, 'deleteNeedsSignIn');
    // Signed in again: the line stays, and the deletion is theirs to ask.
    tell(signedIn());
    assert.equal(store.get().notice, 'deleteNeedsSignIn');
    assert.equal(calls.filter((call) => call === 'delete').length, 1);
    // Signed out instead: it is dropped.
    tell(OUT);
    assert.equal(store.get().notice, 'none');
  });
});
