// The menu bar items have a name VoiceOver reads, given through the native
// part by the GUID each is made with, as Electron's Tray can't give one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { GAUGES } from 'offlane-core/shared/system/gauges';

import {
  labelMenuBarItem,
  type WindowAppearance,
} from '../../../main/launcher/screen/appearance';
import { GAUGE_GUIDS, TRAY_GUID } from '../../../main/launcher/screen/trayMenu';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('a menu bar item’s name', () => {
  test('is given through the native part, with the item’s GUID', () => {
    const asked: [string, string][] = [];
    const native: WindowAppearance = {
      setDark: () => true,
      labelStatusItem: (guid, label) => {
        asked.push([guid, label]);
        return true;
      },
    };
    assert.equal(labelMenuBarItem(TRAY_GUID, 'Offlane', native), true);
    assert.equal(labelMenuBarItem(GAUGE_GUIDS.cpu, 'CPU 12%', native), true);
    assert.deepEqual(asked, [
      [TRAY_GUID, 'Offlane'],
      [GAUGE_GUIDS.cpu, 'CPU 12%'],
    ]);
  });

  test('says when the item wasn’t found, once for each, without its name', () => {
    const native: WindowAppearance = {
      setDark: () => true,
      labelStatusItem: () => false,
    };
    const warned: string[] = [];
    const warn = console.warn;
    console.warn = (text: string) => warned.push(text);
    try {
      for (let i = 0; i < 3; i += 1) {
        assert.equal(labelMenuBarItem(TRAY_GUID, 'Meeting', native), false);
      }
      assert.equal(
        labelMenuBarItem(GAUGE_GUIDS.memory, 'Memory 40%', native),
        false,
      );
    } finally {
      console.warn = warn;
    }
    assert.equal(warned.length, 2);
    assert.match(warned[0], new RegExp(TRAY_GUID));
    assert.match(warned[1], new RegExp(GAUGE_GUIDS.memory));
    for (const text of warned) assert.doesNotMatch(text, /Meeting|Memory 40/);
  });

  test('is left out by a native part built before it, or none', () => {
    assert.equal(
      labelMenuBarItem(TRAY_GUID, 'Offlane', { setDark: () => true }),
      false,
    );
    assert.equal(labelMenuBarItem(TRAY_GUID, 'Offlane', null), false);
  });

  test('isn’t asked for with nothing to name or find', () => {
    let asked = 0;
    const native: WindowAppearance = {
      setDark: () => true,
      labelStatusItem: () => {
        asked += 1;
        return true;
      },
    };
    assert.equal(labelMenuBarItem('', 'Offlane', native), false);
    assert.equal(labelMenuBarItem(TRAY_GUID, '', native), false);
    assert.equal(asked, 0);
  });

  test('is cut, at a whole character, to what the native part takes', () => {
    // The native part refuses a name of 1024 bytes or more, as it does an
    // item it can't find; a long note beside the icon must still name it.
    const asked: string[] = [];
    const native: WindowAppearance = {
      setDark: () => true,
      labelStatusItem: (_guid, label) => {
        asked.push(label);
        return Buffer.byteLength(label) < 1024;
      },
    };
    const long = `Offlane, ${'é'.repeat(600)}`;
    assert.equal(labelMenuBarItem(TRAY_GUID, long, native), true);
    assert.ok(Buffer.byteLength(asked[0]) <= 1023);
    assert.ok(long.startsWith(asked[0]));
    assert.ok(!asked[0].includes('\uFFFD'));
    assert.equal(labelMenuBarItem(TRAY_GUID, 'Offlane', native), true);
    assert.equal(asked[1], 'Offlane');
  });

  test('doesn’t stop the menu bar when the native part fails', () => {
    const failing: WindowAppearance = {
      setDark: () => true,
      labelStatusItem: () => {
        throw new Error('no item');
      },
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(labelMenuBarItem(TRAY_GUID, 'Offlane', failing), false);
    } finally {
      console.warn = warn;
    }
  });
});

describe('the menu bar items’ GUIDs', () => {
  test('are one for each gauge, every one a UUID of its own', () => {
    assert.deepEqual(Object.keys(GAUGE_GUIDS).sort(), [...GAUGES].sort());
    const all = [TRAY_GUID, ...Object.values(GAUGE_GUIDS)];
    for (const guid of all) assert.match(guid, UUID);
    assert.equal(new Set(all).size, all.length);
  });

  test('each item is made with its GUID and named after', () => {
    const source = readFileSync(
      path.join(import.meta.dirname, '../../../main/launcher/screen/tray.ts'),
      'utf8',
    );
    const made = source.match(/new Tray\(.*\);$/gm) ?? [];
    assert.equal(made.length, 2);
    assert.match(made[0], /new Tray\(iconFile\(\), TRAY_GUID\)/);
    assert.match(made[1], /new Tray\(nativeImage\.createEmpty\(\), guid\)/);
    assert.match(source, /const guid = GAUGE_GUIDS\[id\];/);
    assert.match(source, /label\(TRAY_GUID, brand\.productName\);/);
    assert.match(source, /label\(guid, text\);/);
  });

  test('are what the native part matches on', () => {
    const mm = readFileSync(
      path.join(
        import.meta.dirname,
        '../../../main/launcher/native_modules/window_appearance.mm',
      ),
      'utf8',
    );
    assert.match(mm, /"labelStatusItem"/);
    assert.match(mm, /statusItem\.autosaveName/);
    assert.match(mm, /button\.accessibilityLabel = label;/);
    assert.match(mm, /accessibilityDescription = label;/);
  });
});
