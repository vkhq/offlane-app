import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { Outputs } from '../../main/launcher/service/providers/outputs';
import { checkSearch } from '../../main/launcher/service/search';
import {
  backspaceStep,
  escapeStep,
  tabStep,
} from '../../shared/launcher/escape';
import type { HeldRow, HeldState } from 'offlane-core/shared/launcher/held';
import {
  checkKinds,
  firstChoice,
  fitsTool,
  toolFirstStep,
  toolFirstVerb,
} from 'offlane-core/shared/launcher/toolFirst';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';

const tool: LauncherItem = {
  id: 'tool:compress-video',
  source: 'tool',
  title: 'Compress Video',
  actions: ['open'],
};
const file = (
  title: string,
  more: Partial<LauncherItem> = {},
): LauncherItem => ({
  id: `file:/a/${title}`,
  source: 'file',
  title,
  actions: ['open'],
  ...more,
});

describe('⇥ on a tool asks for its file', () => {
  test('a tool that takes files, with nothing held', () => {
    const step = (more: Partial<Parameters<typeof tabStep>[0]> = {}) =>
      tabStep({
        shift: false,
        item: tool,
        held: false,
        jobs: false,
        takesFiles: true,
        ...more,
      });
    assert.equal(step(), 'tool-first');
    // One that takes none: as before, the job cards or nothing.
    assert.equal(step({ takesFiles: false }), 'stay');
    assert.equal(step({ takesFiles: false, jobs: true }), 'jobs');
    // Held files: the tool is one of their rows already.
    assert.equal(step({ held: true }), 'stay');
    // Already picked: ⇥ on a file holds it.
    assert.equal(
      step({ toolFirst: true, item: file('a.mov', { kind: 'video' }) }),
      'hold',
    );
  });

  test('⇧⇥, Esc and ⌫ on nothing go back a step, through the one ladder', () => {
    assert.equal(
      tabStep({
        shift: true,
        item: undefined,
        held: false,
        jobs: false,
        toolFirst: true,
      }),
      'leave-tool',
    );
    const state = {
      panel: false,
      view: false,
      inJobs: false,
      text: 'repo',
      held: false,
      toolFirst: true,
    };
    assert.equal(escapeStep(state), 'clear-text');
    assert.equal(escapeStep({ ...state, text: '' }), 'leave-tool');
    assert.equal(escapeStep({ ...state, text: '', toolFirst: false }), 'hide');
    assert.equal(escapeStep({ ...state, panel: true }), 'close-panel');
    assert.equal(
      backspaceStep({ text: '', held: false, repeat: false, toolFirst: true }),
      'leave-tool',
    );
    // Held down to clear the text, it goes no further.
    assert.equal(
      backspaceStep({ text: '', held: false, repeat: true, toolFirst: true }),
      null,
    );
    assert.equal(
      backspaceStep({ text: 'x', held: false, repeat: false, toolFirst: true }),
      null,
    );
    assert.equal(
      backspaceStep({ text: '', held: true, repeat: false }),
      'drop-last',
    );
  });
});

describe('only what it takes is listed', () => {
  test('files of its kinds; never a folder, or one of no known kind', () => {
    const video = ['video'] as const;
    assert.equal(fitsTool(file('a.mov', { kind: 'video' }), video), true);
    assert.equal(fitsTool(file('a.mp3', { kind: 'audio' }), video), false);
    assert.equal(fitsTool(file('a', { folder: true }), video), false);
    assert.equal(fitsTool(file('a.ts', { kind: 'file' }), video), false);
    assert.equal(
      fitsTool({ ...file('a.mov', { kind: 'video' }), source: 'app' }, video),
      false,
    );
  });

  test('the kinds asked for are checked', () => {
    assert.deepEqual(checkKinds(undefined), undefined);
    assert.deepEqual(checkKinds(['video', 'audio']), ['video', 'audio']);
    for (const bad of [[], ['video', 'video'], ['exe'], 'video', [1], null]) {
      assert.throws(() => checkKinds(bad), /kinds/);
    }
    assert.deepEqual(
      checkSearch({ requestId: 1, query: 'x', kinds: ['audio'] }),
      { requestId: 1, query: 'x', kinds: ['audio'] },
    );
    assert.throws(() =>
      checkSearch({ requestId: 1, query: 'x', kinds: ['a'] }),
    );
  });

  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-first-')));
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('recent outputs too', () => {
    const made = ['a.mov', 'b.mp3', 'c.png'].map((name) => {
      const made = path.join(dir, name);
      writeFileSync(made, 'x');
      return made;
    });
    const outputs = new Outputs(() => made, dir);
    assert.deepEqual(
      outputs.search('', ['video']).map(({ title }) => title),
      ['a.mov'],
    );
    assert.deepEqual(
      outputs.search('b', ['video', 'audio']).map(({ title }) => title),
      ['b.mp3'],
    );
    assert.equal(outputs.has(`output:${made[2]}`), false);
  });
});

describe('↵ on the file', () => {
  const row = (more: Partial<HeldRow>): HeldRow => ({
    id: 'held:h1:x',
    title: 'x',
    section: 'now',
    does: 'run',
    ...more,
  });
  const state = (rows: HeldRow[]): HeldState => ({
    id: 'h1',
    what: 'files',
    origin: 'search',
    label: 'a.mov',
    kind: 'video',
    count: 1,
    rows,
  });

  test('runs a tool that runs as it is, and ⌘↵ adjusts it', () => {
    const own = row({ id: 'held:h1:compress-video', toolId: 'compress-video' });
    const held = state([
      row({ id: 'held:h1:mute-video', toolId: 'mute-video' }),
      own,
    ]);
    assert.deepEqual(
      toolFirstStep(held, 'compress-video', 'Compress Video', false),
      {
        step: 'do',
        row: own,
      },
    );
    assert.deepEqual(
      toolFirstStep(held, 'compress-video', 'Compress Video', true),
      {
        step: 'adjust',
        row: own,
      },
    );
  });

  test('a tool of choices lists them: none is run that wasn’t named', () => {
    const held = state([
      row({
        id: 'held:h1:convert-audio:mp3',
        toolId: 'convert-audio',
        choice: 'mp3',
      }),
      row({
        id: 'held:h1:convert-audio',
        toolId: 'convert-audio',
        does: 'open',
        section: 'adjust',
      }),
    ]);
    assert.deepEqual(
      toolFirstStep(held, 'convert-audio', 'Convert Audio', false),
      {
        step: 'choose',
        query: 'Convert Audio',
      },
    );
    assert.equal(
      toolFirstStep(held, 'convert-audio', 'Convert Audio', true).step,
      'adjust',
    );
  });

  test('the first choice that can be done is the one selected', () => {
    const item = (key: string, dimmed?: string): LauncherItem => ({
      id: `held:h1:${key}`,
      source: 'held',
      title: key,
      ...(dimmed && { dimmed }),
      actions: ['do', 'adjust'],
    });
    const rows = [
      item('convert-audio'),
      item('trim-audio:other'),
      item('convert-audio:mp3', 'Already MP3'),
      item('convert-audio:wav'),
    ];
    assert.equal(firstChoice(rows, 'convert-audio'), 3);
    assert.equal(firstChoice(rows.slice(0, 3), 'convert-audio'), -1);
  });

  test('one that must be seen opens; one not offered is refused', () => {
    const trim = row({
      id: 'held:h1:trim-video',
      toolId: 'trim-video',
      does: 'open',
    });
    assert.deepEqual(
      toolFirstStep(state([trim]), 'trim-video', 'Trim', false),
      {
        step: 'do',
        row: trim,
      },
    );
    assert.deepEqual(
      toolFirstStep(state([trim]), 'mute-video', 'Mute', false),
      {
        step: 'refused',
      },
    );
    assert.deepEqual(toolFirstStep(null, 'mute-video', 'Mute', false), {
      step: 'refused',
    });
  });

  test('the footer’s word', () => {
    assert.equal(toolFirstVerb('Compress', false), 'Compress');
    assert.equal(toolFirstVerb('Convert', true), 'Choose');
    assert.equal(toolFirstVerb(undefined, false), 'Open');
  });
});
