import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  badges,
  commandArt,
  fallbackArt,
  fileArt,
  folderArt,
  heldFileArt,
  otherArt,
  type RowArt,
  toolArt,
} from '../../renderer/launcher/rowArt';
import { APP_COMMANDS } from '../../shared/launcher/commands';
import { fallbackItems } from '../../shared/launcher/fallbacks';

const tools = path.resolve(import.meta.dirname, '../../tools');

describe('the pictures of the launcher’s rows', () => {
  test('every tool has one, and no tool that is gone', () => {
    const ids = readdirSync(tools, { withFileTypes: true })
      .filter((group) => group.isDirectory())
      .flatMap((group) =>
        readdirSync(path.join(tools, group.name)).filter((id) =>
          existsSync(path.join(tools, group.name, id, 'manifest.ts')),
        ),
      );
    assert.deepEqual(Object.keys(toolArt).sort(), ids.sort());
  });

  test('every command and fallback has one', () => {
    for (const { id } of APP_COMMANDS) assert.ok(commandArt[id], id);
    for (const { id } of fallbackItems) assert.ok(fallbackArt[id], id);
  });

  test('each is path data, with nothing left unfilled', () => {
    const all: RowArt[] = [
      ...Object.values(commandArt),
      ...Object.values(toolArt),
      ...Object.values(fileArt),
      ...Object.values(heldFileArt),
      ...Object.values(fallbackArt),
      ...Object.values(otherArt),
      folderArt,
    ];
    for (const { marks, badge } of all) {
      assert.ok(marks.length > 0);
      for (const [, shape] of marks) {
        assert.match(shape, /^M[\d\s.,a-zA-Z-]+$/);
        assert.doesNotMatch(shape, /NaN|undefined/);
      }
      if (badge) assert.ok(badges[badge]);
    }
  });
});
