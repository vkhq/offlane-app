// The main search lists what is typed the way the core orders it: a row
// whose name or one of whose words is exactly what was typed comes first,
// whatever its kind, ahead of apps that merely hold the letters. Main's
// answer is built here as the core builds it, apps and the folders
// everyone has ranked by the same rule, and the page orders it with its
// own tools and commands.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  COMMON_FOLDERS,
  searchCommonFolders,
} from 'offlane-core/shared/launcher/commonFolders';
import {
  rankScored,
  type RankContext,
} from 'offlane-core/shared/launcher/rank';
import type {
  LauncherItem,
  ScoredItem,
} from 'offlane-core/shared/launcher/types';
import { orderResults } from '../../../renderer/launcher/useSearch';

const app = (title: string): LauncherItem => ({
  id: `app:/Applications/${title}.app`,
  source: 'app',
  title,
  actions: ['open'],
});

const APPS = [
  'IDLE',
  'DVD Player',
  'Digital Colour Meter',
  'Disk Utility',
  'App Store',
  'Safari',
  'Google Chrome',
].map(app);

// A command whose name starts the same way as an app's.
const COMMANDS: LauncherItem[] = [
  {
    id: 'command:safe-mode-help',
    source: 'command',
    title: 'Safe Mode Help',
    actions: ['run'],
  },
  {
    id: 'command:folder-sizes',
    source: 'command',
    title: 'Show Folder Sizes',
    keywords: ['disk'],
    actions: ['run'],
  },
];

const learnt: RankContext = { frecency: {}, affinity: {}, now: 1e12 };

/** Main's answer for `text`: the apps and the folders, as the core sends
 *  them, each folder on this Mac. */
function fromMain(text: string): ScoredItem[] {
  return [
    ...rankScored(text, APPS, learnt, 60),
    ...searchCommonFolders(text, {
      home: '/Users/someone',
      learnt,
      pinned: [],
      hidden: [],
      exists: () => true,
    }),
  ];
}

const titles = (text: string) =>
  orderResults({ scope: null, text }, COMMANDS, learnt, fromMain(text)).map(
    ({ title }) => title,
  );

describe('the main search, in the core’s lead order', () => {
  test('"dl" puts the Downloads folder above IDLE and DVD Player', () => {
    const listed = titles('dl');
    assert.equal(listed[0], 'Downloads');
    for (const other of ['IDLE', 'DVD Player']) {
      if (listed.includes(other)) {
        assert.ok(listed.indexOf('Downloads') < listed.indexOf(other));
      }
    }
  });

  test('"apps" puts Applications above App Store', () => {
    const listed = titles('apps');
    assert.equal(listed[0], 'Applications');
    if (listed.includes('App Store')) {
      assert.ok(listed.indexOf('Applications') < listed.indexOf('App Store'));
    }
  });

  test('"downloads" puts Downloads first', () => {
    assert.equal(titles('downloads')[0], 'Downloads');
  });

  test('"bin" puts the Trash first', () => {
    assert.equal(titles('bin')[0], 'Trash');
  });

  test('"saf" still puts Safari first, above a command that starts so', () => {
    const listed = titles('saf');
    assert.equal(listed[0], 'Safari');
    assert.ok(listed.includes('Safe Mode Help'));
  });

  test('"chrome" still finds Google Chrome first', () => {
    assert.equal(titles('chrome')[0], 'Google Chrome');
  });

  test('a scope other than apps lists none of main’s rows or the page’s', () => {
    assert.deepEqual(
      orderResults({ scope: 'files', text: 'dl' }, COMMANDS, learnt, []),
      [],
    );
  });

  test('every folder named by a word of its own leads for that word', () => {
    for (const folder of COMMON_FOLDERS) {
      for (const keyword of folder.keywords.filter((word) => word.length > 1)) {
        assert.equal(titles(keyword)[0], folder.title, keyword);
      }
    }
  });
});
