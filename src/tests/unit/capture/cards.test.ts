// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards on screen, with a fake core, fake windows, a fake
// screen and a fake clock: what is asked of the core and when, where the
// cards show and when they go, what a page may ask and which window may
// ask it, what the keyboard reaches, and the pinned pictures' windows.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  CARDS_TOPIC,
  type CardStack,
  type CaptureCard,
} from 'offlane-core/shared/capture/card';
import { CAPTURE_TOPIC, type Capture } from 'offlane-core/shared/capture/types';
import type { Effect } from 'offlane-core/shared/launcher/effects';

import {
  CaptureCards,
  type CardMenuItem,
  type CardsWindow,
  IDLE_MS,
  KEPT_RUNS,
  pictureSize,
  type PinWindow,
  savedInOf,
} from '../../../main/capture/cards';
import {
  type Box,
  type CardsView,
  cardsBounds,
  NOTE_MS,
  type PagePoint,
  type PinView,
  takenTime,
} from '../../../shared/capture/cardScreen';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';

const DOWNLOADS = '/Users/a/Downloads';

const LEFT: Box = { x: 0, y: 25, width: 1512, height: 957 };
const RIGHT: Box = { x: 1512, y: 0, width: 1920, height: 1055 };

const capture = (id: string): Capture => ({
  id,
  kind: 'picture',
  width: 1600,
  height: 1000,
  scale: 2,
  app: 'Safari',
  at: 1_765_000_000_000,
});
const card = (id: string, held = false): CaptureCard => ({
  ...capture(id),
  held,
  until: held ? null : 1_765_000_008_000,
});
const stackOf = (
  cards: CaptureCard[],
  pins: Capture[] = [],
  keys: string | null = cards[0]?.id ?? null,
): CardStack => ({ cards, pins, keys, tabbed: null });

/** A promise's callbacks, and those after them, run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

class FakeCards implements CardsWindow {
  static next = 100;
  readonly pageId = FakeCards.next++;
  views: (CardsView | null)[] = [];
  bounds: Box | null = null;
  shown = false;
  clickThrough: boolean | null = null;
  destroyed = false;
  dragged: string[] = [];
  menus: CardMenuItem[][] = [];
  /** Where each menu was asked to show; undefined for at the pointer. */
  menuAt: (PagePoint | undefined)[] = [];
  closeMenu: (() => void) | null = null;
  constructor(readonly keys: (on: boolean) => void) {}
  get view() {
    return this.views.at(-1) ?? null;
  }
  setBounds(bounds: Box) {
    this.bounds = bounds;
  }
  send(view: CardsView | null) {
    this.views.push(view);
  }
  show() {
    this.shown = true;
  }
  hide() {
    this.shown = false;
  }
  setClickThrough(on: boolean) {
    this.clickThrough = on;
  }
  focused = 0;
  focus() {
    this.focused += 1;
  }
  dragOut(file: string) {
    this.dragged.push(file);
  }
  menu(items: CardMenuItem[], closed: () => void, at?: PagePoint) {
    this.menus.push(items);
    this.menuAt.push(at);
    this.closeMenu = closed;
  }
  destroy() {
    this.destroyed = true;
  }
}

class FakePin implements PinWindow {
  static next = 500;
  readonly pageId = FakePin.next++;
  views: PinView[] = [];
  destroyed = false;
  dragged: string[] = [];
  constructor(
    readonly capture: Capture,
    readonly bounds: Box,
    readonly closed: () => void,
  ) {}
  send(view: PinView) {
    this.views.push(view);
  }
  dragOut(file: string) {
    this.dragged.push(file);
  }
  menu(_items: CardMenuItem[], closed: () => void) {
    closed();
  }
  destroy() {
    this.destroyed = true;
  }
}

/** The core, as far as the cards ask it. */
class FakeCore {
  calls: { method: string; params: unknown }[] = [];
  stack: CardStack = stackOf([]);
  /** What `capture.card.act` answers, or throws. */
  acted: unknown = { value: {}, effects: [] };
  failing = new Set<string>();
  call = async (method: string, params?: unknown): Promise<unknown> => {
    this.calls.push({ method, params });
    if (this.failing.has(method))
      throw new Error('That capture isn’t there any more');
    switch (method) {
      case 'capture.cards':
        return this.stack;
      case 'capture.file':
        return {
          path: `/Users/a/Library/Offlane/captures/${(params as { id: string }).id}.png`,
        };
      case 'capture.card.act':
        return this.acted;
      case 'recipes.list':
        return { recipes: [] };
      default:
        return this.stack;
    }
  };
  of(method: string) {
    return this.calls
      .filter((one) => one.method === method)
      .map((one) => one.params);
  }
}

let core: FakeCore;
let windows: FakeCards[];
let pins: FakePin[];
let area: Box;
let timers: { fn: () => void; ms: number; stopped: boolean }[];
let carried: Effect[][];
let logged: string[];
/** How often the Download Folder was asked for. */
let asked: number;
/** Each time the cards said whether any card is on screen. */
let shown: boolean[];
let cards: CaptureCards;

const run = (ms: number) => {
  for (const timer of timers.filter((one) => one.ms === ms && !one.stopped)) {
    timer.stopped = true;
    timer.fn();
  }
};

/** The core says the stack is now this. */
const tell = async (stack: CardStack) => {
  core.stack = stack;
  cards.heard(CARDS_TOPIC, stack);
  await settle();
};

beforeEach(() => {
  core = new FakeCore();
  windows = [];
  pins = [];
  area = LEFT;
  timers = [];
  carried = [];
  logged = [];
  asked = 0;
  shown = [];
  cards = new CaptureCards({
    call: core.call,
    makeCards: (keys) => {
      const made = new FakeCards(keys);
      windows.push(made);
      return made;
    },
    makePin: (one, bounds, closed) => {
      const made = new FakePin(one, bounds, closed);
      pins.push(made);
      return made;
    },
    workArea: () => area,
    picture: async (file, width, height) =>
      `data:image/png;base64,${file.length}x${width}x${height}`,
    carryOut: async (effects) => {
      carried.push(effects);
      return true;
    },
    recipesFor: async () => [{ id: 'r1', name: 'Shrink' }],
    downloadFolder: async () => {
      asked += 1;
      if (core.failing.has('settings.get')) throw new Error('No settings');
      return DOWNLOADS;
    },
    log: (line) => logged.push(line),
    onShown: (on) => shown.push(on),
    later: (fn, ms) => {
      const timer = { fn, ms, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
  });
});

describe('the cards', () => {
  test('are asked for once at start, which tells the core they are drawn', async () => {
    await cards.refresh();
    assert.deepEqual(core.of('capture.cards'), [undefined]);
    // None yet: no window is made.
    assert.equal(windows.length, 0);
  });

  test('show in the corner of the screen the capture was taken on', async () => {
    area = RIGHT;
    cards.heard(CAPTURE_TOPIC, capture(A));
    // The pointer has moved on by the time the stack comes.
    area = LEFT;
    await tell(stackOf([card(A)]));
    const [window] = windows;
    assert.deepEqual(window.bounds, cardsBounds(RIGHT, 1, false));
    assert.equal(window.shown, true);
    // Clicks go through but on a card.
    assert.equal(window.clickThrough, true);
    assert.equal(
      window.view?.cards[0].label,
      `Capture of Safari, ${takenTime(1_765_000_000_000)}, 1600 × 1000`,
    );
    // Its picture is read from where the core keeps it, and only main
    // knows where that is.
    assert.match(window.view?.cards[0].picture ?? '', /^data:image\/png/);
    assert.ok(!JSON.stringify(window.views).includes('/Users/'));
  });

  test('name each card and pin by what was taken, where the core says it', async () => {
    await tell(
      stackOf(
        [
          { ...card(A), taken: 'area' },
          { ...card(B), taken: 'window' },
        ],
        [{ ...capture(C), taken: 'screen' }],
      ),
    );
    const time = takenTime(1_765_000_000_000);
    assert.deepEqual(
      windows[0].view?.cards.map(({ label }) => label),
      [
        `Capture of Safari window, ${time}, 1600 × 1000`,
        `Capture of an area, ${time}, 1600 × 1000`,
      ],
    );
    assert.equal(
      pins[0].views.at(-1)?.label,
      `Capture of the screen, ${time}, 1600 × 1000`,
    );
  });

  test('stack the newest by the corner', async () => {
    await tell(stackOf([card(B), card(A)]));
    assert.deepEqual(
      windows[0].view?.cards.map(({ id }) => id),
      [A, B],
    );
  });

  test('hide with none, and free their window a while later', async () => {
    await tell(stackOf([card(A)]));
    await tell(stackOf([]));
    const [window] = windows;
    assert.equal(window.shown, false);
    assert.equal(window.view, null);
    assert.equal(window.destroyed, false);
    run(IDLE_MS);
    assert.equal(window.destroyed, true);
    // The next capture makes it again.
    await tell(stackOf([card(B)]));
    assert.equal(windows.length, 2);
    assert.equal(windows[1].shown, true);
  });

  test('keep their window while a capture comes back soon', async () => {
    await tell(stackOf([card(A)]));
    await tell(stackOf([]));
    await tell(stackOf([card(B)]));
    run(IDLE_MS);
    assert.equal(windows.length, 1);
    assert.equal(windows[0].destroyed, false);
  });

  test('a stack that isn’t one is not drawn', async () => {
    cards.heard(CARDS_TOPIC, { cards: 'many' });
    await settle();
    assert.equal(windows.length, 0);
  });
});

describe('what a card’s page may ask', () => {
  beforeEach(async () => {
    await tell(stackOf([card(A)]));
  });

  test('is taken only from the cards’ own window, about a card it shows', async () => {
    const page = windows[0].pageId;
    assert.equal(
      cards.fromPage(page + 1, { do: 'act', id: A, action: 'copy' }),
      false,
    );
    assert.equal(
      cards.fromPage(page, { do: 'act', id: B, action: 'copy' }),
      false,
    );
    assert.equal(
      cards.fromPage(page, { do: 'act', id: A, action: 'nope' }),
      false,
    );
    await settle();
    assert.deepEqual(core.of('capture.card.act'), []);
    assert.equal(
      cards.fromPage(page, { do: 'act', id: A, action: 'copy' }),
      true,
    );
    await settle();
    assert.deepEqual(core.of('capture.card.act'), [{ id: A, action: 'copy' }]);
  });

  test('is refused while the cards are hidden', async () => {
    const page = windows[0].pageId;
    await tell(stackOf([]));
    assert.equal(cards.fromPage(page, { do: 'tab', back: false }), false);
    assert.equal(cards.fromPage(page, { do: 'over', on: true }), false);
  });

  test('a copy is carried out as the launcher carries out its own', async () => {
    const effects: Effect[] = [{ kind: 'copy', files: ['/x/Capture.png'] }];
    core.acted = { value: { note: 'Copied' }, effects };
    cards.fromPage(windows[0].pageId, { do: 'act', id: A, action: 'copy' });
    await settle();
    assert.deepEqual(carried, [effects]);
    assert.deepEqual(windows[0].view?.cards[0].note, {
      text: 'Copied',
      tone: 'done',
    });
    run(NOTE_MS);
    assert.equal(windows[0].view?.cards[0].note, null);
  });

  test('Mark Up opens the tool through the launcher, and its note outlives the card', async () => {
    const open: Effect = {
      kind: 'openPage',
      request: { path: '/mark-up-image', items: [] },
    } as unknown as Effect;
    core.acted = { value: {}, effects: [open] };
    cards.fromPage(windows[0].pageId, { do: 'act', id: A, action: 'markup' });
    // The core takes the card away as it answers.
    await tell(stackOf([]));
    await settle();
    assert.deepEqual(carried, [[open]]);
  });

  test('a drag starts at once, from the card’s window, with the file main knows', async () => {
    await settle();
    cards.fromPage(windows[0].pageId, { do: 'drag', id: A });
    assert.deepEqual(windows[0].dragged, [
      `/Users/a/Library/Offlane/captures/${A}.png`,
    ]);
    // Nothing of a drag goes to the launcher's executor, whose drags are
    // the panel's.
    core.acted = {
      value: {},
      effects: [{ kind: 'dragOut', files: ['/x.png'] }],
    };
    cards.fromPage(windows[0].pageId, { do: 'act', id: A, action: 'copy' });
    await settle();
    assert.deepEqual(carried, []);
  });

  test('what failed is said on the card, in the core’s words', async () => {
    core.failing.add('capture.card.act');
    cards.fromPage(windows[0].pageId, { do: 'act', id: A, action: 'save' });
    await settle();
    assert.deepEqual(windows[0].view?.cards[0].note, {
      text: 'That capture isn’t there any more',
      tone: 'error',
    });
  });

  test('a note for a card that has gone shows on its own, then goes', async () => {
    core.acted = { value: { note: 'Saved to Desktop' }, effects: [] };
    cards.fromPage(windows[0].pageId, { do: 'act', id: A, action: 'save' });
    core.stack = stackOf([]);
    cards.heard(CARDS_TOPIC, core.stack);
    await settle();
    const [window] = windows;
    assert.equal(window.shown, true);
    assert.deepEqual(window.view?.note, {
      text: 'Saved to Desktop',
      tone: 'done',
    });
    assert.deepEqual(window.bounds, cardsBounds(LEFT, 0, true));
    run(NOTE_MS);
    assert.equal(window.shown, false);
  });

  test('the pointer over a card takes its clicks, and off it lets them through', () => {
    const page = windows[0].pageId;
    cards.fromPage(page, { do: 'over', on: true });
    assert.equal(windows[0].clickThrough, false);
    cards.fromPage(page, { do: 'over', on: false });
    assert.equal(windows[0].clickThrough, true);
  });

  test('a menu offers the rest, and recipes that take a picture', async () => {
    await settle();
    cards.fromPage(windows[0].pageId, { do: 'menu', id: A });
    await settle();
    const [items] = windows[0].menus;
    assert.deepEqual(
      items.map(({ label }) => label),
      ['Copy Text', 'Send to a Tool', 'Run Recipe', 'Delete'],
    );
    items[2].submenu?.[0].pick?.();
    await settle();
    assert.deepEqual(core.of('capture.card.act').at(-1), {
      id: A,
      action: 'recipe',
      recipe: 'r1',
    });
  });

  test('a menu VoiceOver asks for shows at its button, on a card sent on too', async () => {
    await settle();
    cards.fromPage(windows[0].pageId, { do: 'menu', id: A });
    await settle();
    // A click's menu shows at the pointer.
    assert.deepEqual(windows[0].menuAt, [undefined]);
    windows[0].closeMenu?.();
    await tell(stackOf([{ ...card(A), until: null, sent: { to: 'tool' } }]));
    cards.fromPage(windows[0].pageId, {
      do: 'menu',
      id: A,
      at: { x: 180, y: 130 },
    });
    await settle();
    assert.equal(windows[0].menus.length, 2);
    assert.deepEqual(windows[0].menuAt[1], { x: 180, y: 130 });
    assert.deepEqual(
      windows[0].menus[1].map(({ label }) => label),
      ['Copy Text', 'Send to a Tool', 'Run Recipe', 'Delete'],
    );
    windows[0].menus[1][3].pick?.();
    await settle();
    assert.deepEqual(core.of('capture.card.act').at(-1), {
      id: A,
      action: 'delete',
    });
  });

  test('an open menu keeps the window until it closes', async () => {
    await settle();
    cards.fromPage(windows[0].pageId, { do: 'menu', id: A });
    await settle();
    await tell(stackOf([]));
    assert.equal(windows[0].shown, true);
    windows[0].closeMenu?.();
    assert.equal(windows[0].shown, false);
  });
});

describe('a card sent on', () => {
  const sent = (id: string, job?: string): CaptureCard => ({
    ...card(id),
    until: null,
    sent: { to: 'recipe', ...(job !== undefined && { job }) },
  });
  const runView = (id: string, extra: object = {}) => ({
    id,
    recipeId: 'r1',
    name: 'Shrink Images',
    state: 'running',
    progress: 0,
    step: 1,
    steps: 1,
    files: 1,
    results: [],
    failed: [],
    startedAt: 1,
    ...extra,
  });
  const lines = () => windows[0].view?.cards[0].sent;

  test('to a tool says so', async () => {
    await tell(stackOf([{ ...card(A), until: null, sent: { to: 'tool' } }]));
    assert.deepEqual(lines(), ['Sent to a Tool']);
  });

  test('to a tool names it, then says where its run saved', async () => {
    const rotate = {
      to: 'tool',
      tool: { id: 'rotate-image', title: 'Rotate Images' },
      job: 'j1',
    } as const;
    await tell(stackOf([{ ...card(A), until: null, sent: rotate }]));
    assert.deepEqual(lines(), ['Sent to Rotate Images']);
    await tell(
      stackOf([
        {
          ...card(A),
          until: null,
          sent: { ...rotate, outcome: 'done', savedTo: 'download-folder' },
        },
      ]),
    );
    assert.deepEqual(lines(), [
      'Ran Rotate Images',
      'Saved in the Download Folder',
    ]);
  });

  test('to a recipe, ended as the core says though its run was heard running', async () => {
    await tell(stackOf([card(A)]));
    cards.fromPage(windows[0].pageId, { do: 'menu', id: A });
    await settle();
    windows[0].menus[0][2].submenu?.[0].pick?.();
    cards.heardRun(runView('run-1'));
    await tell(stackOf([sent(A, 'run-1')]));
    assert.deepEqual(lines(), ['Running Shrink Images']);
    await tell(
      stackOf([
        {
          ...sent(A, 'run-1'),
          sent: {
            to: 'recipe',
            job: 'run-1',
            outcome: 'done',
            savedTo: 'download-folder',
          },
        },
      ]),
    );
    assert.deepEqual(lines(), [
      'Ran Shrink Images',
      'Saved in the Download Folder',
    ]);
  });

  test('a card not sent on says nothing more', async () => {
    await tell(stackOf([card(A)]));
    assert.deepEqual(lines(), []);
  });

  test('to a recipe from its menu says its name, then how its run went', async () => {
    await tell(stackOf([card(A)]));
    cards.fromPage(windows[0].pageId, { do: 'menu', id: A });
    await settle();
    windows[0].menus[0][2].submenu?.[0].pick?.();
    // The recipe asks its options first: no run yet.
    await tell(stackOf([sent(A)]));
    assert.deepEqual(lines(), ['Sent to Shrink']);
    // The run is told before the card says it started it.
    cards.heardRun(runView('run-1'));
    await tell(stackOf([sent(A, 'run-1')]));
    assert.deepEqual(lines(), ['Running Shrink Images']);
    cards.heardRun(
      runView('run-1', {
        state: 'done',
        results: [`${DOWNLOADS}/Shot.jpg`],
      }),
    );
    await settle();
    assert.deepEqual(lines(), [
      'Ran Shrink Images',
      'Saved in the Download Folder',
    ]);
    // The page is told the folder's name at most, never a path.
    assert.ok(!JSON.stringify(windows[0].views).includes('/Users/'));
  });

  test('is drawn again only as its run’s state changes, not its progress', async () => {
    await tell(stackOf([sent(A, 'run-1')]));
    cards.heardRun(runView('run-1'));
    await settle();
    const drawn = windows[0].views.length;
    for (const progress of [10, 50, 90]) {
      cards.heardRun(runView('run-1', { progress }));
    }
    await settle();
    assert.equal(windows[0].views.length, drawn);
    // Done is told twice; the Download Folder is asked once.
    const done = runView('run-1', {
      state: 'done',
      results: [`${DOWNLOADS}/a.jpg`],
    });
    cards.heardRun(done);
    cards.heardRun(done);
    await settle();
    assert.equal(asked, 1);
    assert.deepEqual(lines(), [
      'Ran Shrink Images',
      'Saved in the Download Folder',
    ]);
  });

  test('says a run that failed, or was cancelled', async () => {
    await tell(stackOf([sent(A, 'run-1'), sent(B, 'run-2')]));
    cards.heardRun(runView('run-1', { state: 'failed' }));
    cards.heardRun(runView('run-2', { state: 'cancelled' }));
    await settle();
    assert.deepEqual(
      windows[0].view?.cards.map((one) => one.sent),
      [['Shrink Images was cancelled'], ['Shrink Images didn’t work']],
    );
  });

  test('another card’s run, or one that isn’t one, changes nothing', async () => {
    await tell(stackOf([sent(A, 'run-1')]));
    const drawn = windows[0].views.length;
    cards.heardRun(runView('run-9', { state: 'done' }));
    for (const raw of [
      null,
      'run-1',
      runView('run-1', { state: 'lost' }),
      runView('run-1', { results: 'all' }),
      runView('', {}),
    ]) {
      cards.heardRun(raw);
    }
    await settle();
    assert.equal(windows[0].views.length, drawn);
    assert.deepEqual(lines(), ['Running a Recipe']);
  });

  test('without the Download Folder, says it ran and logs why', async () => {
    core.failing.add('settings.get');
    await tell(stackOf([sent(A, 'run-1')]));
    cards.heardRun(
      runView('run-1', { state: 'done', results: [`${DOWNLOADS}/a.jpg`] }),
    );
    await settle();
    assert.deepEqual(lines(), ['Ran Shrink Images']);
    assert.match(logged.at(-1) ?? '', /Download Folder couldn’t be asked/);
  });

  test('keeps only the most recent runs', async () => {
    cards.heardRun(runView('run-0', { state: 'failed' }));
    for (let i = 1; i <= KEPT_RUNS; i++) cards.heardRun(runView(`run-${i}`));
    await tell(stackOf([sent(A, 'run-0'), sent(B, `run-${KEPT_RUNS}`)]));
    assert.deepEqual(
      windows[0].view?.cards.map((one) => one.sent),
      [['Running Shrink Images'], ['Running a Recipe']],
    );
  });

  test('keeps the run of a card still there, however many runs follow', async () => {
    await tell(stackOf([sent(A, 'run-0')]));
    cards.heardRun(runView('run-0', { state: 'failed' }));
    for (let i = 1; i <= KEPT_RUNS * 2; i++) {
      cards.heardRun(runView(`run-${i}`));
    }
    // The stack is told again, as it is when the pointer comes onto it.
    await tell(stackOf([sent(A, 'run-0')]));
    assert.deepEqual(lines(), ['Shrink Images didn’t work']);
  });
});

describe('where a run’s results went', () => {
  test('the Download Folder, however its path ends', () => {
    assert.equal(savedInOf([`${DOWNLOADS}/a.jpg`], DOWNLOADS), 'download');
    assert.equal(
      savedInOf([`${DOWNLOADS}/a.jpg`], `${DOWNLOADS}/`),
      'download',
    );
  });

  test('another folder by its name alone', () => {
    assert.deepEqual(
      savedInOf(
        ['/Users/a/Invoices/a.jpg', '/Users/a/Invoices/b.jpg'],
        DOWNLOADS,
      ),
      { folder: 'Invoices' },
    );
  });

  test('nothing for none, more than one folder, or what isn’t a path', () => {
    assert.equal(savedInOf([], DOWNLOADS), null);
    assert.equal(savedInOf(['/a/x.jpg', '/b/y.jpg'], DOWNLOADS), null);
    assert.equal(savedInOf(['x.jpg'], DOWNLOADS), null);
    assert.equal(savedInOf(['/x.jpg'], DOWNLOADS), null);
  });
});

describe('the keyboard', () => {
  test('reaches only the card the core says, and its keys are the core’s', async () => {
    await tell(stackOf([card(B), card(A)], [], B));
    const page = windows[0].pageId;
    windows[0].keys(true);
    await settle();
    cards.fromPage(page, { do: 'key', id: A, key: '⌘C' });
    cards.fromPage(page, { do: 'key', id: B, key: '⌘Z' });
    await settle();
    assert.deepEqual(core.of('capture.card.act'), []);
    cards.fromPage(page, { do: 'key', id: B, key: '⌘C' });
    cards.fromPage(page, { do: 'key', id: B, key: 'Esc' });
    await settle();
    assert.deepEqual(core.of('capture.card.act'), [
      { id: B, action: 'copy' },
      { id: B, action: 'close' },
    ]);
  });

  test('holds the card it is on, and Tab is the core’s to move', async () => {
    await tell(stackOf([card(B), card(A)], [], B));
    const page = windows[0].pageId;
    windows[0].keys(true);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [{ id: B, on: true }]);
    assert.equal(windows[0].view?.focused, true);
    assert.equal(windows[0].view?.cards[1].keys, true);
    cards.fromPage(page, { do: 'tab', back: false });
    await settle();
    assert.deepEqual(core.of('capture.card.moveKeys'), [{ back: false }]);
    await tell(stackOf([card(B, true), card(A)], [], A));
    assert.deepEqual(core.of('capture.card.hold').slice(1), [
      { id: B, on: false },
      { id: A, on: true },
    ]);
    windows[0].keys(false);
    await settle();
    assert.deepEqual(core.of('capture.card.hold').at(-1), { id: A, on: false });
  });

  test('a card the pointer is on stays held as the keys leave it', async () => {
    await tell(stackOf([card(A)]));
    const page = windows[0].pageId;
    cards.fromPage(page, { do: 'hold', id: A, on: true });
    windows[0].keys(true);
    windows[0].keys(false);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [{ id: A, on: true }]);
  });
});

describe('the launcher’s panel open', () => {
  test('holds every card on screen, and lets go as it closes', async () => {
    await tell(stackOf([card(B), card(A)]));
    cards.panelOpen(true);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [
      { id: B, on: true },
      { id: A, on: true },
    ]);
    // A capture taken meanwhile stays too.
    await tell(stackOf([card(C), card(B), card(A)]));
    assert.deepEqual(core.of('capture.card.hold').at(-1), { id: C, on: true });
    cards.panelOpen(false);
    await settle();
    const letGo = core.of('capture.card.hold').slice(-3) as {
      id: string;
      on: boolean;
    }[];
    assert.deepEqual(
      letGo.map(({ id }) => id).toSorted(),
      [A, B, C].toSorted(),
    );
    assert.ok(letGo.every(({ on }) => !on));
    // Closed, a new card isn't held.
    const told = core.of('capture.card.hold').length;
    await tell(stackOf([card(D), card(C), card(B), card(A)]));
    assert.equal(core.of('capture.card.hold').length, told);
  });

  test('a card the pointer is on stays held as the panel closes', async () => {
    await tell(stackOf([card(A)]));
    cards.fromPage(windows[0].pageId, { do: 'hold', id: A, on: true });
    cards.panelOpen(true);
    cards.panelOpen(false);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [{ id: A, on: true }]);
  });

  test('stopped, tells the core nothing', async () => {
    await tell(stackOf([card(A)]));
    cards.stop();
    cards.panelOpen(true);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), []);
  });
});

describe('going to the cards', () => {
  test('says when cards come on screen and when the last goes', async () => {
    assert.equal(cards.cardsShown(), false);
    await tell(stackOf([card(A)]));
    assert.equal(cards.cardsShown(), true);
    await tell(stackOf([card(B), card(A)]));
    // Only pins: no card to go to.
    await tell(stackOf([], [capture(C)]));
    assert.equal(cards.cardsShown(), false);
    await tell(stackOf([card(A)]));
    cards.stop();
    assert.equal(cards.cardsShown(), false);
    assert.deepEqual(shown, [true, false, true, false]);
  });

  test('gives the cards the keys, and the card they reach stays', async () => {
    assert.equal(cards.reach(), false);
    assert.equal(windows.length, 0);
    await tell(stackOf([card(A)]));
    assert.equal(cards.reach(), true);
    assert.equal(windows[0].focused, 1);
    // The window has the keys, as it tells.
    windows[0].keys(true);
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [{ id: A, on: true }]);
    assert.equal(windows[0].view?.focused, true);
  });

  test('is refused once the cards are gone', async () => {
    await tell(stackOf([card(A)]));
    await tell(stackOf([]));
    assert.equal(cards.reach(), false);
    assert.equal(windows[0].focused, 0);
    await tell(stackOf([card(A)]));
    cards.stop();
    assert.equal(cards.reach(), false);
  });

  test('the focus on a card holds it, past the pointer leaving it', async () => {
    await tell(stackOf([card(A)]));
    const page = windows[0].pageId;
    cards.fromPage(page, { do: 'hold', id: A, on: true, by: 'focus' });
    cards.fromPage(page, { do: 'hold', id: A, on: true, by: 'pointer' });
    cards.fromPage(page, { do: 'hold', id: A, on: false, by: 'pointer' });
    await settle();
    assert.deepEqual(core.of('capture.card.hold'), [{ id: A, on: true }]);
    cards.fromPage(page, { do: 'hold', id: A, on: false, by: 'focus' });
    await settle();
    assert.deepEqual(core.of('capture.card.hold').at(-1), {
      id: A,
      on: false,
    });
  });
});

describe('the size of a picture asked for', () => {
  const most = { width: 400, height: 300 };
  test('is in the capture’s own proportions, so it isn’t stretched', () => {
    const wide = pictureSize({ width: 1600, height: 400 }, most);
    assert.deepEqual(wide, { width: 400, height: 100 });
    const tall = pictureSize({ width: 1000, height: 30000 }, most);
    assert.deepEqual(tall, { width: 10, height: 300 });
  });
  test('is never larger than the capture, and is the most for one unknown', () => {
    const small = { width: 80, height: 62 };
    assert.deepEqual(pictureSize(small, most), small);
    assert.deepEqual(pictureSize(undefined, most), most);
  });
});

describe('pinned pictures', () => {
  test('each has a window of its own, by the screen its card was on', async () => {
    area = RIGHT;
    cards.heard(CAPTURE_TOPIC, capture(A));
    await tell(stackOf([card(A)]));
    area = LEFT;
    await tell(stackOf([], [capture(A)]));
    assert.equal(pins.length, 1);
    const [pin] = pins;
    assert.ok(pin.bounds.x >= RIGHT.x);
    // A larger picture than a card's.
    await settle();
    assert.match(pin.views.at(-1)?.picture ?? '', /x1600x1000$/);
    assert.equal(
      pin.views.at(-1)?.label,
      `Capture of Safari, ${takenTime(1_765_000_000_000)}, 1600 × 1000`,
    );
  });

  test('take keys and actions only from their own window', async () => {
    await tell(stackOf([], [capture(A), capture(B)]));
    const [first, second] = pins;
    assert.equal(
      cards.fromPage(second.pageId, { do: 'key', id: A, key: 'Esc' }),
      false,
    );
    assert.equal(
      cards.fromPage(first.pageId, { do: 'key', id: A, key: 'Esc' }),
      true,
    );
    await settle();
    assert.deepEqual(core.of('capture.card.act'), [{ id: A, action: 'unpin' }]);
    await settle();
    cards.fromPage(first.pageId, { do: 'drag', id: A });
    assert.equal(first.dragged.length, 1);
  });

  test('go as the core unpins them, without unpinning again', async () => {
    await tell(stackOf([], [capture(A)]));
    await tell(stackOf([]));
    assert.equal(pins[0].destroyed, true);
    pins[0].closed();
    await settle();
    assert.deepEqual(core.of('capture.card.act'), []);
  });

  test('one closed some other way is unpinned', async () => {
    await tell(stackOf([], [capture(A)]));
    pins[0].closed();
    await settle();
    assert.deepEqual(core.of('capture.card.act'), [{ id: A, action: 'unpin' }]);
  });

  test('stay pinned in the core as the app quits', async () => {
    await tell(stackOf([card(C)], [capture(A)]));
    cards.stop();
    pins[0].closed();
    await settle();
    assert.equal(pins[0].destroyed, true);
    assert.equal(windows[0].destroyed, true);
    assert.deepEqual(core.of('capture.card.act'), []);
    // Nothing more is drawn or taken.
    cards.heard(CARDS_TOPIC, stackOf([card(B)]));
    assert.equal(windows.length, 1);
    assert.equal(
      cards.fromPage(pins[0].pageId, { do: 'key', id: A, key: 'Esc' }),
      false,
    );
  });
});

describe('a core that fails', () => {
  test('says so in the log, and draws what it can', async () => {
    core.failing.add('capture.cards');
    await cards.refresh();
    assert.equal(windows.length, 0);
    assert.match(logged[0], /couldn’t be asked for/);
  });

  test('a card whose file can’t be found is drawn without its picture', async () => {
    core.failing.add('capture.file');
    await tell(stackOf([card(A)]));
    assert.equal(windows[0].view?.cards[0].picture, null);
    // And it can't be dragged, as there is no file to drag.
    cards.fromPage(windows[0].pageId, { do: 'drag', id: A });
    assert.deepEqual(windows[0].dragged, []);
  });
});
