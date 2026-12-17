// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  LEADS,
  spaceOpens,
  menuKey,
  menuRows,
  type NextOutput,
  nextRuns,
  nextTools,
  oneSubtitleFile,
  runnable,
  SUBTITLES_INTO,
  subtitleSeed,
  tabSeed,
  takes,
} from '../../renderer/toolkit/nextRuns';
import { type FileKind, fileKindOf } from 'offlane-core/shared/fileKinds';
import { SUBTITLE_ACCEPT } from 'offlane-core/shared/media/subtitles';
import { rowsForFiles } from 'offlane-core/shared/launcher/fileRows';
import {
  type ToolInfo,
  toolsForKinds,
} from 'offlane-core/shared/launcher/fileTools';
import type { HeldFacts } from 'offlane-core/shared/launcher/held';
import type { Launch } from 'offlane-core/shared/launcher/launch';
import type { WindowRow } from 'offlane-core/shared/launcher/window';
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

describe('tools that open in a tab of their own', () => {
  const offered: WindowRow[] = [
    {
      id: 'held:h:compress-pdf',
      toolId: 'compress-pdf',
      title: 'Compress PDF',
      section: 'now',
      does: 'run',
    },
    {
      id: 'held:h:split-pdf:every',
      toolId: 'split-pdf',
      choice: 'every',
      title: 'Split Every Page',
      section: 'now',
      does: 'run',
      values: { by: 'Every Page' },
    },
    {
      id: 'held:h:organize-pdf',
      toolId: 'organize-pdf',
      title: 'Organize PDF',
      section: 'now',
      does: 'run',
      blocked: { reason: 'Needs its password' },
    },
  ];

  test('aren’t run from the list, nor said to be refused there', () => {
    const steps = new Set(['compress-pdf']);
    const runs = nextRuns(offered, (id) => steps.has(id));
    assert.deepEqual(
      runs.map(({ toolId }) => toolId),
      ['compress-pdf'],
    );
    // Every tool can be a step unless said otherwise.
    assert.equal(nextRuns(offered).length, 3);
  });

  test('open with the outputs, and the run’s values if one was picked', () => {
    const files = ['a.pdf', 'b.pdf'];
    assert.deepEqual(tabSeed(files, false), {
      items: ['a.pdf', 'b.pdf'],
      opened: true,
    });
    const run = nextRuns(offered)[1];
    assert.deepEqual(tabSeed(files, undefined, run), {
      items: ['a.pdf', 'b.pdf'],
      opened: true,
      values: { by: 'Every Page' },
    });
    // A copy: the tab's list is its own.
    const seed = tabSeed(files, false);
    assert.notEqual(seed?.items, files);
  });

  test('working on one file at a time, take the first', () => {
    assert.deepEqual(tabSeed(['a.pdf', 'b.pdf'], true)?.items, ['a.pdf']);
  });

  test('with no file to give, open nothing', () => {
    assert.equal(tabSeed([], false), null);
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

describe('where a run’s results lead on', () => {
  const listed = all.map((tool) => ({
    id: tool.id,
    name: tool.name,
    group: tool.group,
    accepts: tool.accepts as FileKind[],
    readsText: tool.readsText,
    extensions: tool.extensions,
  }));
  const fromTool = (id: string) => {
    const tool = listed.find((one) => one.id === id);
    assert.ok(tool, id);
    return tool;
  };
  const output = (name: string): NextOutput => ({
    name,
    kind: fileKindOf(name),
    source: 'tool',
  });
  /** The ids offered for `names`, made by `from`, in order. */
  const offered = (from: string, ...names: string[]) =>
    nextTools(listed, names.map(output), fromTool(from), null).map(
      (tool) => tool.id,
    );

  test('every lead is a tool, led to from a tool', () => {
    for (const [from, leads] of Object.entries(LEADS)) {
      fromTool(from);
      for (const id of leads) fromTool(id);
    }
  });

  test('a recording is transcribed first', () => {
    const ids = offered('record-audio', 'Recording 2026-12-02 at 10.42.07.m4a');
    assert.equal(ids[0], 'transcribe');
    // The other sound tools follow, as before.
    assert.ok(ids.includes('convert-audio'));
  });

  test('a transcript is translated, summed up, or burnt into its video', () => {
    assert.deepEqual(offered('transcribe', 'talk.srt'), [
      'translate',
      'summarize',
      'burn-in-subtitles',
      'batch-rename',
    ]);
    assert.deepEqual(offered('transcribe', 'talk.vtt'), [
      'translate',
      'summarize',
      'burn-in-subtitles',
      'batch-rename',
    ]);
    // Plain text has no times to burn in. Batch Rename takes any file,
    // and Convert Document and Convert to PDF plain text.
    assert.deepEqual(offered('transcribe', 'talk.txt'), [
      'translate',
      'summarize',
      'batch-rename',
      'convert-document',
      'convert-to-pdf',
    ]);
  });

  test('text read from a picture or a PDF is translated or summed up', () => {
    assert.deepEqual(offered('extract-text', 'scan.txt'), [
      'translate',
      'summarize',
      'batch-rename',
      'convert-document',
      'convert-to-pdf',
    ]);
    assert.deepEqual(offered('extract-text', 'scan.md'), [
      'translate',
      'summarize',
      'batch-rename',
      'convert-document',
      'convert-to-pdf',
    ]);
    // A scan made searchable is most often made to be converted, so
    // Convert PDF comes first; the PDF tools follow, as it is a PDF.
    const pdf = offered('extract-text', 'scan-searchable.pdf');
    assert.deepEqual(pdf.slice(0, 3), [
      'convert-pdf',
      'translate',
      'summarize',
    ]);
    assert.ok(pdf.includes('compress-pdf'));
  });

  test('translated subtitles are burnt in', () => {
    assert.equal(offered('translate', 'talk-fr.srt')[0], 'burn-in-subtitles');
    assert.ok(offered('translate', 'talk-fr.srt').includes('summarize'));
    assert.ok(
      !offered('translate', 'notes-fr.md').includes('burn-in-subtitles'),
    );
  });

  test('a document from any tool leads to the tools that read text', () => {
    // Its own group first, as for any tool that leads nowhere in particular.
    assert.deepEqual(offered('summarize', 'report-summary.md'), [
      'summarize',
      'translate',
      'batch-rename',
      'convert-document',
      'convert-to-pdf',
    ]);
  });

  test('Convert to PDF is offered only for the files it takes', () => {
    const convert = fromTool('convert-to-pdf');
    for (const name of ['notes.docx', 'Sheet.XLSX', 'deck.pptx', 'a.md']) {
      assert.equal(takes(convert, output(name)), true, name);
    }
    // Documents of other sorts, and what isn't a document at all.
    for (const name of ['data.tsv', 'book.ipynb', 'scan.pdf', 'talk.srt']) {
      assert.equal(takes(convert, output(name)), false, name);
    }
    assert.ok(!offered('transcribe', 'talk.srt').includes('convert-to-pdf'));
  });

  test('Convert Document is offered only for the files it reads', () => {
    const convert = fromTool('convert-document');
    for (const name of [
      'notes.docx',
      'a.md',
      'page.HTM',
      'book.epub',
      'notebook.ipynb',
      'paper.tex',
      'letter.rtf',
    ]) {
      assert.equal(takes(convert, output(name)), true, name);
    }
    // Documents it doesn't read, and what isn't a document at all.
    for (const name of ['Sheet.xlsx', 'deck.pptx', 'scan.pdf', 'talk.srt']) {
      assert.equal(takes(convert, output(name)), false, name);
    }
    assert.ok(!offered('transcribe', 'talk.srt').includes('convert-document'));
  });

  test('text tools aren’t offered for what isn’t a document', () => {
    for (const name of ['archive.zip', 'clip.mp4', 'photo.png']) {
      const ids = offered('transcribe', name);
      assert.ok(!ids.includes('translate'), name);
      assert.ok(!ids.includes('summarize'), name);
      assert.ok(!ids.includes('burn-in-subtitles') || name === 'clip.mp4');
    }
    assert.equal(takes(fromTool('translate'), output('notes.docx')), true);
    assert.equal(takes(fromTool('translate'), output('song.mp3')), false);
    // A sheet, slides or a book is a document, but not one read as text.
    for (const name of ['sheet.xlsx', 'deck.pptx', 'book.epub']) {
      assert.equal(takes(fromTool('translate'), output(name)), false, name);
      assert.equal(takes(fromTool('summarize'), output(name)), false, name);
    }
  });

  test('a document goes on to a tool for any file, as before it had a kind', () => {
    assert.equal(takes(fromTool('batch-rename'), output('notes.docx')), true);
    assert.equal(takes(fromTool('batch-rename'), output('sheet.xlsx')), true);
    // Only documents: a tool for any file isn't offered a video here.
    assert.equal(takes(fromTool('batch-rename'), output('clip.mp4')), false);
  });

  test('Burn In takes one subtitle file a tool made, not several or a download', () => {
    assert.ok(
      !offered('transcribe', 'a.srt', 'b.srt').includes('burn-in-subtitles'),
    );
    // Both are still translated or summed up together.
    assert.deepEqual(offered('transcribe', 'a.srt', 'b.srt'), [
      'translate',
      'summarize',
      'batch-rename',
    ]);
    assert.equal(
      oneSubtitleFile([{ name: 'a.srt', kind: 'file', source: 'download' }]),
      false,
    );
    assert.equal(oneSubtitleFile([output('a.srt')]), true);
  });

  test('tools that can’t run go last, whatever leads to them', () => {
    const ready = new Set(listed.map((tool) => tool.id));
    ready.delete('translate');
    const ids = nextTools(
      listed,
      [output('talk.srt')],
      fromTool('transcribe'),
      ready,
    ).map((tool) => tool.id);
    assert.deepEqual(ids, [
      'summarize',
      'burn-in-subtitles',
      'batch-rename',
      'translate',
    ]);
  });

  test('nothing made, nothing offered', () => {
    assert.deepEqual(nextTools(listed, [], fromTool('transcribe'), null), []);
  });

  test('Burn In’s subtitle file is an option of its, with From File', () => {
    const burnIn = all.find((tool) => tool.id === SUBTITLES_INTO.toolId);
    const options = burnIn?.options as Record<
      string,
      { kind: string; options?: readonly string[] }
    >;
    assert.equal(options[SUBTITLES_INTO.option]?.kind, 'file');
    assert.ok(
      options.subtitles?.options?.includes(SUBTITLES_INTO.values.subtitles),
    );
    for (const extension of ['.srt', '.vtt']) {
      assert.ok(SUBTITLE_ACCEPT.split(',').includes(extension));
    }
  });

  test('Burn In opens with the subtitles chosen, and the video if known', () => {
    assert.deepEqual(
      subtitleSeed('srt-token', 'video-token', {
        subtitles: 'Transcribe',
        textSize: 'Large',
      }),
      {
        items: ['video-token'],
        opened: true,
        values: { subtitles: 'From File', textSize: 'Large' },
        attachments: { subtitleFile: 'srt-token' },
      },
    );
    // Without a video, it waits for one: nothing marked as given.
    assert.deepEqual(subtitleSeed('srt-token', null, {}), {
      items: [],
      values: { subtitles: 'From File' },
      attachments: { subtitleFile: 'srt-token' },
    });
  });
});

describe('the What’s next? button’s keys', () => {
  const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({
    key: k,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...more,
  });

  test('Space opens it, as Return does', () => {
    assert.equal(spaceOpens(key(' ')), true);
  });

  test('not held down, nor with a modifier, nor any other key', () => {
    assert.equal(spaceOpens(key(' ', { repeat: true })), false);
    assert.equal(spaceOpens(key(' ', { metaKey: true })), false);
    assert.equal(spaceOpens(key(' ', { ctrlKey: true })), false);
    assert.equal(spaceOpens(key(' ', { altKey: true })), false);
    // Return is the button's own press.
    assert.equal(spaceOpens(key('Enter')), false);
    assert.equal(spaceOpens(key('a')), false);
  });
});

describe('the keys of a What’s next? list’s search field', () => {
  const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({
    key: k,
    repeat: false,
    metaKey: false,
    isComposing: false,
    ...more,
  });
  // A tool with a run of it as it is, a tool alone, and a run refused.
  const rows = [
    { tool: 'a', run: { toolId: 'a', title: 'Compress' } },
    { tool: 'b' },
    { tool: 'c', run: { toolId: 'c', title: 'Mute', blocked: 'No sound' } },
  ];

  test('↓ and ↑ move the lit row, round from one end to the other', () => {
    assert.deepEqual(menuKey(key('ArrowDown'), 0, rows), { move: 1 });
    assert.deepEqual(menuKey(key('ArrowDown'), 2, rows), { move: 0 });
    assert.deepEqual(menuKey(key('ArrowUp'), 0, rows), { move: 2 });
    assert.deepEqual(menuKey(key('ArrowUp'), 2, rows), { move: 1 });
  });

  test('Return adds the lit row’s tool, and ⌘↵ runs it where it can', () => {
    assert.deepEqual(menuKey(key('Enter'), 1, rows), { pick: 1, now: false });
    assert.deepEqual(menuKey(key('Enter', { metaKey: true }), 0, rows), {
      pick: 0,
      now: true,
    });
    // A row with nothing to run, or a run refused, isn't added by ⌘↵.
    assert.equal(menuKey(key('Enter', { metaKey: true }), 1, rows), null);
    assert.equal(menuKey(key('Enter', { metaKey: true }), 2, rows), null);
  });

  test('Return held down, or with a word being composed, picks nothing', () => {
    assert.equal(menuKey(key('Enter', { repeat: true }), 0, rows), null);
    assert.equal(menuKey(key('Enter', { isComposing: true }), 0, rows), null);
    assert.equal(
      menuKey(key('ArrowDown', { isComposing: true }), 0, rows),
      null,
    );
  });

  test('Escape and Tab close it, even with no rows', () => {
    assert.deepEqual(menuKey(key('Escape'), 0, rows), { close: true });
    assert.deepEqual(menuKey(key('Tab'), 0, rows), { close: true });
    assert.deepEqual(menuKey(key('Escape'), -1, []), { close: true });
  });

  test('typed letters, and keys with no rows, are the field’s own', () => {
    assert.equal(menuKey(key('a'), 0, rows), null);
    assert.equal(menuKey(key(' '), 0, rows), null);
    assert.equal(menuKey(key('ArrowDown'), -1, []), null);
    assert.equal(menuKey(key('Enter'), -1, []), null);
  });
});
