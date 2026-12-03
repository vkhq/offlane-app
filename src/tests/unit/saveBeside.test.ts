// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { LauncherStore } from '../../main/launcher/service/store';
import { writeOutput } from '../../main/tools/output';
import {
  isInside,
  outputFolder,
  SPLIT_NOTE,
  UNWRITABLE_NOTE,
} from '../../main/tools/outputFolder';
import { type ToolHandler, ToolQueue } from '../../main/tools/queue';
import {
  Confirm,
  CONFIRM_MS,
  confirmTime,
  setConfirmTime,
} from 'offlane-core/shared/launcher/confirm';
import { enterHolds } from '../../shared/launcher/returnOnFile';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import { defineOptions, type ToolJob } from 'offlane-core/shared/tools';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'save-beside-')));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const folder = (name = `dir-${++n}`) => {
  const dir = path.join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const file = (dir: string, name: string, text = 'x') => {
  const at = path.join(dir, name);
  writeFileSync(at, text);
  return at;
};

describe('where results are saved', () => {
  const base = {
    isFile: (input: string) => path.isAbsolute(input),
    saveDir: '/save',
    temporary: (dir: string) => dir.startsWith('/tmp'),
    writable: () => true,
  };

  test('the save folder, unless beside the original was chosen', () => {
    assert.deepEqual(
      outputFolder({ ...base, inputs: ['/a/x.mov'], place: 'folder' }),
      { dir: '/save' },
    );
    assert.deepEqual(
      outputFolder({ ...base, inputs: ['/a/x.mov'], place: 'beside' }),
      { dir: '/a' },
    );
  });

  test('a link, or a pasted or recorded file, always the save folder', () => {
    for (const inputs of [['https://example.com/v'], ['/tmp/pasted/a.png']]) {
      assert.deepEqual(outputFolder({ ...base, inputs, place: 'beside' }), {
        dir: '/save',
      });
    }
  });

  test('a folder that can’t be written: the save folder, said', () => {
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/locked/x.mov'],
        place: 'beside',
        writable: () => false,
      }),
      { dir: '/save', note: UNWRITABLE_NOTE },
    );
    // One that isn't there any more is the same.
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/gone/x.mov'],
        place: 'beside',
        real: () => {
          throw new Error('ENOENT');
        },
      }),
      { dir: '/save', note: UNWRITABLE_NOTE },
    );
  });

  test('files joined from different folders: the save folder, said', () => {
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/a/1.mov', '/b/2.mov'],
        place: 'beside',
      }),
      { dir: '/save', note: SPLIT_NOTE },
    );
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/a/1.mov', '/a/2.mov'],
        place: 'beside',
      }),
      { dir: '/a' },
    );
  });

  test('a folder reached through a link is written in as it really is', () => {
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/link/x.mov'],
        place: 'beside',
        real: (dir) => (dir === '/link' ? '/real' : dir),
      }),
      { dir: '/real' },
    );
    // Not into Offlane's own temporary folder by way of a link.
    assert.deepEqual(
      outputFolder({
        ...base,
        inputs: ['/link/x.mov'],
        place: 'beside',
        real: () => '/tmp/pasted',
      }),
      { dir: '/save' },
    );
  });

  test('isInside', () => {
    assert.equal(isInside('/tmp/a/b', '/tmp'), true);
    assert.equal(isInside('/tmp', '/tmp'), true);
    assert.equal(isInside('/tmpx/a', '/tmp'), false);
    assert.equal(isInside('/', '/tmp'), false);
  });
});

/** A tool that copies its input to "<name>-out.txt", slowly enough for two
 *  to run at once. */
const copier: ToolHandler = {
  options: defineOptions({}),
  run: async (context) => {
    await writeOutput(context, '-out', 'txt', async (dir) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const out = path.join(dir, 'out.txt');
      writeFileSync(out, readFileSync(context.input));
      return { file: out, ext: 'txt' };
    });
  },
};

/** A queue saving to `save`, beside originals unless a run says, and the
 *  jobs it ended, once all have. */
function queue(
  save: string,
  more: Partial<ConstructorParameters<typeof ToolQueue>[0]> = {},
) {
  const tools = new ToolQueue({
    handlers: new Map([['copy', copier]]),
    getFfmpeg: () => null,
    getOutputDir: () => save,
    savePlace: () => 'beside',
    concurrency: 4,
    ...more,
  });
  const ended = (count: number) =>
    new Promise<ToolJob[]>((resolve) => {
      const done = new Map<string, ToolJob>();
      tools.on('job-updated', (job) => {
        if (job.status === 'done' || job.status === 'failed') {
          done.set(job.id, job);
          if (done.size === count) resolve([...done.values()]);
        }
      });
    });
  return { tools, ended };
}

describe('saving beside the original', () => {
  test('each file’s results beside it, from different folders', async () => {
    const save = folder();
    const [a, b] = [folder(), folder()];
    const { tools, ended } = queue(save);
    const finished = ended(2);
    tools.run('copy', {
      files: [file(a, 'one.txt'), file(b, 'two.txt')],
      links: [],
      values: {},
    });
    await finished;
    assert.deepEqual(readdirSync(a).sort(), ['one-out.txt', 'one.txt']);
    assert.deepEqual(readdirSync(b).sort(), ['two-out.txt', 'two.txt']);
    assert.deepEqual(readdirSync(save), []);
  });

  test('a name that is taken is numbered; nothing there is replaced', async () => {
    const save = folder();
    const dir = folder();
    const input = file(dir, 'clip.txt', 'new');
    file(dir, 'clip-out.txt', 'keep me');
    const { tools, ended } = queue(save);
    const finished = ended(1);
    tools.run('copy', { files: [input], links: [], values: {} });
    await finished;
    assert.equal(
      readFileSync(path.join(dir, 'clip-out.txt'), 'utf8'),
      'keep me',
    );
    assert.equal(
      readFileSync(path.join(dir, 'clip-out (2).txt'), 'utf8'),
      'new',
    );
  });

  test('two runs at once never share a name', async () => {
    const save = folder();
    const dir = folder();
    const input = file(dir, 'same.txt');
    const { tools, ended } = queue(save);
    const finished = ended(2);
    tools.run('copy', { files: [input], links: [], values: {} });
    tools.run('copy', { files: [input], links: [], values: {} });
    await finished;
    assert.deepEqual(readdirSync(dir).sort(), [
      'same-out (2).txt',
      'same-out.txt',
      'same.txt',
    ]);
  });

  test('a folder it can’t write in: the save folder, with a note', async () => {
    const save = folder();
    const dir = folder();
    const { tools, ended } = queue(save, { canWrite: (at) => at !== dir });
    const finished = ended(1);
    tools.run('copy', { files: [file(dir, 'ro.txt')], links: [], values: {} });
    const [job] = await finished;
    assert.equal(job.note, UNWRITABLE_NOTE);
    assert.deepEqual(readdirSync(save), ['ro-out.txt']);
    assert.deepEqual(readdirSync(dir), ['ro.txt']);
  });

  test('a temporary input: the save folder, with nothing said', async () => {
    const save = folder();
    const pasted = folder('pasted');
    const { tools, ended } = queue(save, {
      temporary: (at) => isInside(at, pasted),
    });
    const finished = ended(1);
    tools.run('copy', {
      files: [file(pasted, 'p.txt')],
      links: [],
      values: {},
    });
    const [job] = await finished;
    assert.equal(job.note, undefined);
    assert.deepEqual(readdirSync(save), ['p-out.txt']);
  });

  test('a folder swapped for a link after it started isn’t followed', async () => {
    const save = folder();
    const dir = folder();
    const elsewhere = folder();
    const input = file(dir, 'swap.txt');
    const swapper: ToolHandler = {
      options: defineOptions({}),
      run: async (context) => {
        // Swapped while it works: the folder is now a link elsewhere.
        renameSync(dir, `${dir}-moved`);
        symlinkSync(elsewhere, dir);
        await writeOutput(context, '-out', 'txt', async (work) => {
          const out = path.join(work, 'out.txt');
          writeFileSync(out, 'made');
          return { file: out, ext: 'txt' };
        });
      },
    };
    const tools = new ToolQueue({
      handlers: new Map([['swap', swapper]]),
      getFfmpeg: () => null,
      getOutputDir: () => save,
      savePlace: () => 'beside',
    });
    const done = new Promise<ToolJob>((resolve) =>
      tools.on('job-updated', (job) => {
        if (job.status === 'done' || job.status === 'failed') resolve(job);
      }),
    );
    tools.run('swap', { files: [input], links: [], values: {} });
    const job = await done;
    assert.equal(job.status, 'done');
    assert.deepEqual(readdirSync(elsewhere), []);
    assert.deepEqual(readdirSync(save), ['swap-out.txt']);
  });

  test('the save folder by default, and this once when a run says', async () => {
    const save = folder();
    const dir = folder();
    const plain = queue(save, { savePlace: undefined });
    let finished = plain.ended(1);
    plain.tools.run('copy', {
      files: [file(dir, 'd.txt')],
      links: [],
      values: {},
    });
    await finished;
    assert.deepEqual(readdirSync(save), ['d-out.txt']);
    const once = queue(save);
    finished = once.ended(1);
    once.tools.run('copy', {
      files: [file(dir, 'e.txt')],
      links: [],
      values: {},
      place: 'folder',
    });
    await finished;
    assert.deepEqual(readdirSync(save).sort(), ['d-out.txt', 'e-out.txt']);
  });
});

describe('Return on a File', () => {
  const row = (source: LauncherItem['source'], folder = false) => ({
    id: `${source}:x`,
    source,
    title: 'x',
    actions: [],
    ...(folder && { folder: true }),
  });

  test('changes only what ↵ does on a file found', () => {
    assert.equal(enterHolds(row('file'), 'actions'), true);
    assert.equal(enterHolds(row('output'), 'actions'), true);
    assert.equal(enterHolds(row('file'), 'open'), false);
    assert.equal(enterHolds(row('file', true), 'actions'), false);
    for (const source of ['tool', 'app', 'run', 'held'] as const) {
      assert.equal(enterHolds(row(source), 'actions'), false, source);
    }
    assert.equal(enterHolds(undefined, 'actions'), false);
  });
});

describe('the time to confirm', () => {
  after(() => setConfirmTime(CONFIRM_MS));

  test('2 or 5 seconds, and nothing else', () => {
    let now = 0;
    const confirm = new Confirm(() => now);
    setConfirmTime(5000);
    assert.equal(confirmTime(), 5000);
    confirm.ask('trash');
    now = 4500;
    assert.equal(confirm.ask('trash'), true);
    setConfirmTime(60_000);
    setConfirmTime('5000');
    assert.equal(confirmTime(), 5000);
    setConfirmTime(2000);
    confirm.ask('trash');
    now += 2500;
    assert.equal(confirm.ask('trash'), false);
  });

  test('settings read from launcher.json: the wrong ones are the defaults', () => {
    const at = path.join(folder(), 'launcher.json');
    writeFileSync(
      at,
      JSON.stringify({
        v: 1,
        settings: {
          returnOnFile: 'delete',
          saveResults: '/etc',
          confirmSeconds: 9,
          showOn: 'key-window',
        },
      }),
    );
    const settings = new LauncherStore(at).getSettings();
    assert.equal(settings.returnOnFile, 'open');
    assert.equal(settings.saveResults, 'folder');
    assert.equal(settings.confirmSeconds, 2);
    assert.equal(settings.showOn, 'key-window');
  });
});
