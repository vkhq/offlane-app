// SPDX-License-Identifier: GPL-3.0-or-later
// A run answered while its tab isn't showing, on every tool there is: the
// tab holds it, History has its session, and the tab shows it when it is
// come back to. A tool added later is tested here as it is, with nothing to
// write for it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { act } from 'react';

import type { DeskRun } from '../../renderer/pdf/desk/useDeskRun';
import type {
  StandardTool,
  StandardToolPage,
} from '../../renderer/toolkit/standardTool';
import type { Options } from 'offlane-core/shared/tools';
import type { ToolPageHere } from './toolPages';

const require = createRequire(import.meta.filename);

// What every PDF tool's screen runs with, by tool, as it was last drawn:
// taken before the pages are read, so a test can run each whatever its
// screen asks for first (a page marked, a password typed).
const desk = require.resolve('../../renderer/pdf/desk/useDeskRun');
const deskRun = require(
  desk,
) as typeof import('../../renderer/pdf/desk/useDeskRun');
const runs: Record<string, DeskRun> = {};
require.cache[desk]!.exports = {
  ...deskRun,
  useDeskRun: (given: Parameters<typeof deskRun.useDeskRun>[0]) =>
    (runs[given.tool.id] = deskRun.useDeskRun(given)),
};

const { answers, loadFilm, open, press, saved, settle, toolPages, view } =
  require('./toolPages') as typeof import('./toolPages');
const { saveTabNow } =
  require('../../renderer/sessions') as typeof import('../../renderer/sessions');
const { standardTool } =
  require('../../renderer/toolkit/standardTool') as typeof import('../../renderer/toolkit/standardTool');

type Shown = Awaited<ReturnType<typeof open>>;

/** A file a session keeps, of a kind `tool` takes. */
const names: Record<string, string> = {
  video: 'film.mp4',
  audio: 'song.mp3',
  image: 'photo.png',
  pdf: 'paper.pdf',
  document: 'letter.docx',
};
const fileFor = ({ tool }: ToolPageHere) => {
  const name = tool.extensions?.[0]
    ? `thing.${tool.extensions[0].replace(/^\./, '')}`
    : (names[tool.accepts?.[0] ?? ''] ?? 'thing.bin');
  return { kind: 'saved-file', token: 'first', name, size: 10, type: '' };
};

/** What the tool has before it is run. */
const start = (one: ToolPageHere) =>
  one.config?.input.kind === 'record'
    ? {
        'view:take': {
          id: 'take',
          state: 'done',
          file: fileFor(one),
          seconds: 5,
          error: '',
        },
      }
    : { items: [fileFor(one)] };

/** The tool's page, but for what its own options, list or editor hold its
 *  button for: runs, their results and History are the same. */
const unheld = (one: ToolPageHere): ToolPageHere => {
  const {
    blocked: _blocked,
    useHeld: _held,
    useReason: _reason,
    list: _list,
    editor: _editor,
    ...config
  } = one.config as StandardTool<Options>;
  const Page: StandardToolPage = standardTool(config);
  const { needs: _needs, ...tool } = one.tool;
  return { tool: tool as typeof one.tool, Page, config };
};

const pdf = {
  id: 'pdf',
  name: 'paper.pdf',
  bytes: 10,
  version: 1,
  pages: [{ width: 600, height: 800, turn: 0, label: '1' }],
  limits: { print: true, copy: true, edit: true },
  encrypted: 'no',
};

let tabs = 0;
/** Answers the run asked for last; null until one is. */
let answer: ((jobs: unknown[]) => void) | null = null;
let refuse: ((error: Error) => void) | null = null;

beforeEach(() => {
  answer = null;
  answers.open = async () => ({ state: 'ready', info: pdf });
  answers.run = () =>
    new Promise((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
});
afterEach(() => {
  saved.length = 0;
  for (const name of Object.keys(answers)) delete answers[name];
});
// History says what it holds, as main does.
view.sessions = new Proxy(view.sessions as object, {
  get: (sessions, name) =>
    name === 'get'
      ? async (id: string) => saved.findLast((entry) => entry.id === id) ?? null
      : (Reflect.get(sessions, name) as unknown),
});
// What the engines are is known, and that none is needed.
view.engines = new Proxy(view.engines as object, {
  get: (engines, name) =>
    name === 'view'
      ? async () => ({})
      : (Reflect.get(engines, name) as unknown),
});

const job = (one: ToolPageHere) => ({
  id: `run-${one.tool.id}`,
  toolId: one.tool.id,
  input: fileFor(one).name,
  status: 'running',
  progress: 10,

  outputs: [],
  createdAt: 1,
});

/** Opens the tool and has it ask main for a run, not answered yet. */
async function running(one: ToolPageHere) {
  const id = `late-${++tabs}`;
  const attempt = async (page: ToolPageHere) => {
    const shown = await open(page, id, start(one));
    await loadFilm(shown.box, 60);
    if (one.tool.group === 'pdf') {
      act(() => void runs[one.tool.id]!.run({ values: {} }));
      await settle();
    } else {
      const button = shown.box.querySelector('[data-run-button]');
      if (button) await press(button);
    }
    return shown;
  };
  let shown = await attempt(one);
  let as = one;
  if (!answer && one.config) {
    await shown.close();
    as = unheld(one);
    shown = await attempt(as);
  }
  assert.ok(answer, 'no run was asked for');
  return { id, shown, back: () => open(as, id) };
}
/** Lets the answer land, and saves what waits to be saved. */
const landed = async (tab: string) => {
  await settle();
  saveTabNow(tab);
  await settle();
};

const underWay = (shown: Shown) => Boolean(shown.read('view:asked:run'));

const tools = toolPages.filter(
  // Download Video's downloads are no tool's runs, and are tested with its
  // look-ups. Record Screen's recording is the core's, and nothing of the
  // tab's.
  ({ tool }) => !['download-video', 'record-screen'].includes(tool.id),
);

describe('a run answered while its tab isn’t showing', () => {
  for (const one of tools) {
    test(one.tool.name, async () => {
      const { id, shown, back } = await running(one);
      await shown.leave();
      assert.ok(underWay(shown), 'not under way');
      await act(async () => answer!([job(one)]));
      await landed(id);
      assert.deepEqual(shown.kept().jobs, [`run-${one.tool.id}`]);
      assert.equal(underWay(shown), false);
      const list = one.tool.group === 'pdf' ? 'runs' : 'rounds';
      const rounds = shown.kept()[list] as { ids: string[] }[];
      assert.deepEqual(rounds[0]!.ids, [`run-${one.tool.id}`]);
      // History has it, as it has every session but a recording's, which
      // isn't kept; and no page names a session History doesn't have.
      const { session } = shown.kept();
      if (one.config?.input.kind === 'record') assert.equal(session, null);
      else {
        assert.ok(session);
        const entry = saved.findLast(({ id }) => id === session);
        assert.deepEqual(entry?.state.jobs, [`run-${one.tool.id}`]);
      }
      const again = await back();
      assert.deepEqual(again.kept().jobs, [`run-${one.tool.id}`]);
      await again.close();
    });
  }
});

describe('a run refused while its tab isn’t showing', () => {
  for (const id of ['compress-video', 'pdf-to-images']) {
    const one = tools.find(({ tool }) => tool.id === id)!;
    test(`${one.tool.name} says why, and can be run again`, async () => {
      const { shown, back } = await running(one);
      await shown.leave();
      await act(async () => refuse!(new Error('The disk is full.')));
      await settle();
      assert.equal(underWay(shown), false);
      const again = await back();
      assert.match(again.box.textContent, /The disk is full/);
      await again.close();
    });
  }
});
