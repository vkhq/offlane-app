// SPDX-License-Identifier: GPL-3.0-or-later
// A scrolling capture's preview, with a fake core, a fake window, a fake
// screen and a fake clock: when its window is made, shown and goes, what
// is asked of the core and how often, what it draws, and what of the
// core's answers it refuses.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { SCROLL_TOPIC } from 'offlane-core/shared/capture/scroll';
import { CAPTURE_TOPIC } from 'offlane-core/shared/capture/types';

import {
  ASKED_WIDTH,
  POLL_MS,
  type PreviewWindow,
  previewOf,
  ScrollPreview,
} from '../../../main/capture/scrollPreview';
import {
  type Box,
  PREVIEW_PAD,
  PREVIEW_WIDTH,
  type PreviewView,
  previewBounds,
} from '../../../shared/capture/cardScreen';

const SCREEN: Box = { x: 0, y: 25, width: 1512, height: 957 };
const JPEG = Buffer.from('a small picture').toString('base64');

/** A promise's callbacks, and those after them, run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

class FakeWindow implements PreviewWindow {
  views: (PreviewView | null)[] = [];
  bounds: Box | null = null;
  shown = false;
  destroyed = false;
  get view() {
    return this.views.at(-1) ?? null;
  }
  setBounds(bounds: Box) {
    this.bounds = bounds;
  }
  send(view: PreviewView | null) {
    this.views.push(view);
  }
  show() {
    this.shown = true;
  }
  hide() {
    this.shown = false;
  }
  destroy() {
    this.destroyed = true;
  }
}

let windows: FakeWindow[];
let asked: unknown[];
let answers: (() => Promise<unknown>)[];
let timers: { fn: () => void; ms: number; stopped: boolean }[];
let logged: string[];
let preview: ScrollPreview;

const picture = (width = 304, height = 900) => ({
  preview: { jpeg: JPEG, width, height },
});

beforeEach(() => {
  windows = [];
  asked = [];
  answers = [];
  timers = [];
  logged = [];
  preview = new ScrollPreview({
    call: (method, params) => {
      assert.equal(method, 'capture.preview');
      asked.push(params);
      const next = answers.shift();
      return next ? next() : Promise.resolve(picture());
    },
    makeWindow: () => {
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    workArea: () => SCREEN,
    log: (line) => logged.push(line),
    later: (fn, ms) => {
      const timer = { fn, ms, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
  });
});

/** Runs the poll timer that is waiting. */
const tick = () => {
  const timer = timers.find((one) => !one.stopped);
  assert.ok(timer, 'a poll is waiting');
  timer.stopped = true;
  assert.equal(timer.ms, POLL_MS);
  timer.fn();
};

const grows = (height = 900, needs?: 'accessibility') =>
  preview.heard(SCROLL_TOPIC, {
    width: 2400,
    height,
    frames: 2,
    ...(needs && { needs }),
  });

describe('a scrolling capture’s preview', () => {
  test('nothing is made until a scrolling capture grows', () => {
    preview.heard(CAPTURE_TOPIC, { id: 'x' });
    preview.heard('capture:cards', {});
    assert.equal(windows.length, 0);
    assert.equal(preview.active, false);
  });

  test('as it grows, the picture so far is asked for and drawn by the top right', async () => {
    grows();
    assert.equal(windows.length, 1);
    assert.deepEqual(asked, [{ width: ASKED_WIDTH }]);
    assert.ok(ASKED_WIDTH >= 16 && ASKED_WIDTH <= 320);
    await settle();
    const [window] = windows;
    assert.equal(window.shown, true);
    assert.deepEqual(window.view, {
      picture: `data:image/jpeg;base64,${JPEG}`,
      width: 304,
      height: 900,
      needsAccess: false,
    });
    assert.deepEqual(
      window.bounds,
      previewBounds(SCREEN, { width: 304, height: 900 }),
    );
    assert.equal(window.bounds?.width, PREVIEW_WIDTH);
    assert.equal(
      window.bounds!.x + window.bounds!.width,
      SCREEN.x + SCREEN.width - 16,
    );
  });

  test('the preview grows with the picture, and no further than its share of the screen', () => {
    const short = previewBounds(SCREEN, { width: 304, height: 200 });
    const longer = previewBounds(SCREEN, { width: 304, height: 900 });
    const longest = previewBounds(SCREEN, { width: 304, height: 30000 });
    assert.ok(short.height < longer.height);
    assert.ok(longer.height < longest.height);
    assert.ok(longest.height <= SCREEN.height * 0.6 + 2 * PREVIEW_PAD);
    // It stays in the top part of the screen, clear of the bar at its foot.
    assert.ok(longest.y + longest.height < SCREEN.y + SCREEN.height * 0.7);
  });

  test('one picture is asked for at a time, and once more for what came meanwhile', async () => {
    let answer!: (value: unknown) => void;
    answers.push(() => new Promise((resolve) => (answer = resolve)));
    grows(400);
    grows(500);
    grows(600);
    assert.equal(asked.length, 1);
    answer(picture(304, 400));
    await settle();
    assert.equal(asked.length, 2);
    assert.equal(windows[0].view?.height, 900);
  });

  test('it is asked again while the core tells nothing, and ends once no capture is under way', async () => {
    grows();
    await settle();
    tick();
    await settle();
    assert.equal(asked.length, 2);
    answers.push(() => Promise.resolve({ preview: null }));
    tick();
    await settle();
    assert.equal(windows[0].destroyed, true);
    assert.equal(preview.active, false);
    assert.ok(timers.every((one) => one.stopped));
  });

  test('the capture taken ends it, and the next one makes a new window', async () => {
    grows();
    await settle();
    preview.heard(CAPTURE_TOPIC, { id: 'x' });
    assert.equal(windows[0].destroyed, true);
    assert.ok(timers.every((one) => one.stopped));
    grows();
    assert.equal(windows.length, 2);
  });

  test('an answer coming after the capture ended draws nothing', async () => {
    let answer!: (value: unknown) => void;
    answers.push(() => new Promise((resolve) => (answer = resolve)));
    grows();
    preview.heard(CAPTURE_TOPIC, { id: 'x' });
    answer(picture());
    await settle();
    assert.deepEqual(windows[0].views, []);
  });

  test('where Offlane can’t scroll, it says how to let it, picture or not', async () => {
    answers.push(() => Promise.resolve(picture()));
    grows(900, 'accessibility');
    await settle();
    assert.equal(windows[0].view?.needsAccess, true);
    assert.equal(windows[0].shown, true);
  });

  test('nothing shows before there is a picture', async () => {
    answers.push(() => new Promise(() => {}));
    grows();
    await settle();
    assert.equal(windows[0].shown, false);
  });

  test('a core that fails ends the preview, and says why', async () => {
    answers.push(() => Promise.reject(new Error('The core is away')));
    grows();
    await settle();
    assert.equal(windows[0].destroyed, true);
    assert.match(logged.join('\n'), /The core is away/);
  });

  test('an answer that isn’t a picture is not drawn', async () => {
    answers.push(() =>
      Promise.resolve({
        preview: { jpeg: 'not base64!', width: 1, height: 1 },
      }),
    );
    grows();
    await settle();
    assert.deepEqual(windows[0].views, []);
    assert.equal(windows[0].destroyed, false);
    assert.equal(logged.length, 1);
  });

  test('what the core tells that isn’t a capture growing is let be', () => {
    preview.heard(SCROLL_TOPIC, null);
    preview.heard(SCROLL_TOPIC, { width: '1', height: 2 });
    assert.equal(windows.length, 0);
  });

  test('stopping takes the window away', async () => {
    grows();
    await settle();
    preview.stop();
    assert.equal(windows[0].destroyed, true);
  });
});

describe('the core’s preview answer', () => {
  test('a picture, as a data URL', () => {
    assert.deepEqual(previewOf(picture(10, 20)), {
      picture: `data:image/jpeg;base64,${JPEG}`,
      width: 10,
      height: 20,
    });
  });

  test('no capture under way', () => {
    assert.equal(previewOf({ preview: null }), null);
  });

  test('anything else is refused', () => {
    for (const answer of [
      null,
      'x',
      {},
      { preview: 'x' },
      { preview: { jpeg: '', width: 1, height: 1 } },
      { preview: { jpeg: JPEG, width: 0, height: 1 } },
      { preview: { jpeg: JPEG, width: 1.5, height: 1 } },
      { preview: { jpeg: JPEG, width: 1, height: -1 } },
      { preview: { jpeg: `${JPEG}"><script>`, width: 1, height: 1 } },
      { preview: { jpeg: 'A'.repeat(4_000_004), width: 1, height: 1 } },
    ]) {
      assert.equal(previewOf(answer), undefined, JSON.stringify(answer));
    }
  });
});
