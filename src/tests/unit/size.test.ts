import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PANEL_HEIGHT, panelHeight } from '../../shared/launcher/size';

test('the panel is always as tall, but on a display too short for it', () => {
  assert.equal(panelHeight(1049), PANEL_HEIGHT);
  assert.equal(panelHeight(700), PANEL_HEIGHT);
  assert.equal(panelHeight(600), 420);
});
