import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ScrollReport } from '../../../shared/launcher/frameTrace';
import {
  SCROLL_END_MS,
  scrollFrames,
} from '../../../renderer/launcher/scrollFrames';

/** A page with a list that can be unmounted and mounted again, a clock,
 *  and frames that come when the test says. */
function page(late: (frame: number) => number = () => 0) {
  let clock = 1000;
  /** How late the callbacks of the frame being drawn run, in ms. */
  let lateBy = 0;
  let drawn = 0;
  let list: EventTarget | null = new EventTarget();
  const queued: ((time: number) => void)[] = [];
  const sent: ScrollReport[] = [];
  const frames = scrollFrames({
    list: () => list,
    now: () => clock + lateBy,
    frame: (tick) => queued.push(tick),
    cancel: (handle) => {
      queued[handle - 1] = () => {};
    },
    send: (report) => void sent.push(report),
  });
  /** Draws a frame 16 ms on; its callbacks run `late` ms after it. */
  const draw = () => {
    clock += 16;
    lateBy = late(drawn);
    drawn += 1;
    const ticks = queued.splice(0);
    for (const tick of ticks) tick(clock);
    lateBy = 0;
  };
  /** Scrolls `target` for `count` frames, then waits for the end. */
  const scroll = (target: EventTarget | null, count: number) => {
    for (let at = 0; at < count; at += 1) {
      frames.scrolled(target);
      draw();
    }
    while (queued.length > 0 && clock < 100_000) draw();
  };
  return {
    frames,
    sent,
    scroll,
    draw,
    get list() {
      return list;
    },
    set list(value: EventTarget | null) {
      list = value;
    },
    wait: (ms: number) => {
      clock += ms;
    },
  };
}

describe('the frames of a scroll of the launcher’s list', () => {
  test('a scroll of the list is reported once it stops', () => {
    const p = page();
    p.scroll(p.list, 10);
    assert.equal(p.sent.length, 1);
    // The ten frames while it moved, and those drawn within 50 ms of the
    // last move, which still show it.
    assert.equal(p.sent[0].frames, 12);
    assert.equal(p.sent[0].dropped, 0);
    assert.ok(SCROLL_END_MS > 16);
  });

  test('a callback that runs late or early is no frame missed', () => {
    // Each frame's callbacks run 0.5 to 4 ms after it, as on a busy page.
    const late = [0.5, 3.8, 1.2, 3.5, 0.7, 2.9, 4, 0.6, 2, 3.1];
    const p = page((frame) => late[frame % late.length]);
    p.scroll(p.list, 60);
    assert.equal(p.sent.length, 1);
    assert.equal(p.sent[0].dropped, 0);
    assert.equal(p.sent[0].interval, 16);
  });

  test('a scroll of anything else in the page is left out', () => {
    const p = page();
    p.scroll(new EventTarget(), 10);
    p.scroll(null, 5);
    assert.equal(p.sent.length, 0);
  });

  test('while the list is unmounted nothing counts, and once mounted again its new element does', () => {
    const p = page();
    const old = p.list;
    p.list = null;
    p.scroll(old, 5);
    assert.equal(p.sent.length, 0);
    p.list = new EventTarget();
    // The old element's scrolls are no longer the list's.
    p.scroll(old, 5);
    assert.equal(p.sent.length, 0);
    p.scroll(p.list, 8);
    assert.equal(p.sent.length, 1);
    assert.equal(p.sent[0].frames, 10);
  });

  test('a list that goes mid-scroll says nothing of that scroll', () => {
    const p = page();
    p.frames.scrolled(p.list);
    p.draw();
    p.list = null;
    p.draw();
    p.draw();
    assert.equal(p.sent.length, 0);
  });

  test('stopping drops a scroll under way', () => {
    const p = page();
    p.frames.scrolled(p.list);
    p.draw();
    p.frames.stop();
    p.wait(1000);
    p.draw();
    assert.equal(p.sent.length, 0);
  });
});
