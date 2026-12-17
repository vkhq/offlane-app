// The core sends a subtitle for a command while how things stand is worth
// saying before it is run; the panel's own command rows show it in place of
// their usual one, and keep the usual one where there is none.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { withCommandSubtitles } from '../../../shared/launcher/commandSubtitles';

const save: LauncherItem = {
  id: 'command:save-offlane-folder',
  source: 'command',
  title: 'Save to Offlane Folder Now',
  subtitle: 'Offlane',
  actions: ['run'],
};
const show: LauncherItem = {
  id: 'command:show-offlane-folder',
  source: 'command',
  title: 'Show Offlane Folder',
  subtitle: 'Offlane',
  actions: ['run'],
};

describe('withCommandSubtitles', () => {
  test('a command with a subtitle from the core shows it', () => {
    const rows = withCommandSubtitles([save, show], {
      [save.id]: 'No Offlane folder chosen yet',
    });
    assert.equal(rows[0].subtitle, 'No Offlane folder chosen yet');
    assert.equal(rows[0].title, save.title);
    assert.equal(rows[0].id, save.id);
    // The row given is left as it was.
    assert.equal(save.subtitle, 'Offlane');
  });

  test('a command without one is unchanged', () => {
    const rows = withCommandSubtitles([save, show], {
      [save.id]: 'No Offlane folder chosen yet',
    });
    assert.equal(rows[1], show);
  });

  test('with no subtitles at all, every row is unchanged', () => {
    for (const subtitles of [undefined, {}]) {
      const rows = withCommandSubtitles([save, show], subtitles);
      assert.equal(rows[0], save);
      assert.equal(rows[1], show);
    }
  });

  test('only the map’s own entries count', () => {
    const odd: LauncherItem = { ...save, id: 'toString' };
    const rows = withCommandSubtitles([odd], {});
    assert.equal(rows[0], odd);
  });
});
