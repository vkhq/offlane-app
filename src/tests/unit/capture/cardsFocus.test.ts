// SPDX-License-Identifier: GPL-3.0-or-later
// The focus on the capture cards follows the keys. A click on a card gives
// it the focus, and the focus holds the card; as Tab moves the keys on, the
// focus goes with them, so the card clicked lets go and runs out its time
// as any other. As the keys leave the cards, the focus leaves too, and its
// hold ends.
//
// The cards' page is drawn into a fake page that fires focus events, and
// what it sends is held as main holds it (CardHolds): the core lets a card
// go after its time once nothing holds it, so a card not held lets go.
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';

import { act, createElement } from 'react';

import {
  CardHolds,
  type CardsView,
  type ScreenAct,
} from '../../../shared/capture/cardScreen';
import {
  FakeDocument,
  FakeElement,
  FakeEvent,
  FakeNode,
} from '../fakeEventPage';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

let page: FakeDocument;
/** The window's own listeners, as the cards' page adds them. */
let keyListeners: ((event: unknown) => void)[];
/** What the core is told of each card's hold, as main merges them. */
let holds: CardHolds;
let held: Map<string, boolean>;
/** The keys' card, as the core has it; null while the window lacks them. */
let keysOn: string | null;
let focused: boolean;
let show: (view: CardsView | null) => void;

const tell = (marks: { id: string; on: boolean }[]) => {
  for (const { id, on } of marks) held.set(id, on);
};

/** Draws the cards, A above B, as the core has them now. */
const draw = async () => {
  await act(async () =>
    show({
      cards: [A, B].map((id) => ({
        id,
        label: `Capture ${id.slice(0, 1)}`,
        picture: null,
        held: held.get(id) === true,
        keys: focused && keysOn === id,
        note: null,
        sent: [],
      })),
      note: null,
      focused,
    }),
  );
};

/** What the page sends, as main hears it, and the core moving the keys. */
const heard = (sent: ScreenAct) => {
  if (sent.do === 'hold') tell(holds.pointerOn(sent.id, sent.on, sent.by));
  if (sent.do === 'tab') {
    keysOn = keysOn === A ? B : A;
    tell(holds.keysOn(keysOn));
  }
};

/** The cards' window has the keys, or lost them, as main tells the core. */
const windowKeys = async (on: boolean, card: string | null) => {
  focused = on;
  keysOn = on ? card : null;
  tell(holds.keysOn(keysOn));
  await draw();
};

const cardOf = (id: string) =>
  page.body
    .querySelectorAll('div[role]')
    .find((one) =>
      one.getAttribute('aria-label')?.startsWith(`Capture ${id.slice(0, 1)}`),
    )!;

/** The name of the card with the focus, or "nothing": names, as a failed
 *  check would otherwise print the whole page. */
const focusOn = () =>
  page.activeElement === page.body
    ? 'nothing'
    : (page.activeElement.getAttribute('aria-label') ?? 'something else');

const press = async (key: string) => {
  await act(async () => {
    const event = new FakeEvent('keydown', page.body, null);
    Object.assign(event, { key, shiftKey: false, metaKey: false });
    for (const listener of keyListeners.slice()) listener(event);
  });
  // The core moved the keys: the page is drawn again.
  await draw();
};

before(async () => {
  page = new FakeDocument();
  keyListeners = [];
  const view = {
    document: page,
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      if (type === 'keydown') keyListeners.push(fn);
    },
    removeEventListener: (type: string, fn: (event: unknown) => void) => {
      keyListeners = keyListeners.filter(
        (one) => one !== fn || type !== 'keydown',
      );
    },
    launcher: {
      onCaptureCards: (cb: (view: CardsView | null) => void) => {
        show = cb;
        return () => {};
      },
      captureAct: (sent: ScreenAct) => heard(sent),
    },
  };
  page.defaultView = view;
  Object.assign(globalThis, {
    window: view,
    document: page,
    HTMLElement: FakeElement,
    Node: FakeNode,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { CaptureCardsView } =
    await import('../../../renderer/launcher/views/CaptureCardsView');
  const box = page.createElement('div');
  page.body.appendChild(box);
  await act(async () => {
    createRoot(box as never).render(createElement(CaptureCardsView));
  });
});

beforeEach(async () => {
  holds = new CardHolds();
  held = new Map();
  focused = false;
  keysOn = null;
  page.body.focus();
  await draw();
});

describe('the focus on the capture cards', () => {
  test('a card clicked, then Tab to the next: the one clicked lets go after its time', async () => {
    // A click on A gives it the focus, and the window the keys, on A.
    cardOf(A).focus();
    await windowKeys(true, A);
    assert.equal(held.get(A), true);
    await press('Tab');
    assert.equal(keysOn, B);
    // A is held by nothing now: the focus went with the keys.
    assert.equal(held.get(A), false);
    assert.equal(focusOn(), cardOf(B).getAttribute('aria-label'));
    assert.equal(held.get(B), true);
    // And Tab back moves it again.
    await press('Tab');
    assert.equal(focusOn(), cardOf(A).getAttribute('aria-label'));
    assert.equal(held.get(A), true);
    assert.equal(held.get(B), false);
  });

  test('the keys moved to a card by the core take the focus there', async () => {
    await windowKeys(true, B);
    assert.equal(focusOn(), cardOf(B).getAttribute('aria-label'));
    assert.equal(held.get(B), true);
  });

  test('as the keys leave the cards, the focus leaves the card and its hold ends', async () => {
    cardOf(A).focus();
    await windowKeys(true, A);
    await press('Tab');
    assert.equal(held.get(B), true);
    await windowKeys(false, null);
    assert.equal(focusOn(), 'nothing');
    assert.equal(held.get(A), false);
    assert.equal(held.get(B), false);
  });

  test('a focus put on a card without the keys is let be', async () => {
    // VoiceOver's focus, with the window never given the keys.
    cardOf(B).focus();
    await draw();
    assert.equal(focusOn(), cardOf(B).getAttribute('aria-label'));
    assert.equal(held.get(B), true);
  });

  test('after Tab, a click on another card: that card lets go once the pointer leaves', async () => {
    await windowKeys(true, A);
    await press('Tab');
    heard({ do: 'hold', id: A, on: true, by: 'pointer' });
    cardOf(A).focus();
    await draw();
    heard({ do: 'hold', id: A, on: false, by: 'pointer' });
    await draw();
    assert.equal(keysOn, B);
    assert.equal(held.get(A), false);
    assert.equal(held.get(B), true);
  });
});
