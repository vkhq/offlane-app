// SPDX-License-Identifier: GPL-3.0-or-later
// The offer of an account on Home: who is offered one, that either answer
// ends it for good, and that sign-in being turned off neither shows it nor
// counts as having shown it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { AccountState } from 'offlane-core/shared/account/api';
import {
  createOffer,
  OFFER_KEY,
  type OfferFacts,
  type OfferStorage,
  offersAccount,
  settlesOffer,
} from '../../renderer/settings/account/offer';

const OFF: AccountState = { kind: 'unavailable' };
const OUT: AccountState = { kind: 'signedOut' };
const WAITING: AccountState = { kind: 'signingIn', since: 1_700_000_000_000 };
const IN: AccountState = {
  kind: 'signedIn',
  user: {
    uid: 'uid-1',
    email: 'sam@example.com',
    name: 'Sam Example',
    emailVerified: true,
  },
  plan: 'free',
  checkedAt: 1_700_000_000_000,
  problem: null,
};

/** Someone the offer is for; each test changes one thing. */
const facts = (over: Partial<OfferFacts> = {}): OfferFacts => ({
  state: OUT,
  ran: true,
  answered: false,
  asking: false,
  ...over,
});

/** A page's storage, in memory. */
const memory = (kept = new Map<string, string>()) => ({
  kept,
  storage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  } satisfies OfferStorage,
});

describe('Home offers an account', () => {
  test('to someone signed out who has run a tool', () => {
    assert.equal(offersAccount(facts()), true);
  });

  test('not before their first run', () => {
    assert.equal(offersAccount(facts({ ran: false })), false);
  });

  test('never once it was answered', () => {
    assert.equal(offersAccount(facts({ answered: true })), false);
  });

  test('never while sign-in is turned off, or before it is known', () => {
    assert.equal(offersAccount(facts({ state: OFF })), false);
    assert.equal(offersAccount(facts({ state: null })), false);
  });

  test('not to someone signing in or signed in', () => {
    assert.equal(offersAccount(facts({ state: WAITING })), false);
    assert.equal(offersAccount(facts({ state: IN })), false);
  });

  test('not beside another question', () => {
    assert.equal(offersAccount(facts({ asking: true })), false);
  });

  test('only being signed in settles it unanswered', () => {
    assert.equal(settlesOffer(IN), true);
    for (const state of [OFF, OUT, WAITING, null]) {
      assert.equal(settlesOffer(state), false);
    }
  });
});

describe('The answer to the offer', () => {
  test('is not there until one is given', () => {
    const { kept, storage } = memory();
    const offer = createOffer(() => storage);
    assert.equal(offer.get(), false);
    assert.equal(kept.size, 0);
  });

  test('is kept, told to the page, and read at the next launch', () => {
    const { kept, storage } = memory();
    const offer = createOffer(() => storage);
    let told = 0;
    const stop = offer.subscribe(() => (told += 1));
    offer.answer();
    offer.answer();
    assert.equal(offer.get(), true);
    assert.equal(told, 1);
    stop();
    assert.deepEqual([...kept.keys()], [OFFER_KEY]);
    assert.equal(createOffer(() => storage).get(), true);
  });

  test('keeps nothing of who the person is', () => {
    const { kept, storage } = memory();
    createOffer(() => storage).answer();
    assert.deepEqual([...kept.values()], ['answered']);
  });

  test('anything else kept under its name is not an answer', () => {
    const { storage } = memory(new Map([[OFFER_KEY, 'true']]));
    assert.equal(createOffer(() => storage).get(), false);
  });

  test('holds for the session where storage is unavailable', () => {
    const broken = (): OfferStorage => {
      throw new Error('no storage');
    };
    const offer = createOffer(broken);
    assert.equal(offer.get(), false);
    offer.answer();
    assert.equal(offer.get(), true);
  });
});
