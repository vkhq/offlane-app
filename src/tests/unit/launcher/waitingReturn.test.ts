// ↵ in the launcher's search field with text the page hadn't heard of, as
// text set through accessibility (VoiceOver, dictation, another app) can
// be: ↵ waits for the rows for the field's text and runs the row selected
// among them, never the empty launcher's starting row. The page is played
// here as LauncherApp plays it: the rows for what it last heard, ranked as
// it ranks them, the row selected by the same rule, and ↵ through the same
// WaitingReturn.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { RankContext } from 'offlane-core/shared/launcher/rank';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { commandItems } from '../../../renderer/launcher/providers/commands';
import { orderResults } from '../../../renderer/launcher/useSearch';
import { selectedRow } from '../../../shared/launcher/screenRows';
import { WaitingReturn } from '../../../shared/launcher/waitingReturn';

// Used lately the way someone trying the captures would have: Capture
// Window on top of the empty launcher, Offlane Folder Settings, its
// starting row, below it.
const now = 1e12;
const learnt: RankContext = {
  frecency: {
    'command:capture-window': [9, now],
    'command:capture-area': [8, now],
    'command:offlane-folder-settings': [5, now],
  },
  affinity: {},
  now,
};
const suggested = [
  'command:capture-window',
  'command:capture-area',
  'command:offlane-folder-settings',
  'command:settings',
].map((id) => commandItems.find((one) => one.id === id)!);

/** The rows drawn for `query`, as the page draws them. */
const rowsFor = (query: string): LauncherItem[] =>
  query.trim()
    ? orderResults({ scope: null, text: query }, commandItems, learnt, [])
    : suggested;

/** The launcher page, as far as ↵ goes: the text it has heard (`query`),
 *  the text in the field, and the rows run. */
class Page {
  query = '';
  field = '';
  /** Text typed with files held, still being read as settings. */
  reading = false;
  ran: string[] = [];
  readonly waiting = new WaitingReturn();

  /** The row selected among the rows drawn for what the page heard. */
  selected(): LauncherItem | undefined {
    const rows = rowsFor(this.query);
    return rows[
      selectedRow({
        rows,
        query: this.query,
        chosen: -1,
        pressed: true,
        held: false,
      })
    ];
  }

  /** Typed: the field and the page both have it. */
  type(text: string) {
    this.field = text;
    this.take(text);
  }

  /** Set through accessibility with no event: only the field has it. */
  setQuietly(text: string) {
    this.field = text;
  }

  /** The page takes the field's text, as onChange does, and draws. */
  take(text: string, keepWaiting = false) {
    if (!keepWaiting) this.waiting.cancel();
    this.query = text;
    this.draw();
  }

  /** The rows for what the page heard are drawn: a ↵ waiting is done. */
  draw() {
    const waiting = this.waiting.drawn(this.query, this.reading);
    if (waiting) this.run(waiting.meta);
  }

  /** ↵ in the field, as the page's handler does it. */
  enter(meta = false) {
    if (this.waiting.press(this.field, this.query, meta) === 'wait') {
      this.take(this.field, true);
      return;
    }
    if (this.reading) {
      this.waiting.wait(this.query, meta);
      return;
    }
    this.run(meta);
  }

  run(meta: boolean) {
    const item = this.selected();
    if (item) this.ran.push(`${meta ? '⌘↵ ' : ''}${item.id}`);
  }
}

describe('↵ with text in the field the page had not heard of', () => {
  test('set through accessibility, "capture window" and ↵ start Capture Window', () => {
    const page = new Page();
    page.setQuietly('capture window');
    // What the page would run on the rows it had drawn: the starting row.
    assert.equal(page.selected()?.id, 'command:offlane-folder-settings');
    page.enter();
    assert.deepEqual(page.ran, ['command:capture-window']);
    assert.equal(page.query, 'capture window');
  });

  test('typed, ↵ runs at once, as before', () => {
    const page = new Page();
    page.type('capture window');
    page.enter();
    assert.deepEqual(page.ran, ['command:capture-window']);
  });

  test('an empty field and ↵ still run the safe starting row', () => {
    const page = new Page();
    page.enter();
    assert.deepEqual(page.ran, ['command:offlane-folder-settings']);
  });

  test('the field emptied without the page hearing: the safe row, not a capture', () => {
    const page = new Page();
    page.type('capture window');
    page.setQuietly('');
    page.enter();
    assert.deepEqual(page.ran, ['command:offlane-folder-settings']);
  });

  test('⌘↵ waits the same way, and is done as ⌘↵', () => {
    const page = new Page();
    page.setQuietly('capture window');
    page.enter(true);
    assert.deepEqual(page.ran, ['⌘↵ command:capture-window']);
  });

  test('while the rows for the field are not drawn, nothing runs', () => {
    const waiting = new WaitingReturn();
    assert.equal(waiting.press('capture window', '', false), 'wait');
    assert.equal(waiting.drawn('', false), null);
    assert.deepEqual(waiting.drawn('capture window', false), { meta: false });
    // Done once only.
    assert.equal(waiting.drawn('capture window', false), null);
  });

  test('something else typed before the rows come: the ↵ is let go', () => {
    const waiting = new WaitingReturn();
    waiting.press('capture window', '', false);
    waiting.cancel();
    assert.equal(waiting.drawn('capture window', false), null);
  });

  test('text typed with files held waits until it has been read', () => {
    const page = new Page();
    page.reading = true;
    page.type('capture window');
    page.enter();
    assert.deepEqual(page.ran, []);
    page.reading = false;
    page.draw();
    assert.deepEqual(page.ran, ['command:capture-window']);
  });
});
