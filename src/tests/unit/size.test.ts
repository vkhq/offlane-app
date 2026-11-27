import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampPanelHeight, PANEL_MIN_HEIGHT } from '../../shared/launcher/size';

// A 900px-tall work area: the panel may grow to 630px (70%).
const workArea = 900;

test('a height within range is kept, rounded to whole pixels', () => {
  assert.equal(clampPanelHeight(300, workArea), 300);
  assert.equal(clampPanelHeight(300.4, workArea), 300);
  assert.equal(clampPanelHeight(300.6, workArea), 301);
});

test('never shorter than the search row', () => {
  assert.equal(clampPanelHeight(10, workArea), PANEL_MIN_HEIGHT);
  assert.equal(clampPanelHeight(0, workArea), PANEL_MIN_HEIGHT);
  assert.equal(clampPanelHeight(-500, workArea), PANEL_MIN_HEIGHT);
});

test('never taller than 70% of the work area', () => {
  assert.equal(clampPanelHeight(5000, workArea), 630);
  assert.equal(clampPanelHeight(630, workArea), 630);
});

test('a tiny display still allows the search row', () => {
  assert.equal(clampPanelHeight(200, 50), PANEL_MIN_HEIGHT);
});

test('anything but a finite number is refused', () => {
  for (const bad of [NaN, Infinity, -Infinity, '300', null, undefined, {}]) {
    assert.equal(clampPanelHeight(bad, workArea), null, String(bad));
  }
});
