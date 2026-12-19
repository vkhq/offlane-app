// SPDX-License-Identifier: GPL-3.0-or-later
// The capture cards as main and their pages speak of them: what a page may
// send, how a key is named, what is believed of the core's stack, where
// the windows go, who holds a card, and what Settings may change.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CARD_KEYS,
  MAX_CARDS,
  MAX_PINS,
  PIN_KEYS,
} from 'offlane-core/shared/capture/card';
import {
  CARD_GAP,
  CARD_HEIGHT,
  CARD_PAD,
  CARD_WIDTH,
  CardHolds,
  CORNER_MARGIN,
  captureLabel,
  captureOptionsPatchOf,
  captureTitle,
  cardName,
  cardSentOf,
  cardStackOf,
  cardsBounds,
  keyNameOf,
  menuActions,
  MIN_PIN,
  NOTE_HEIGHT,
  pinBounds,
  screenActOf,
  sentLines,
  takenTime,
} from '../../../shared/capture/cardScreen';
import { keptName } from '../../../shared/capture/keptList';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

const capture = (id: string, extra: object = {}) => ({
  id,
  kind: 'picture',
  width: 2880,
  height: 1800,
  scale: 2,
  at: 1_765_000_000_000,
  ...extra,
});

const press = (key: string, code: string, mods: string[] = []) => ({
  key,
  code,
  metaKey: mods.includes('meta'),
  shiftKey: mods.includes('shift'),
  altKey: mods.includes('alt'),
  ctrlKey: mods.includes('ctrl'),
});

describe('a menu asked for by other than the pointer', () => {
  test('names where in the page it shows, made whole', () => {
    assert.deepEqual(
      screenActOf({ do: 'menu', id: A, at: { x: 120.4, y: 96.6 } }),
      {
        do: 'menu',
        id: A,
        at: { x: 120, y: 97 },
      },
    );
  });

  test('is refused at a point that isn’t one', () => {
    for (const at of [
      null,
      [1, 2],
      { x: 1 },
      { x: -1, y: 4 },
      { x: 4, y: Number.NaN },
      { x: Infinity, y: 4 },
      { x: 4, y: 1e9 },
      { x: '4', y: 4 },
    ]) {
      assert.equal(screenActOf({ do: 'menu', id: A, at }), null);
    }
    // A drag takes no point: it is left out.
    assert.deepEqual(screenActOf({ do: 'drag', id: A, at: { x: 1, y: 1 } }), {
      do: 'drag',
      id: A,
    });
  });
});

describe('what a card’s page may send', () => {
  test('each kind of message, as it is meant', () => {
    assert.deepEqual(screenActOf({ do: 'act', id: A, action: 'copy' }), {
      do: 'act',
      id: A,
      action: 'copy',
    });
    assert.deepEqual(screenActOf({ do: 'drag', id: A }), { do: 'drag', id: A });
    assert.deepEqual(screenActOf({ do: 'menu', id: A }), { do: 'menu', id: A });
    assert.deepEqual(screenActOf({ do: 'key', id: A, key: '⌘C' }), {
      do: 'key',
      id: A,
      key: '⌘C',
    });
    assert.deepEqual(screenActOf({ do: 'tab', back: true }), {
      do: 'tab',
      back: true,
    });
    // The pointer, where a page doesn't say.
    assert.deepEqual(screenActOf({ do: 'hold', id: A, on: false }), {
      do: 'hold',
      id: A,
      on: false,
      by: 'pointer',
    });
    assert.deepEqual(
      screenActOf({ do: 'hold', id: A, on: true, by: 'focus' }),
      { do: 'hold', id: A, on: true, by: 'focus' },
    );
    assert.equal(
      screenActOf({ do: 'hold', id: A, on: true, by: 'keys' }),
      null,
    );
    assert.deepEqual(screenActOf({ do: 'over', on: true }), {
      do: 'over',
      on: true,
    });
  });

  test('refuses what isn’t one, and keeps nothing extra', () => {
    for (const raw of [
      null,
      'copy',
      [],
      { do: 'act', id: A, action: 'format-disk' },
      // A recipe is picked from main's own menu, and a drag goes by its own
      // message.
      { do: 'act', id: A, action: 'recipe' },
      { do: 'act', id: A, action: 'drag' },
      { do: 'act', id: '../../etc/passwd', action: 'copy' },
      { do: 'act', id: 'not-an-id', action: 'copy' },
      { do: 'drag', id: '/Users/a/Desktop/x.png' },
      { do: 'key', id: A, key: '' },
      { do: 'key', id: A, key: 'x'.repeat(100) },
      { do: 'key', id: A, key: 3 },
      { do: 'tab', back: 'yes' },
      { do: 'hold', id: A },
      { do: 'over' },
      { do: 'open', id: A },
    ]) {
      assert.equal(screenActOf(raw), null, JSON.stringify(raw));
    }
    assert.deepEqual(screenActOf({ do: 'drag', id: A, path: '/etc/passwd' }), {
      do: 'drag',
      id: A,
    });
  });
});

describe('a key’s name', () => {
  test('is the one the core lists, for every key it lists', () => {
    const named = [
      keyNameOf(press('c', 'KeyC', ['meta'])),
      keyNameOf(press('s', 'KeyS', ['meta'])),
      keyNameOf(press('e', 'KeyE', ['meta'])),
      keyNameOf(press('C', 'KeyC', ['meta', 'shift'])),
      keyNameOf(press('p', 'KeyP', ['meta'])),
      keyNameOf(press('k', 'KeyK', ['meta'])),
      keyNameOf(press('Backspace', 'Backspace', ['meta'])),
      keyNameOf(press('Escape', 'Escape')),
    ];
    for (const { key } of [...CARD_KEYS, ...PIN_KEYS]) {
      assert.ok(named.includes(key), key);
    }
  });

  test('reads a letter by its place, whatever ⌥ or the layout makes it', () => {
    assert.equal(keyNameOf(press('ç', 'KeyC', ['alt', 'meta'])), '⌥⌘C');
    assert.equal(keyNameOf(press('ц', 'KeyW', ['meta'])), '⌘W');
  });

  test('names nothing for Tab, a modifier alone or a key with no name', () => {
    assert.equal(keyNameOf(press('Tab', 'Tab')), null);
    assert.equal(keyNameOf(press('Meta', 'MetaLeft', ['meta'])), null);
    assert.equal(keyNameOf(press('1', 'Digit1', ['meta'])), null);
  });
});

describe('the core’s stack, as it is believed', () => {
  const card = (id: string) => ({ ...capture(id), held: false, until: 5 });

  test('is taken as it is', () => {
    const stack = {
      cards: [card(A)],
      pins: [capture(B, { app: 'Safari' })],
      keys: A,
      tabbed: null,
    };
    assert.deepEqual(cardStackOf(stack), stack);
  });

  test('keeps what each capture was taken of, and drops a word it doesn’t know', () => {
    const stack = {
      cards: [
        { ...card(A), taken: 'area' },
        { ...card(B), taken: 'scrolling' },
      ],
      pins: [capture(C, { taken: 'screen' })],
      keys: A,
      tabbed: null,
    };
    const believed = cardStackOf(stack);
    assert.equal(believed?.cards[0].taken, 'area');
    // Not a reason to lose the card: only the word is left out.
    assert.equal(believed?.cards.length, 2);
    assert.equal('taken' in (believed?.cards[1] ?? {}), false);
    assert.equal(believed?.pins[0].taken, 'screen');
  });

  test('keeps where a card was sent, and the run it started', () => {
    const stack = {
      cards: [
        { ...card(A), until: null, sent: { to: 'recipe', job: 'run-1' } },
        { ...card(B), until: null, sent: { to: 'tool' } },
      ],
      pins: [],
      keys: null,
      tabbed: null,
    };
    assert.deepEqual(cardStackOf(stack), stack);
  });

  test('draws a card sent somewhere it doesn’t know as one not sent on', () => {
    const stack = cardStackOf({
      cards: [{ ...card(A), sent: { to: 'printer' } }],
      pins: [],
      keys: null,
      tabbed: null,
    });
    assert.deepEqual(stack?.cards[0], card(A));
  });

  test('takes a run id only as a short string', () => {
    assert.deepEqual(cardSentOf({ to: 'recipe', job: 'r' }), {
      to: 'recipe',
      job: 'r',
    });
    for (const job of ['', 'x'.repeat(201), 7, null, {}]) {
      assert.deepEqual(cardSentOf({ to: 'recipe', job }), { to: 'recipe' });
    }
    // What the core says beyond that isn't kept.
    assert.deepEqual(cardSentOf({ to: 'tool', job: 'r', path: '/x' }), {
      to: 'tool',
      job: 'r',
    });
    for (const raw of [null, 'tool', [], { to: 'Tool' }]) {
      assert.equal(cardSentOf(raw), null);
    }
  });

  test('keeps the tool, how its run ended and where it saved', () => {
    assert.deepEqual(
      cardSentOf({
        to: 'tool',
        tool: { id: 'rotate-image', title: 'Rotate Images' },
        job: 'j1',
        outcome: 'done',
        results: ['Shot.png'],
        savedTo: 'download-folder',
        savedWhy: 'capture',
        note: 'Saved as Shot.png',
        undone: true,
      }),
      {
        to: 'tool',
        tool: { id: 'rotate-image', title: 'Rotate Images' },
        job: 'j1',
        outcome: 'done',
        savedTo: 'download-folder',
        note: 'Saved as Shot.png',
        undone: true,
      },
    );
    // Each part that doesn't fit is left out on its own.
    assert.deepEqual(
      cardSentOf({
        to: 'recipe',
        tool: { id: 'rotate-image', title: 'x'.repeat(201) },
        outcome: 'lost',
        savedTo: '/Users/me',
        note: 7,
        undone: 'yes',
      }),
      { to: 'recipe' },
    );
    for (const tool of [null, 'Rotate Images', { title: 'Rotate' }]) {
      assert.deepEqual(cardSentOf({ to: 'tool', tool }), { to: 'tool' });
    }
    assert.deepEqual(cardSentOf({ to: 'tool', note: 'x'.repeat(301) }), {
      to: 'tool',
    });
    // A page is never given a path, even inside an error's words.
    assert.deepEqual(
      cardSentOf({
        to: 'tool',
        outcome: 'failed',
        note: "Shot.png: ENOENT: no such file, open '/Users/me/Shot.png'",
      }),
      { to: 'tool', outcome: 'failed' },
    );
  });

  test('names the keyboard’s card only where there is one', () => {
    assert.equal(
      cardStackOf({ cards: [card(A)], pins: [], keys: B, tabbed: B })?.keys,
      null,
    );
  });

  test('isn’t one where any card doesn’t fit, or there are too many', () => {
    for (const raw of [
      null,
      { cards: [], pins: 'none', keys: null, tabbed: null },
      { cards: [{ ...card(A), id: 'x' }], pins: [], keys: null, tabbed: null },
      { cards: [{ ...card(A), held: 'yes' }], pins: [], keys: null },
      { cards: [{ ...card(A), until: 'soon' }], pins: [], keys: null },
      { cards: [{ ...card(A), scale: 99 }], pins: [], keys: null },
      { cards: [{ ...card(A), width: 0 }], pins: [], keys: null },
      {
        cards: Array.from({ length: MAX_CARDS + 1 }, () => card(A)),
        pins: [],
        keys: null,
      },
      {
        cards: [],
        pins: Array.from({ length: MAX_PINS + 1 }, () => capture(A)),
        keys: null,
      },
    ]) {
      assert.equal(cardStackOf(raw), null, JSON.stringify(raw)?.slice(0, 80));
    }
  });
});

describe('where the windows go', () => {
  const area = { x: 0, y: 25, width: 1512, height: 957 };
  const second = { x: 1512, y: -200, width: 1920, height: 1055 };

  test('the cards, in the bottom right corner, as tall as they are', () => {
    const one = cardsBounds(area, 1, false)!;
    assert.equal(one.width, CARD_WIDTH + 2 * CARD_PAD);
    assert.equal(one.height, CARD_HEIGHT + 2 * CARD_PAD);
    assert.equal(one.x + one.width, area.width - CORNER_MARGIN);
    assert.equal(one.y + one.height, area.y + area.height - CORNER_MARGIN);
    const three = cardsBounds(area, 3, true)!;
    assert.equal(
      three.height,
      3 * CARD_HEIGHT + NOTE_HEIGHT + 3 * CARD_GAP + 2 * CARD_PAD,
    );
    assert.equal(three.y + three.height, one.y + one.height);
  });

  test('on the screen it is given, and nowhere with nothing to show', () => {
    const there = cardsBounds(second, 2, false)!;
    assert.equal(
      there.x + there.width,
      second.x + second.width - CORNER_MARGIN,
    );
    assert.ok(there.y + there.height <= second.y + second.height);
    assert.equal(cardsBounds(area, 0, false), null);
    assert.ok(cardsBounds(area, 0, true));
  });

  test('a pin, at its own size in points, made smaller to fit', () => {
    const small = pinBounds(area, { width: 800, height: 400, scale: 2 }, 0);
    assert.equal(small.width, 400);
    assert.equal(small.height, 200);
    const large = pinBounds(area, { width: 5120, height: 2880, scale: 2 }, 0);
    assert.ok(large.width <= area.width * 0.45 + 1);
    assert.ok(Math.abs(large.width / large.height - 16 / 9) < 0.02);
    // A long scrolling capture keeps its shape, and a sliver stays usable.
    const tall = pinBounds(area, { width: 1600, height: 40_000, scale: 2 }, 0);
    assert.ok(tall.height <= area.height * 0.45 + 1);
    assert.ok(tall.width >= MIN_PIN);
  });

  test('further pins step away from the one before, and stay on screen', () => {
    const size = { width: 800, height: 400, scale: 2 };
    const first = pinBounds(area, size, 0);
    const next = pinBounds(area, size, 1);
    assert.ok(next.x < first.x && next.y < first.y);
    for (let index = 0; index < 20; index++) {
      const one = pinBounds(area, size, index);
      assert.ok(one.x >= area.x && one.y >= area.y);
    }
  });
});

describe('who holds a card', () => {
  test('the pointer and the keyboard both, let go only once both left', () => {
    const holds = new CardHolds();
    assert.deepEqual(holds.pointerOn(A, true), [{ id: A, on: true }]);
    assert.deepEqual(holds.keysOn(A), []);
    assert.deepEqual(holds.pointerOn(A, false), []);
    assert.deepEqual(holds.keysOn(B), [
      { id: A, on: false },
      { id: B, on: true },
    ]);
    assert.deepEqual(holds.keysOn(null), [{ id: B, on: false }]);
    assert.deepEqual(holds.pointerOn(B, false), []);
  });

  test('the focus, as VoiceOver moves it, holds a card as the pointer does', () => {
    const holds = new CardHolds();
    assert.deepEqual(holds.pointerOn(A, true, 'focus'), [{ id: A, on: true }]);
    // The pointer passing over and off it doesn't let it go.
    assert.deepEqual(holds.pointerOn(A, true), []);
    assert.deepEqual(holds.pointerOn(A, false), []);
    assert.deepEqual(holds.keysOn(A), []);
    assert.deepEqual(holds.keysOn(null), []);
    assert.deepEqual(holds.pointerOn(A, false, 'focus'), [
      { id: A, on: false },
    ]);
  });

  test('forgets cards that have gone, telling nothing of them', () => {
    const holds = new CardHolds();
    holds.pointerOn(A, true);
    holds.pointerOn(C, true, 'focus');
    holds.keysOn(B);
    holds.keep(new Set());
    assert.deepEqual(holds.pointerOn(A, false), []);
    assert.deepEqual(holds.pointerOn(C, false, 'focus'), []);
    assert.deepEqual(holds.keysOn(null), []);
  });

  test('the launcher’s panel open holds every card, and lets go as it closes', () => {
    const holds = new CardHolds();
    // The pointer was on B already: told once, and not let go of with the
    // panel.
    holds.pointerOn(B, true);
    assert.deepEqual(holds.panelOn(true, new Set([A, B])), [
      { id: A, on: true },
    ]);
    // A card that comes while it is open stays with the rest.
    assert.deepEqual(holds.keep(new Set([A, B, C])), [{ id: C, on: true }]);
    assert.deepEqual(holds.keep(new Set([A, B, C])), []);
    // One that goes is forgotten, telling nothing.
    assert.deepEqual(holds.keep(new Set([B, C])), []);
    assert.deepEqual(holds.panelOn(false, new Set([B, C])), [
      { id: C, on: false },
    ]);
    // Closed, a new card isn't held, and B is still the pointer's.
    assert.deepEqual(holds.keep(new Set([A, B, C])), []);
    assert.deepEqual(holds.pointerOn(B, false), [{ id: B, on: false }]);
  });
});

describe('words and menus', () => {
  test('a capture says what it is, of which app, when and how large', () => {
    const at = new Date(2026, 11, 18, 18, 46).getTime();
    assert.equal(
      captureLabel({ ...capture(A), kind: 'picture', app: 'Safari', at }),
      'Capture of Safari, 18:46, 2880 × 1800',
    );
    assert.equal(
      captureLabel({ ...capture(A), kind: 'picture', at }),
      'Capture, 18:46, 2880 × 1800',
    );
    assert.equal(
      captureLabel({ ...capture(A), kind: 'recording', app: 'Keynote', at }),
      'Recording of Keynote, 18:46, 2880 × 1800',
    );
  });

  test('a picture is named by what was taken, where the core says it', () => {
    const at = new Date(2026, 11, 18, 3, 0).getTime();
    const taken = (extra: object) => ({
      ...capture(A),
      kind: 'picture' as const,
      width: 800,
      height: 620,
      at,
      ...extra,
    });
    // An area isn't named by the app that was in front.
    const area = taken({ app: 'Google Chrome', taken: 'area' });
    assert.equal(captureTitle(area), 'Capture of an area');
    assert.equal(captureLabel(area), 'Capture of an area, 03:00, 800 × 620');
    const window = taken({ app: 'Google Chrome', taken: 'window' });
    assert.equal(captureTitle(window), 'Capture of Google Chrome window');
    assert.equal(
      captureLabel(window),
      'Capture of Google Chrome window, 03:00, 800 × 620',
    );
    const unnamed = taken({ taken: 'window' });
    assert.equal(captureTitle(unnamed), 'Capture of a window');
    assert.equal(
      captureLabel(unnamed),
      'Capture of a window, 03:00, 800 × 620',
    );
    const screen = taken({ app: 'Finder', taken: 'screen' });
    assert.equal(captureTitle(screen), 'Capture of the screen');
    assert.equal(
      captureLabel(screen),
      'Capture of the screen, 03:00, 800 × 620',
    );
    // What VoiceOver reads for a card starts with the same words.
    assert.equal(
      cardName({ label: captureLabel(area), sent: ['Sent to a Tool'] }),
      'Capture of an area, 03:00, 800 × 620, Sent to a Tool',
    );
    // Without it, as before.
    assert.equal(
      captureLabel(taken({ app: 'Google Chrome' })),
      'Capture of Google Chrome, 03:00, 800 × 620',
    );
    assert.equal(captureLabel(taken({})), 'Capture, 03:00, 800 × 620');
    // A recording is named by its app, as before.
    assert.equal(
      captureTitle({ kind: 'recording', app: 'Keynote', taken: 'screen' }),
      'Recording of Keynote',
    );
  });

  test('a card and the list of captures use one word and one time', () => {
    const one = {
      ...capture(A),
      kind: 'picture' as const,
      app: 'TextEdit',
      at: new Date(2026, 11, 18, 9, 5).getTime(),
    };
    assert.equal(captureTitle(one), 'Capture of TextEdit');
    assert.equal(keptName(one), 'Capture of TextEdit, 09:05');
    assert.ok(captureLabel(one).startsWith(`${keptName(one)}, `));
    assert.equal(takenTime(one.at), '09:05');
  });

  test('a card sent to a tool names it, then where its run saved', () => {
    // Which tool isn't known until one is picked in the launcher.
    assert.deepEqual(sentLines({ to: 'tool' }, null, null), ['Sent to a Tool']);
    const rotate = {
      to: 'tool',
      tool: { id: 'rotate-image', title: 'Rotate Images' },
      job: 'j1',
    } as const;
    assert.deepEqual(sentLines(rotate, null, null), ['Sent to Rotate Images']);
    assert.deepEqual(
      sentLines(
        { ...rotate, outcome: 'done', savedTo: 'download-folder' },
        null,
        null,
      ),
      ['Ran Rotate Images', 'Saved in the Download Folder'],
    );
    assert.deepEqual(
      sentLines({ ...rotate, outcome: 'done', savedTo: 'beside' }, null, null),
      ['Ran Rotate Images', 'Saved beside the capture'],
    );
    // No saved place given (none saved, or more than one place): that it
    // ran, and the core's line where it gives one.
    assert.deepEqual(sentLines({ ...rotate, outcome: 'done' }, null, null), [
      'Ran Rotate Images',
    ]);
    assert.deepEqual(
      sentLines(
        { ...rotate, outcome: 'done', note: 'Saved as Shot.png, Shot 2.png' },
        null,
        null,
      ),
      ['Ran Rotate Images', 'Saved as Shot.png, Shot 2.png'],
    );
    // The place, where given, rather than the note.
    assert.deepEqual(
      sentLines(
        {
          ...rotate,
          outcome: 'done',
          savedTo: 'download-folder',
          note: 'Saved as Shot.png',
        },
        null,
        null,
      ),
      ['Ran Rotate Images', 'Saved in the Download Folder'],
    );
    assert.deepEqual(
      sentLines(
        {
          ...rotate,
          outcome: 'failed',
          note: 'Shot.png: The file is damaged.',
        },
        null,
        null,
      ),
      ['Rotate Images didn’t work', 'Shot.png: The file is damaged.'],
    );
    assert.deepEqual(
      sentLines(
        { ...rotate, outcome: 'cancelled', note: 'Cancelled' },
        null,
        null,
      ),
      ['Rotate Images was cancelled'],
    );
    assert.deepEqual(
      sentLines(
        {
          ...rotate,
          outcome: 'done',
          savedTo: 'download-folder',
          undone: true,
          note: 'Undone: moved to the Trash',
        },
        null,
        null,
      ),
      ['Ran Rotate Images', 'Undone: moved to the Trash'],
    );
    // As the core gives it once the run is done, with or without a place.
    const tool = { id: 'rotate-image', title: 'Rotate Images' };
    assert.deepEqual(
      sentLines({ to: 'tool', tool, outcome: 'done' }, null, null),
      ['Ran Rotate Images'],
    );
    assert.deepEqual(
      sentLines(
        { to: 'tool', tool, outcome: 'done', savedTo: 'download-folder' },
        null,
        null,
      ),
      ['Ran Rotate Images', 'Saved in the Download Folder'],
    );
    // A tool not named that failed.
    assert.deepEqual(sentLines({ to: 'tool', outcome: 'failed' }, null, null), [
      'The tool didn’t work',
    ]);
  });

  test('a recipe’s run ends as the core says, whatever was heard of it', () => {
    const recipe = { to: 'recipe', job: 'run-1' } as const;
    const running = { state: 'running', savedIn: null } as const;
    // The run was never heard of, or still is running as heard: the core's
    // word that it ended is taken.
    assert.deepEqual(
      sentLines(
        { ...recipe, outcome: 'done', savedTo: 'download-folder' },
        'Pictures for the Web',
        null,
      ),
      ['Ran Pictures for the Web', 'Saved in the Download Folder'],
    );
    assert.deepEqual(
      sentLines(
        { ...recipe, outcome: 'done', savedTo: 'recipe-folder' },
        'Pictures for the Web',
        running,
      ),
      ['Ran Pictures for the Web', 'Saved in the recipe’s folder'],
    );
    // The folder's name, where main found the results in it.
    assert.deepEqual(
      sentLines(
        { ...recipe, outcome: 'done', savedTo: 'recipe-folder' },
        'Shrink',
        { state: 'done', savedIn: { folder: 'Invoices' } },
      ),
      ['Ran Shrink', 'Saved in “Invoices”'],
    );
    assert.deepEqual(
      sentLines(
        { ...recipe, outcome: 'failed', note: 'Shot.png: No space left.' },
        'Shrink',
        running,
      ),
      ['Shrink didn’t work', 'Shot.png: No space left.'],
    );
    // Ended before the card was told its run.
    assert.deepEqual(
      sentLines({ to: 'recipe', outcome: 'cancelled' }, 'Shrink', null),
      ['Shrink was cancelled'],
    );
  });

  test('a card sent to a recipe says how its run went', () => {
    const recipe = { to: 'recipe', job: 'run-1' } as const;
    // Still asking for its options: no run yet.
    assert.deepEqual(sentLines({ to: 'recipe' }, 'Shrink', null), [
      'Sent to Shrink',
    ]);
    assert.deepEqual(sentLines(recipe, 'Shrink', null), ['Running Shrink']);
    assert.deepEqual(
      sentLines(recipe, 'Shrink', { state: 'running', savedIn: null }),
      ['Running Shrink'],
    );
    assert.deepEqual(
      sentLines(recipe, 'Shrink', { state: 'done', savedIn: 'download' }),
      ['Ran Shrink', 'Saved in the Download Folder'],
    );
    assert.deepEqual(
      sentLines(recipe, 'Shrink', {
        state: 'done',
        savedIn: { folder: 'Invoices' },
      }),
      ['Ran Shrink', 'Saved in “Invoices”'],
    );
    assert.deepEqual(
      sentLines(recipe, 'Shrink', { state: 'done', savedIn: null }),
      ['Ran Shrink'],
    );
    assert.deepEqual(
      sentLines(recipe, 'Shrink', { state: 'failed', savedIn: null }),
      ['Shrink didn’t work'],
    );
    assert.deepEqual(
      sentLines(recipe, 'Shrink', { state: 'cancelled', savedIn: null }),
      ['Shrink was cancelled'],
    );
    // A recipe whose name isn't known yet.
    assert.deepEqual(sentLines(recipe, null, null), ['Running a Recipe']);
    assert.deepEqual(
      sentLines(recipe, null, { state: 'failed', savedIn: null }),
      ['The recipe didn’t work'],
    );
  });

  test('a card’s accessible name says where it was sent', () => {
    const label = 'Capture of TextEdit, 800 × 620';
    assert.equal(cardName({ label, sent: [] }), label);
    assert.equal(
      cardName({ label, sent: ['Ran Shrink', 'Saved in the Download Folder'] }),
      'Capture of TextEdit, 800 × 620, Ran Shrink, Saved in the Download Folder',
    );
  });

  test('a pin’s menu offers nothing only a card can do', () => {
    assert.deepEqual(menuActions('card'), ['text', 'tool', 'recipe', 'delete']);
    for (const action of menuActions('pin')) {
      assert.notEqual(action, 'pin');
      assert.notEqual(action, 'close');
    }
  });
});

describe('what Settings may change', () => {
  test('a wait the core offers, and the shadow', () => {
    assert.deepEqual(captureOptionsPatchOf({ delay: 5 }), { delay: 5 });
    assert.deepEqual(captureOptionsPatchOf({ shadow: false }), {
      shadow: false,
    });
  });

  test('nothing else', () => {
    assert.equal(captureOptionsPatchOf({ delay: 7 }), null);
    assert.equal(captureOptionsPatchOf({ delay: '5' }), null);
    assert.equal(captureOptionsPatchOf({ shadow: 'no' }), null);
    assert.equal(captureOptionsPatchOf([]), null);
    assert.deepEqual(captureOptionsPatchOf({ delay: 3, folder: '/tmp' }), {
      delay: 3,
    });
  });
});
