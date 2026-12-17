// Offlane's menu bar item is named, for VoiceOver, after what is drawn
// beside it, and named again only when that changes.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { brand } from 'offlane-core/shared/brand';

import {
  type ClockTray,
  TrayClock,
} from '../../../main/launcher/screen/trayClock';
import {
  MICS_MUTED_SIGN,
  TRAY_GUID,
  trayLabel,
} from '../../../main/launcher/screen/trayMenu';

const NAME = brand.productName;

describe('the menu bar item’s name', () => {
  test('is the product name, then the plain words beside the icon', () => {
    assert.equal(trayLabel(NAME, '', false), NAME);
    assert.equal(
      trayLabel(NAME, '12:34', true),
      `${NAME}, ${MICS_MUTED_SIGN}, 12:34`,
    );
    assert.equal(
      trayLabel(NAME, '25:00  12:34', false),
      `${NAME}, 25:00, 12:34`,
    );
    assert.ok(!trayLabel(NAME, '', true).includes('\u001b'));
  });
});

describe('the menu bar clock', () => {
  const realNow = Date.now;
  let now = 1_000_000;
  beforeEach(() => {
    now = 1_000_000;
    Date.now = () => now;
  });
  afterEach(() => {
    Date.now = realNow;
  });

  const fakeTray = (): ClockTray => ({
    isDestroyed: () => false,
    setTitle: () => {},
    setToolTip: () => {},
  });

  const clock = (state: {
    tray: ClockTray | null;
    ends: number | null;
    muted: boolean;
  }) => {
    const labels: [string, string][] = [];
    const made = new TrayClock(
      () => state.tray,
      () => state.ends,
      () => state.muted,
      () => null,
      () => null,
      (guid, label) => {
        labels.push([guid, label]);
        return true;
      },
    );
    return { made, labels };
  };

  test('names the item plain, muted, with a timer and plain again', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state: Parameters<typeof clock>[0] = {
      tray: fakeTray(),
      ends: null,
      muted: false,
    };
    const { made, labels } = clock(state);
    made.update();
    state.muted = true;
    made.update();
    state.muted = false;
    state.ends = now + 12 * 60_000 + 34_000;
    made.update();
    state.ends = null;
    made.update();
    assert.deepEqual(labels, [
      [TRAY_GUID, NAME],
      [TRAY_GUID, `${NAME}, ${MICS_MUTED_SIGN}`],
      [TRAY_GUID, `${NAME}, 12:34`],
      [TRAY_GUID, NAME],
    ]);
  });

  test('names it again only when the words change, or the item is new', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state: Parameters<typeof clock>[0] = {
      tray: fakeTray(),
      ends: null,
      muted: true,
    };
    const { made, labels } = clock(state);
    made.update();
    made.update();
    made.update();
    assert.equal(labels.length, 1);
    state.tray = fakeTray();
    made.update();
    assert.equal(labels.length, 2);
    state.tray = null;
    made.update();
    assert.equal(labels.length, 2);
  });
});
