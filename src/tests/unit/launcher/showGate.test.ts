// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  forgetAfterMs,
  keepsAtHide,
  keptAtShow,
  revealGate,
} from '../../../main/launcher/screen/showGate';
import { showPaints } from '../../../renderer/launcher/useSearch';

describe('how long a hidden page keeps its views', () => {
  test('kept until it shows again: told to keep them, and never told the time is up', () => {
    assert.equal(keepsAtHide('never'), true);
    assert.equal(forgetAfterMs('never', true), null);
  });

  test('kept for a while: told to keep them, until the time is up', () => {
    assert.equal(keepsAtHide(30), true);
    assert.equal(forgetAfterMs(30, true), 30_000);
    // Told to keep nothing after all (the page went), nothing is timed.
    assert.equal(forgetAfterMs(30, false), null);
  });

  test('not kept: dropped as it hides, with nothing timed', () => {
    assert.equal(keepsAtHide(0), false);
    assert.equal(forgetAfterMs(0, false), null);
  });
});

describe('whether the page is told at once what it shows', () => {
  const asked = Promise.resolve(true);

  test('a panel that never left the screen shows what it has', () => {
    assert.equal(
      keptAtShow({ live: true, toldKeep: false, kept: asked }),
      true,
    );
    assert.equal(keptAtShow({ live: true, toldKeep: true, kept: false }), true);
  });

  test('an answer the core has given already stands', () => {
    assert.equal(keptAtShow({ live: false, toldKeep: true, kept: true }), true);
    assert.equal(
      keptAtShow({ live: false, toldKeep: true, kept: false }),
      false,
    );
    assert.equal(
      keptAtShow({ live: false, toldKeep: false, kept: true }),
      true,
    );
  });

  test('a page that kept nothing as it hid is not made to wait for the core', () => {
    assert.equal(
      keptAtShow({ live: false, toldKeep: false, kept: asked }),
      false,
    );
  });

  test('a page told to keep its place waits for the core to say', () => {
    assert.equal(
      keptAtShow({ live: false, toldKeep: true, kept: asked }),
      null,
    );
  });
});

describe('the reveal gate in main', () => {
  test('reveals only for the show waiting, once', () => {
    const gate = revealGate();
    gate.wait(3);
    assert.equal(gate.painted(2), false);
    assert.equal(gate.painted(3), true);
    assert.equal(gate.painted(3), false);
  });

  test('a paint while no show waits reveals nothing', () => {
    const gate = revealGate();
    assert.equal(gate.painted(1), false);
    gate.wait(1);
    gate.end();
    assert.equal(gate.painted(1), false);
  });

  test('a newer show cancels an older one’s paint', () => {
    const gate = revealGate();
    gate.wait(1);
    gate.wait(3);
    assert.equal(gate.painted(1), false);
    assert.equal(gate.painted(3), true);
  });

  test('what the page sends is untrusted: only the very number counts', () => {
    const gate = revealGate();
    gate.wait(5);
    for (const wrong of ['5', 5.5, Number.NaN, null, undefined, { seq: 5 }]) {
      assert.equal(gate.painted(wrong), false, String(wrong));
    }
    assert.equal(gate.painted(5), true);
  });
});

describe('what a show waits for in the page', () => {
  test('drawn once both its state and its rows are in, in either order', () => {
    const paints = showPaints();
    paints.shown(1);
    assert.equal(paints.got(1, 'answer'), false);
    assert.equal(paints.got(1, 'state'), true);

    paints.shown(3);
    assert.equal(paints.got(3, 'state'), false);
    assert.equal(paints.got(3, 'state'), false);
    assert.equal(paints.got(3, 'answer'), true);
  });

  test('completes once only', () => {
    const paints = showPaints();
    paints.shown(1);
    paints.got(1, 'state');
    assert.equal(paints.got(1, 'answer'), true);
    assert.equal(paints.got(1, 'answer'), false);
    assert.equal(paints.current(), null);
  });

  test('nothing is drawn for a request asked while no show waits', () => {
    const paints = showPaints();
    assert.equal(paints.current(), null);
    assert.equal(paints.got(null, 'answer'), false);
    assert.equal(paints.got(null, 'state'), false);
  });

  test('a newer show drops what was in for the older one', () => {
    const paints = showPaints();
    paints.shown(1);
    const askedFor = paints.current();
    paints.got(1, 'state');
    paints.shown(3);
    // The older show's rows come in after the newer show began.
    assert.equal(paints.got(askedFor, 'answer'), false);
    assert.equal(paints.got(3, 'answer'), false);
    assert.equal(paints.got(3, 'state'), true);
  });
});

describe('a show from start to reveal, with fake paints', () => {
  /** Main and the page, joined as the panel's messages join them. */
  function panel() {
    const gate = revealGate();
    const paints = showPaints();
    const revealed: number[] = [];
    let seq = 0;
    return {
      show() {
        seq += 2;
        gate.wait(seq);
        paints.shown(seq);
        return seq;
      },
      /** The page reports a part, and paints the show if that completes it. */
      got(show: number | null, part: 'state' | 'answer') {
        if (paints.got(show, part)) this.paint(show);
      },
      paint(show: unknown) {
        if (gate.painted(show)) revealed.push(show as number);
      },
      revealed,
    };
  }

  test('no reveal before the show’s own rows are drawn', () => {
    const p = panel();
    const show = p.show();
    // The cleared page is drawn first: that frame reveals nothing.
    p.paint(show - 1);
    p.got(show, 'state');
    assert.deepEqual(p.revealed, []);
    p.got(show, 'answer');
    assert.deepEqual(p.revealed, [show]);
  });

  test('a show again before the first was drawn reveals with the newer rows', () => {
    const p = panel();
    const first = p.show();
    p.got(first, 'state');
    const second = p.show();
    p.got(first, 'answer');
    // The first show's frame, late, is ignored by main as well.
    p.paint(first);
    assert.deepEqual(p.revealed, []);
    p.got(second, 'answer');
    p.got(second, 'state');
    assert.deepEqual(p.revealed, [second]);
  });
});
