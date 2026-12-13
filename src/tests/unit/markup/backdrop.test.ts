// A backdrop as Mark Up Image and Add Backdrop draw it: the core's own
// layout and fill at the scale shown, so the preview matches the saved
// picture.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  backdropLayout,
  DEFAULT_BACKDROP,
} from 'offlane-core/shared/images/backdrop';
import { backdropView } from '../../../shared/markup/backdropView';

describe('a backdrop, as the page draws it', () => {
  test('the core’s layout at the scale shown', () => {
    const layout = backdropLayout(1000, 500, DEFAULT_BACKDROP);
    const view = backdropView(1000, 500, DEFAULT_BACKDROP, 0.5);
    assert.ok(layout && view);
    assert.equal(view.width, layout.width / 2);
    assert.equal(view.left, layout.left / 2);
    assert.equal(view.radius, layout.radius / 2);
    assert.equal(view.pictureWidth, 500);
  });

  test('the shadow’s CSS blur is twice the core’s', () => {
    const layout = backdropLayout(1000, 500, DEFAULT_BACKDROP)!;
    const view = backdropView(1000, 500, DEFAULT_BACKDROP, 1)!;
    assert.equal(
      view.shadow,
      `0 ${layout.shadow!.down}px ${layout.shadow!.blur * 2}px rgb(0 0 0 / ${layout.shadow!.opacity})`,
    );
    const flat = backdropView(
      10,
      10,
      { ...DEFAULT_BACKDROP, shadow: 'none' },
      1,
    );
    assert.equal(flat?.shadow, 'none');
  });

  test('each shape’s whole', () => {
    for (const [shape, ratio] of [
      ['16:9', 16 / 9],
      ['1:1', 1],
      ['4:5', 4 / 5],
    ] as const) {
      const view = backdropView(800, 600, { ...DEFAULT_BACKDROP, shape }, 1)!;
      assert.ok(Math.abs(view.width / view.height - ratio) < 0.01, shape);
    }
  });

  test('too large a whole is none, which the page says', () => {
    assert.equal(
      backdropView(65_000, 65_000, { ...DEFAULT_BACKDROP, space: 30 }, 1),
      null,
    );
  });

  test('the fill is the core’s own SVG, as a picture', () => {
    const view = backdropView(
      10,
      10,
      { ...DEFAULT_BACKDROP, fill: '#123456' },
      1,
    )!;
    assert.match(decodeURIComponent(view.fill), /fill="#123456"/);
    assert.ok(view.fill.startsWith('data:image/svg+xml,'));
  });
});
