// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { menuRows, nextRuns, runnable } from '../../renderer/toolkit/nextRuns';
import type { FileKind } from '../../shared/fileKinds';
import { rowsForFiles } from '../../shared/launcher/fileRows';
import { type ToolInfo, toolsForKinds } from '../../shared/launcher/fileTools';
import type { HeldFacts } from '../../shared/launcher/held';
import type { Launch } from '../../shared/launcher/launch';
import type { WindowRow } from '../../shared/launcher/window';
import { loadTools } from './toolLaunches';

const all = loadTools();
const tools: ToolInfo[] = all.map((tool) => ({
  id: tool.id,
  name: tool.name,
  accepts: tool.accepts as FileKind[],
  oneFile: tool.oneFile,
}));
const launches = new Map<string, Launch>(
  all.flatMap((tool): [string, Launch][] =>
    tool.launch ? [[tool.id, tool.launch]] : [],
  ),
);
const deps = {
  toolsFor: (kinds: FileKind[]) => toolsForKinds(kinds, tools, [], {}, 0),
  launchOf: (id: string) => launches.get(id),
};

/** What was learnt of what Mute Video made: a video with no sound. */
const muted: HeldFacts = {
  name: 'demo muted.mp4',
  ext: 'mp4',
  kind: 'video',
  count: 1,
  videoCodec: 'h264',
  audioTracks: 0,
  duration: 12,
};

const rows = (facts: HeldFacts[]): WindowRow[] =>
  rowsForFiles(
    'h',
    facts.map(({ kind }) => kind),
    facts,
    deps,
  );

describe('What’s Next? runs at once', () => {
  test('what the launcher would run, with its choices and refusals', () => {
    const launcher = rows([muted]);
    const runs = nextRuns(launcher);
    // The same runs, in the same order, as the launcher's Do Now.
    assert.deepEqual(
      runs.map(({ toolId, choice }) => `${toolId}:${choice ?? ''}`),
      launcher
        .filter(
          (row) =>
            row.section === 'now' &&
            (row.does === 'run' ||
              (row.blocked && row.blocked.fix !== 'install-toolkit')),
        )
        .map((row) => `${row.toolId}:${row.choice ?? ''}`),
    );
    // Compress, the step after Mute, runs as it is.
    const compress = runs.find(({ toolId }) => toolId === 'compress-video');
    assert.ok(compress && !compress.blocked && !compress.choice);
    // Nothing to extract from a video with no sound: said, not run.
    const extract = runs.filter(({ toolId }) => toolId === 'extract-audio');
    assert.ok(extract.length > 0);
    for (const run of extract) {
      assert.equal(run.blocked, 'This video has no sound');
    }
  });

  test('a tool that must be opened, or one typed, isn’t run from here', () => {
    const runs = nextRuns(rows([muted]));
    assert.ok(!runs.some(({ toolId }) => toolId === 'trim-video'));
    const typed = nextRuns([
      {
        id: 'held:h:convert-video:x',
        toolId: 'convert-video',
        title: 'Typed',
        section: 'now',
        does: 'run',
        setting: true,
      },
      {
        id: 'held:h:compress-video@video',
        toolId: 'compress-video',
        title: 'Compress the 2 videos',
        section: 'now',
        does: 'run',
        files: [0, 1],
      },
    ]);
    assert.deepEqual(typed, []);
  });

  test('a toolkit missing doesn’t refuse: its page installs it', () => {
    const [run] = nextRuns([
      {
        id: 'held:h:compress-video',
        toolId: 'compress-video',
        title: 'Compress Video',
        section: 'now',
        does: 'open',
        blocked: { reason: 'Needs the Media toolkit', fix: 'install-toolkit' },
      },
    ]);
    assert.equal(run, undefined);
  });
});

describe('the list’s lines', () => {
  const list = [{ id: 'compress-video' }, { id: 'convert-audio' }];
  const runs = [
    { toolId: 'compress-video', title: 'Compress' },
    { toolId: 'convert-audio', choice: 'mp3', title: 'Convert to MP3' },
    {
      toolId: 'convert-audio',
      choice: 'flac',
      title: 'Convert to FLAC',
      typed: true as const,
    },
    {
      toolId: 'convert-audio',
      choice: 'wav',
      title: 'Convert to WAV',
      blocked: 'Already WAV',
    },
  ];

  test('each tool, its run beside it and its choices under it', () => {
    const lines = menuRows(list, runs, () => false);
    assert.deepEqual(
      lines.map(({ tool, run }) => `${tool.id}:${run?.choice ?? '-'}`),
      [
        'compress-video:-',
        'convert-audio:-',
        'convert-audio:mp3',
        'convert-audio:wav',
      ],
    );
    assert.equal(runnable(lines[0]), true);
    assert.equal(runnable(lines[1]), false);
    assert.equal(runnable(lines[3]), false);
    assert.equal(runnable(undefined), false);
  });

  test('a choice found only by typing shows once typed', () => {
    const lines = menuRows(list, runs, (run) => run.choice === 'flac');
    assert.ok(lines.some(({ run }) => run?.choice === 'flac'));
  });

  test('tools come first, so a late answer never moves the first line', () => {
    const before = menuRows(list, [], () => false);
    const after = menuRows(list, runs, () => false);
    assert.equal(before[0].tool, after[0].tool);
  });
});
