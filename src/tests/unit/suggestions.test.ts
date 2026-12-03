import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  mixSuggestions,
  toolsToSuggest,
} from '../../shared/launcher/suggestions';
import type { LauncherItem, Source } from 'offlane-core/shared/launcher/types';

const item = (source: Source, name: string): LauncherItem => ({
  id: `${source}:${name}`,
  source,
  title: name,
  actions: ['open'],
});
const app = (name: string) => item('app', name);
const tool = (name: string) => item('tool', name);
const ids = (items: LauncherItem[]) => items.map(({ id }) => id);

const apps = ['Safari', 'Mail', 'Notes', 'Music', 'Photos', 'Maps'].map(app);
const listed = [
  'convert-audio',
  'compress-video',
  'extract-audio',
  'trim-video',
  'video-to-gif',
  'mute-video',
].map(tool);

describe('tools to suggest', () => {
  test('pinned first, then the usual order, of those that can run', () => {
    const featured = [tool('download-video')];
    assert.deepEqual(ids(toolsToSuggest(featured, listed)), [
      'tool:download-video',
      'tool:compress-video',
      'tool:trim-video',
      'tool:video-to-gif',
      'tool:extract-audio',
      'tool:convert-audio',
    ]);
  });

  test('one that can’t run isn’t suggested', () => {
    const some = listed.filter(({ id }) => id !== 'tool:compress-video');
    assert.equal(ids(toolsToSuggest([], some))[0], 'tool:trim-video');
  });
});

describe('suggestions', () => {
  const tools = toolsToSuggest([], listed);

  test('nothing used: three apps, then two tools', () => {
    assert.deepEqual(ids(mixSuggestions(apps, tools)), [
      'app:Safari',
      'app:Mail',
      'app:Notes',
      'tool:compress-video',
      'tool:trim-video',
    ]);
  });

  test('only apps used: the same, the apps used most first', () => {
    const used = [apps[4], apps[2], apps[0], apps[1], apps[3]];
    assert.deepEqual(ids(mixSuggestions(used, tools)), [
      'app:Photos',
      'app:Notes',
      'app:Safari',
      'tool:compress-video',
      'tool:trim-video',
    ]);
  });

  test('one tool used: it keeps its place, and one more is added last', () => {
    const used = [apps[0], tool('mute-video'), ...apps.slice(1)];
    assert.deepEqual(ids(mixSuggestions(used, tools)), [
      'app:Safari',
      'tool:mute-video',
      'app:Mail',
      'app:Notes',
      'tool:compress-video',
    ]);
  });

  test('a used tool at the bottom isn’t pushed out', () => {
    const used = [...apps.slice(0, 4), tool('trim-video'), apps[4]];
    assert.deepEqual(ids(mixSuggestions(used, tools)), [
      'app:Safari',
      'app:Mail',
      'app:Notes',
      'tool:trim-video',
      'tool:compress-video',
    ]);
  });

  test('four tools used: no tools forced in', () => {
    const used = [
      tool('mute-video'),
      tool('trim-video'),
      apps[0],
      tool('video-to-gif'),
      tool('convert-audio'),
      apps[1],
    ];
    assert.deepEqual(ids(mixSuggestions(used, tools)), ids(used.slice(0, 5)));
  });

  test('with no apps yet, the tools, then what fills', () => {
    const settings = item('command', 'settings');
    assert.deepEqual(ids(mixSuggestions([], tools, [settings])), [
      'tool:compress-video',
      'tool:trim-video',
      'command:settings',
    ]);
  });

  test('with no tool that can run, the apps', () => {
    assert.deepEqual(ids(mixSuggestions(apps, [])), ids(apps.slice(0, 5)));
  });
});
