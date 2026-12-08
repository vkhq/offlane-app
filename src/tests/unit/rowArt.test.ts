import assert from 'node:assert/strict';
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
import { catalog } from 'offlane-core/shared';
import { APP_COMMANDS } from 'offlane-core/shared/launcher/commands';
import { fallbackItems } from 'offlane-core/shared/launcher/fallbacks';
import {
  WINDOW_COMMANDS,
  WINDOW_MORE_COMMANDS,
} from 'offlane-core/shared/windows/commands';

describe('the pictures of the launcher’s rows', () => {
  test('every tool has one, and no tool that is gone', () => {
    const ids = catalog.map(({ manifest }) => manifest.id);
    assert.deepEqual(Object.keys(toolArt).sort(), ids.sort());
  });

  test('every command and fallback has one', () => {
    for (const { id } of APP_COMMANDS) assert.ok(commandArt[id], id);
    for (const { id } of fallbackItems) assert.ok(fallbackArt[id], id);
  });

  test('no two window commands look the same', () => {
    const looks = [...WINDOW_COMMANDS, ...WINDOW_MORE_COMMANDS].map(({ id }) =>
      JSON.stringify(commandArt[id]),
    );
    assert.equal(new Set(looks).size, looks.length);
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
