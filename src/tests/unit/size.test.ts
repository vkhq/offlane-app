import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  INTERFACE_SCALE,
  INTERFACE_SIZES,
} from 'offlane-core/shared/launcher/panel';
import {
  PANEL_HEIGHT,
  PANEL_RADIUS,
  PANEL_WIDTH,
  panelBounds,
  panelHeight,
  panelRadius,
  panelShown,
  SLIM_HEIGHT,
} from '../../shared/launcher/size';

const css = readFileSync(
  path.join(import.meta.dirname, '../../renderer/launcher/launcher.css'),
  'utf8',
);

/** A display's work area, under the menu bar. */
const display = { x: 0, y: 25, width: 1512, height: 920 };

test('the panel is always as tall, but on a display too short for it', () => {
  assert.equal(panelHeight(1049), PANEL_HEIGHT);
  assert.equal(panelHeight(700), PANEL_HEIGHT);
  assert.equal(panelHeight(600), 420);
});

describe('the panel at each interface size', () => {
  test('is drawn by the scale the page’s CSS has, which is the core’s', () => {
    for (const size of INTERFACE_SIZES) {
      const token = new RegExp(`--launcher-scale-${size}: ([0-9.]+);`);
      assert.equal(Number(css.match(token)?.[1]), INTERFACE_SCALE[size], size);
      assert.ok(css.includes(`var(--launcher-scale-${size})`), size);
    }
    assert.match(css, /zoom: var\(--launcher-scale\);/);
  });

  test('is as wide and tall as that scale makes it, in whole points', () => {
    assert.deepEqual(panelBounds(display, 'default', false), {
      x: 381,
      y: 227,
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
    });
    assert.deepEqual(panelBounds(display, 'small', false), {
      x: 419,
      y: 227,
      width: 675,
      height: 428,
    });
    assert.deepEqual(panelBounds(display, 'large', false), {
      x: 325,
      y: 227,
      width: 862,
      height: 546,
    });
  });

  test('is centred on its display, wherever that is', () => {
    const second = { x: -1920, y: 0, width: 1920, height: 1080 };
    const { x, width } = panelBounds(second, 'large', false);
    assert.equal(x + width / 2, -960);
  });

  test('is no taller than its share of a short display, at any size', () => {
    assert.equal(panelHeight(600, 'large'), 420);
    assert.equal(panelHeight(600, 'small'), 420);
    assert.equal(panelHeight(500, 'small'), 350);
  });

  test('has its corner scaled with it', () => {
    assert.equal(panelRadius('default'), PANEL_RADIUS);
    assert.ok(Math.abs(panelRadius('small') - 23.85) < 1e-9);
    assert.ok(Math.abs(panelRadius('large') - 30.475) < 1e-9);
  });
});

describe('the panel started slim', () => {
  test('is as tall as its search field, which is where it always is', () => {
    assert.match(css, /--spacing-launcher-header: 64px;/);
    assert.equal(SLIM_HEIGHT, 64);
    for (const size of INTERFACE_SIZES) {
      const full = panelBounds(display, size, false);
      const slim = panelBounds(display, size, true);
      assert.deepEqual(
        { ...slim, height: full.height },
        full,
        `${size}: only its height differs`,
      );
    }
    assert.equal(panelBounds(display, 'default', true).height, 64);
    assert.equal(panelBounds(display, 'small', true).height, 58);
    assert.equal(panelBounds(display, 'large', true).height, 74);
  });

  test('has room for its corner at every size', () => {
    for (const size of INTERFACE_SIZES) {
      const { height } = panelBounds(display, size, true);
      assert.ok(panelRadius(size) * 2 <= height, size);
    }
  });
});

test('a show with words to type starts afresh, and one without is as it was', () => {
  const show = {
    kept: true,
    interfaceSize: 'large' as const,
    slimStart: true,
    seq: 3,
  };
  assert.deepEqual(panelShown(show, undefined), show);
  assert.deepEqual(panelShown({ ...show, kept: false }, undefined), {
    ...show,
    kept: false,
  });
  // Typed in place of what it had, never beside it.
  assert.deepEqual(panelShown(show, 'folder'), {
    ...show,
    kept: false,
    typed: 'folder',
  });
});
