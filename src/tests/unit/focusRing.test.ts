// SPDX-License-Identifier: GPL-3.0-or-later
// The main window's one focus ring: its colour, or the edge Chromium draws
// round it, stands out at 3:1 on everything it lies on, in light, in Dark Mode
// and with Increase Contrast; the Mac's accent colour is used only where it
// does too; and no part of the window draws a ring of its own.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { sidebarList } from '../../renderer/components/sidebarRow';
import { followAccent } from '../../renderer/focusRing';
import type { AppLook } from '../../shared/appLook';
import {
  accentOf,
  contrast,
  luminance,
  RING_CONTRAST,
  RING_EDGE,
  ringAccent,
} from '../../shared/focusRing';

const src = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(src, file), 'utf8');
const theme = read('renderer/theme.css');
const indexCss = read('renderer/index.css');

const [lightCss, darkCss] = theme.split(':root.dark {');
/** A colour token's value in a look, as #rrggbb. */
const token = (look: AppLook, name: string): string => {
  const css = look === 'light' ? lightCss : darkCss;
  const value = new RegExp(`--color-${name}: (#[0-9a-f]{6});`).exec(css)?.[1];
  assert.ok(value, `${name} is a plain colour in ${look}`);
  return value;
};
const looks: AppLook[] = ['light', 'dark'];

/** What the window puts behind what takes the keys. */
const surfaces = [
  'canvas',
  'panel',
  'inspector',
  'group',
  'card',
  'field',
  'field-strong',
  'tabbar',
  'popup',
  'menu',
  'well',
  'wash',
  'raised',
  'brand-soft',
  'flow-soft',
];

/** One colour over another at a strength, as #rrggbb. */
const over = (front: string, back: string, alpha: number) =>
  `#${[1, 3, 5]
    .map((at) => {
      const part = (hex: string) => parseInt(hex.slice(at, at + 2), 16);
      const mixed = part(front) * alpha + part(back) * (1 - alpha);
      return Math.round(mixed).toString(16).padStart(2, '0');
    })
    .join('')}`;

for (const look of looks) {
  describe(`the focus ring in ${look}`, () => {
    const ring = luminance(token(look, 'focus'));
    const edge = luminance(RING_EDGE[look]);

    test('its line alone stands out at 3:1 on every surface', () => {
      for (const name of surfaces) {
        const ratio = contrast(ring, luminance(token(look, name)));
        assert.ok(ratio >= 3, `on ${name}: ${ratio.toFixed(2)}`);
      }
    });

    test('its line or its edge stands out at 3:1 on anything, as on a picture', () => {
      assert.ok(contrast(ring, edge) >= RING_CONTRAST);
      for (let at = 0; at <= 1000; at++) {
        const ground = at / 1000;
        const ratio = Math.max(contrast(ring, ground), contrast(edge, ground));
        assert.ok(ratio >= 3, `on ${ground}: ${ratio.toFixed(2)}`);
      }
    });

    test('it stands out on the tab bar’s colours', () => {
      const bar = /--tabbar-gradient: ([^;]+);/.exec(indexCss)![1]!;
      const colours = bar.match(/#[0-9a-f]{6}/g)!;
      assert.equal(colours.length, 4);
      for (const colour of colours) {
        const ground = luminance(colour);
        assert.ok(
          Math.max(contrast(ring, ground), contrast(edge, ground)) >= 3,
          colour,
        );
      }
    });

    test('it still does on a row that is dimmed with its ring', () => {
      // A tool that can't run yet is at 60% in Home's list and the sidebar.
      for (const name of ['canvas', 'wash']) {
        const back = token(look, name);
        const ratio = contrast(
          luminance(over(token(look, 'focus'), back, 0.6)),
          luminance(back),
        );
        assert.ok(ratio >= 3, `on ${name}: ${ratio.toFixed(2)}`);
      }
    });
  });
}

test('Increase Contrast leaves the ring’s colour and its grounds as they are', () => {
  for (const css of [theme, indexCss]) {
    assert.doesNotMatch(css, /prefers-contrast|forced-colors/);
  }
});

describe('the Mac’s accent colour', () => {
  test('is read as macOS gives it, and nothing else is', () => {
    assert.equal(accentOf('953D96FF'), '#953d96');
    for (const raw of ['#953d96', '953d96', 'red', '', null, 7, '953d96ff;']) {
      assert.equal(accentOf(raw), null);
    }
  });

  test('is used only where the ring would stand out on anything', () => {
    assert.equal(ringAccent('#953d96', 'light'), null);
    assert.equal(ringAccent('#007aff', 'light'), null);
    assert.equal(ringAccent('#007aff', 'dark'), null);
    assert.equal(ringAccent('#ffc600', 'light'), null);
    assert.equal(ringAccent('#ffc600', 'dark'), '#ffc600');
    assert.equal(ringAccent(null, 'dark'), null);
  });

  test('stands out on every surface wherever it is used', () => {
    for (const look of looks) {
      // The weakest grey that passes: a surface is hardest on that one.
      const greys = Array.from({ length: 256 }, (_, at) => {
        const part = at.toString(16).padStart(2, '0');
        return `#${part}${part}${part}`;
      }).filter((grey) => ringAccent(grey, look));
      assert.ok(greys.length > 0);
      for (const grey of greys) {
        for (const name of surfaces) {
          const ratio = contrast(luminance(grey), luminance(token(look, name)));
          assert.ok(ratio >= 3, `${grey} on ${name}: ${ratio.toFixed(2)}`);
        }
      }
    }
  });

  test('takes the token’s place and gives it back as the look or the accent changes', () => {
    const set = new Map<string, string>();
    let look: (look: AppLook) => void = () => {};
    let accent: (accent: string) => void = () => {};
    let stopped = 0;
    const stop = followAccent(
      {
        style: {
          setProperty: (name, value) => void set.set(name, value),
          removeProperty: (name) => set.delete(name),
        },
      },
      {
        onLook: (cb) => {
          look = cb;
          cb('dark');
          return () => void stopped++;
        },
        onAccent: (cb) => {
          accent = cb;
          return () => void stopped++;
        },
      },
    );
    assert.equal(set.size, 0);
    accent('#ffc600');
    assert.deepEqual([...set], [['--color-focus', '#ffc600']]);
    look('light');
    assert.equal(set.size, 0);
    look('dark');
    assert.equal(set.size, 1);
    accent('#953d96');
    assert.equal(set.size, 0);
    stop();
    assert.equal(stopped, 2);
  });
});

describe('the window’s parts', () => {
  // The launcher and Pad are windows of their own, with looks of their own.
  const parts = ['renderer', 'tools'].flatMap((dir) =>
    readdirSync(path.join(src, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${dir}/${file}`)
      .filter((file) => !/^renderer\/(?:launcher|pad)\//.test(file)),
  );

  test('the ring is one colour, set in one place', () => {
    assert.match(
      indexCss,
      /:focus-visible \{\s*outline-color: var\(--color-focus\);/,
    );
    assert.match(
      indexCss,
      /@utility focus-ring \{\s*outline: auto 1px var\(--color-focus\);/,
    );
    const users = parts.filter((file) => /color-focus\b/.test(read(file)));
    assert.deepEqual(users, ['renderer/focusRing.ts']);
  });

  test('none draws a ring of its own on what has the focus', () => {
    // A part may move the ring, by an outline offset, or put the window's own
    // on a box round what has the focus; it gives it no width or colour.
    const own =
      /(?:focus|focus-visible|focus-within|:focus-visible\]|:focus\]|:focus-within\])(?:\/[a-z]+)?:(?:ring(?!-offset)|inset-ring|outline(?!-offset))[\w/[\].-]*/g;
    const found = parts.flatMap((file) =>
      [...read(file).matchAll(own)].map(([utility]) => `${file}: ${utility}`),
    );
    assert.deepEqual(found, []);
  });

  test('none marks the focus with a border of its own', () => {
    // But the menu's search field, whose underline is its whole mark.
    const own =
      /(?:focus|focus-visible|focus-within|:focus-visible\]|:focus\]|:focus-within\])(?:\/[a-z]+)?:border[\w/[\].-]*/g;
    const found = parts.flatMap((file) =>
      [...read(file).matchAll(own)].map(([utility]) => `${file}: ${utility}`),
    );
    assert.deepEqual(found, [
      'renderer/toolkit/NextSteps.tsx: focus-visible:border-accent',
    ]);
  });

  test('an outline in another colour only ever marks what is chosen', () => {
    // One on what has the focus would take the place of the window's ring.
    const found = parts.flatMap((file) =>
      [
        ...read(file).matchAll(
          /(?<![\w:-])outline-(?!none|hidden|offset|dashed|solid|\d|\[)[a-z][\w/-]*/g,
        ),
      ].map(([utility]) => `${file}: ${utility}`),
    );
    assert.deepEqual(found.sort(), [
      // The word found in a PDF, the chosen colour, and the mark or the crop
      // being moved: none of them takes the keys with it on.
      'renderer/pdf/viewer/Find.tsx: outline-amber-500',
      'tools/images/mark-up-image/Controls.tsx: outline-accent',
      'tools/images/mark-up-image/Controls.tsx: outline-accent',
      'tools/images/mark-up-image/Overlays.tsx: outline-accent',
      'tools/images/mark-up-image/Overlays.tsx: outline-white',
    ]);
  });

  test('a scrolling list of rows keeps room for the ring at its edges', () => {
    assert.match(sidebarList, /(?:^| )scroll-py-1(?: |$)/);
    assert.match(
      read('renderer/components/SettingsModal.tsx'),
      /aria-label="Settings groups"\s+className="[^"]*\bscroll-py-1\b/,
    );
  });

  test('none hides it, but where the focus shows another way', () => {
    /** How many times each file may take the ring away, and why. */
    const allowed: Record<string, number> = {
      // Search fields that are the whole of what they are in, with the caret.
      'renderer/components/ActionsFor.tsx': 1,
      'renderer/components/HomePage.tsx': 1,
      'renderer/components/QuickSearch.tsx': 1,
      // An underline, as a whole ring would crowd the menu's edge.
      'renderer/toolkit/NextSteps.tsx': 1,
      // Typing on a page, with the caret, and a name in a box of its own.
      'renderer/pdf/sign/TextThing.tsx': 1,
      'renderer/pdf/board/Cuts.tsx': 1,
      // Words, dialogs and lists the page moves the focus to, not Tab.
      'renderer/components/HistoryPage.tsx': 1,
      'renderer/settings/folder/OfflaneFolder.tsx': 1,
      'renderer/settings/folder/StillNeeded.tsx': 1,
      'renderer/toolkit/GifView.tsx': 1,
      'renderer/toolkit/PlayerModal.tsx': 1,
      'renderer/toolkit/SelectMenu.tsx': 1,
      'renderer/pdf/desk/Closer.tsx': 2,
      // The ring is on a box that stands for it: the tab, the page the arrows
      // are on, the handle, the card, or the field with the words beside it.
      'renderer/components/SettingsModal.tsx': 1,
      'renderer/components/TabBar.tsx': 1,
      'renderer/components/UrlInput.tsx': 1,
      'renderer/engines/LanguageSheet.tsx': 1,
      'renderer/pdf/board/Board.tsx': 1,
      'renderer/toolkit/BeforeAfter.tsx': 1,
      'tools/video/download-video/FoundCard.tsx': 1,
      'renderer/pdf/desk/Panel.tsx': 1,
      'renderer/pdf/desk/PasswordCard.tsx': 1,
      'tools/pdf/crop-pdf/Screen.tsx': 1,
      'tools/pdf/merge-pdfs/Screen.tsx': 1,
    };
    const found = Object.fromEntries(
      parts.flatMap((file) => {
        const count = read(file).match(/\boutline-(?:none|hidden)\b/g)?.length;
        return count ? [[file, count]] : [];
      }),
    );
    assert.deepEqual(found, allowed);
  });

  test('the row or the word the arrows are on has it only while its list has the focus', () => {
    for (const file of [
      'renderer/pdf/viewer/Outline.tsx',
      'tools/video/cut-by-words/Transcript.tsx',
    ]) {
      assert.match(read(file), /group-focus-visible:focus-ring/, file);
      assert.doesNotMatch(read(file), /(?<!:)\bfocus-ring\b/, file);
    }
  });

  test('a field with an icon or words beside it has its ring round them all', () => {
    for (const file of [
      'renderer/components/SettingsModal.tsx',
      'renderer/components/UrlInput.tsx',
      'renderer/engines/LanguageSheet.tsx',
      'renderer/pdf/desk/Panel.tsx',
      'renderer/pdf/desk/PasswordCard.tsx',
      'tools/pdf/crop-pdf/Screen.tsx',
      'tools/pdf/merge-pdfs/Screen.tsx',
    ]) {
      assert.match(read(file), /has-\[input:focus-visible\]:focus-ring/, file);
    }
  });

  test('a list or a colour that can’t be seen has its ring round what stands for it', () => {
    for (const file of [
      'renderer/components/LauncherSettings.tsx',
      'renderer/components/SettingsModal.tsx',
      'tools/images/mark-up-image/Controls.tsx',
      'renderer/toolkit/SpeedEditor.tsx',
    ]) {
      assert.match(read(file), /has-\[:focus-visible\]:focus-ring/, file);
    }
  });
});
