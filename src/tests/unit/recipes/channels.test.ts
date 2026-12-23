// Recipes, as main lets the main window's page reach them: a folder a
// recipe saves in is named to the page by a token it was given, never by
// its path, and a token another page was given names nothing; what a run
// saved reaches the page by name only, on its answers and its topic alike;
// a recipe's file is read only from the dialog; and what a recipe does with
// its results is done once, and only for the runs this page started.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { RecipeRunView } from 'offlane-core/shared/recipes/run';
import type { Recipe } from 'offlane-core/shared/recipes/types';
import {
  askedParams,
  RECIPES_IPC,
  recipeFromPage,
  runForPage,
} from '../../../shared/recipes/ipc';
import { ipcAdapter, type MethodTable } from '../../../main/ipc/adapter';
import {
  PageFolders,
  registerRecipesIpc,
  RunEnds,
  runFiles,
} from '../../../main/recipes';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

const origin = 'app://bundle/main_window';
const home = '/Users/sam';
const id = '0123456789abcdef0123456789abcdef';
const runId = '01234567-89ab-cdef-0123-456789abcdef';

const recipe = (save: Recipe['end']['save']): Recipe => ({
  v: 1,
  id,
  name: 'Video for Email',
  accepts: ['video'],
  steps: [{ toolId: 'compress-video', values: { fit: '25 MB' } }],
  // A list of what to do, never a function.
  // oxlint-disable-next-line unicorn/no-thenable
  end: { save, then: ['reveal', 'copy'] },
});

const view = (patch: Partial<RecipeRunView> = {}): RecipeRunView => ({
  id: runId,
  recipeId: id,
  name: 'Video for Email',
  state: 'running',
  progress: 10,
  step: 1,
  steps: 1,
  files: 1,
  results: [],
  failed: [],
  // oxlint-disable-next-line unicorn/no-thenable
  then: ['reveal', 'copy'],
  startedAt: 1,
  ...patch,
});

function setup() {
  const handlers = new Map<string, Handler>();
  const asked: { name: string; params: unknown }[] = [];
  const sent: unknown[] = [];
  const revealed: string[] = [];
  const copied: string[][] = [];
  const trayed: string[][] = [];
  let tell: (view: RecipeRunView) => void = () => {};
  let file: string | null = null;
  let folder: string | null = null;
  let tokens = 0;
  const answers: Record<string, unknown> = {
    'recipes.list': { recipes: [] },
    'recipes.get': {
      recipe: recipe({ folder: `${home}/Movies/Out` }),
      problem: null,
    },
    'recipes.check': {
      ok: true,
      recipe: recipe({ folder: `${home}/Movies/Out` }),
    },
    'recipes.save': {
      ok: true,
      recipe: recipe({ folder: `${home}/Movies/Out` }),
    },
    'recipes.import': {
      ok: true,
      recipe: { ...recipe('settings'), id: '' },
      dropped: true,
    },
    'recipes.export': {
      path: `${home}/Downloads/Video for Email.offlanerecipe`,
    },
    'recipes.run': view(),
    'recipes.saveTargets': {
      items: [
        { input: { picked: `${home}/Movies/a.mov` }, to: 'recipe-folder' },
        {
          input: { picked: `${home}/Desktop/Screenshot.png` },
          to: 'download-folder',
          why: 'capture',
        },
      ],
      summary: 'mixed',
    },
    'recipes.runs': {
      runs: [
        view({
          state: 'done',
          results: [`${home}/Downloads/clip-compressed.mp4`],
          failed: [{ file: `${home}/Downloads/b.mov`, step: 1, error: 'No' }],
        }),
      ],
    },
    'recipes.cancelRun': {},
    'recipes.undoRun': { moved: 1, left: 2, theirs: 1 },
    'recipes.remove': {},
    'recipes.finder': { ids: [id] },
    'recipes.setFinder': {},
  };
  const registry: MethodTable = {
    has: () => true,
    call: async (name, _ctx, params) => {
      asked.push({ name, params });
      return { result: answers[name] };
    },
  };
  const ipcMain = {
    handle: (channel: string, handler: Handler) => {
      handlers.set(channel, handler);
    },
  };
  const ipc = registerRecipesIpc({
    ipcMain: ipcMain as never,
    ipcHandle: ipcAdapter({
      ipcMain: ipcMain as never,
      registry,
      appOrigin: origin,
    }),
    registry,
    appOrigin: origin,
    home,
    token: () => `token-${(tokens += 1)}`,
    chooseFolder: async () => folder,
    chooseFile: async () => file,
    reveal: (one) => void revealed.push(one),
    copy: async (files) => void copied.push([...files]),
    tray: async (files) => void trayed.push([...files]),
    send: (run) => void sent.push(run),
    onRun: (listener) => {
      tell = listener;
    },
  });
  const invoke = (
    channel: string,
    page: { id: number; url?: string },
    ...args: unknown[]
  ) =>
    handlers.get(channel)!(
      {
        senderFrame: { url: page.url ?? `${origin}/` },
        sender: { id: page.id },
      },
      ...args,
    ) as Promise<Answer>;
  return {
    ipc,
    handlers,
    invoke,
    asked,
    sent,
    revealed,
    copied,
    trayed,
    tell: (one: RecipeRunView) => tell(one),
    chooseFile: (one: string | null) => {
      file = one;
    },
    chooseFolder: (one: string | null) => {
      folder = one;
    },
  };
}

const page = { id: 7 };
const other = { id: 8 };

describe('the recipes’ channels', () => {
  test('registers every channel the page sends', () => {
    const { handlers } = setup();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(RECIPES_IPC)
        .filter((channel) => channel !== RECIPES_IPC.runChanged)
        .sort(),
    );
  });

  test('a page that isn’t the main window gets nothing', async () => {
    const { invoke, asked } = setup();
    for (const channel of [
      RECIPES_IPC.list,
      RECIPES_IPC.get,
      RECIPES_IPC.save,
    ]) {
      const answer = await invoke(
        channel,
        { id: 1, url: 'app://bundle/launcher_window/index.html' },
        id,
      );
      assert.equal(answer.ok, false);
    }
    assert.deepEqual(asked, []);
  });

  test('a recipe’s folder reaches the page as a token and words', async () => {
    const { invoke } = setup();
    const got = await invoke(RECIPES_IPC.get, page, id);
    assert.ok(got.ok);
    assert.doesNotMatch(JSON.stringify(got.value), /\/Users\/sam/);
    const { recipe: held } = got.value as {
      recipe: { end: { save: unknown } };
    };
    assert.deepEqual(held.end.save, {
      folder: 'token-1',
      label: '~/Movies/Out',
    });
    // Asked again, it is the same token, so the page's recipe still names it.
    const again = await invoke(RECIPES_IPC.check, page, held);
    assert.ok(again.ok);
    assert.deepEqual(
      (again.value as { recipe: { end: { save: unknown } } }).recipe.end.save,
      { folder: 'token-1', label: '~/Movies/Out' },
    );
  });

  test('a token is swapped for its folder before the core sees it', async () => {
    const { invoke, asked } = setup();
    const got = await invoke(RECIPES_IPC.get, page, id);
    const { recipe: held } = got.value as { recipe: unknown };
    await invoke(RECIPES_IPC.save, page, held);
    const saved = asked.find((one) => one.name === 'recipes.save');
    assert.ok(saved);
    assert.deepEqual((saved.params as { recipe: Recipe }).recipe.end.save, {
      folder: `${home}/Movies/Out`,
    });
  });

  test('a token another page was given, or none, names no folder', async () => {
    const { invoke, asked } = setup();
    const got = await invoke(RECIPES_IPC.get, page, id);
    const { recipe: held } = got.value as { recipe: unknown };
    const answer = await invoke(RECIPES_IPC.save, other, held);
    assert.equal(answer.ok, false);
    assert.equal(answer.error?.message, 'Choose the folder again');
    const made = await invoke(RECIPES_IPC.save, page, {
      ...recipe('settings'),
      end: { save: { folder: '/etc' } },
    });
    assert.equal(made.ok, false);
    assert.ok(!asked.some((one) => one.name === 'recipes.save'));
  });

  test('a folder is chosen in the dialog alone', async () => {
    const { invoke, chooseFolder } = setup();
    chooseFolder(null);
    assert.deepEqual(await invoke(RECIPES_IPC.chooseFolder, page), {
      ok: true,
      value: null,
    });
    chooseFolder(`${home}/Desktop`);
    const answer = await invoke(RECIPES_IPC.chooseFolder, page);
    assert.deepEqual(answer.value, { folder: 'token-1', label: '~/Desktop' });
  });

  test('a recipe’s file is read only from the dialog', async () => {
    const { invoke, asked, chooseFile } = setup();
    chooseFile(null);
    assert.deepEqual(
      await invoke(RECIPES_IPC.importFile, page, '/etc/passwd'),
      { ok: true, value: null },
    );
    assert.deepEqual(asked, []);
    chooseFile(`${home}/Downloads/x.offlanerecipe`);
    const answer = await invoke(RECIPES_IPC.importFile, page, '/etc/passwd');
    assert.ok(answer.ok);
    assert.deepEqual(asked[0], {
      name: 'recipes.import',
      params: { file: { picked: `${home}/Downloads/x.offlanerecipe` } },
    });
    assert.equal((answer.value as { dropped: boolean }).dropped, true);
  });

  test('an exported recipe is shown in Finder, and named to the page', async () => {
    const { invoke, revealed } = setup();
    const answer = await invoke(RECIPES_IPC.exportFile, page, id);
    assert.deepEqual(answer.value, { name: 'Video for Email.offlanerecipe' });
    assert.deepEqual(revealed, [
      `${home}/Downloads/Video for Email.offlanerecipe`,
    ]);
  });

  test('what a run saved reaches the page by name only', async () => {
    const { invoke, tell, sent } = setup();
    const runs = await invoke(RECIPES_IPC.runs, page);
    assert.doesNotMatch(JSON.stringify(runs.value), /\/Users/);
    assert.deepEqual(
      (runs.value as { runs: RecipeRunView[] }).runs[0].results,
      ['clip-compressed.mp4'],
    );
    tell(view({ state: 'done', results: [`${home}/a/b.mp4`] }));
    assert.doesNotMatch(JSON.stringify(sent), /\/Users/);
    assert.deepEqual((sent[0] as RecipeRunView).results, ['b.mp4']);
  });

  test('a run’s files are the page’s own, by path from the preload or token', async () => {
    const { invoke, asked } = setup();
    const answer = await invoke(
      RECIPES_IPC.run,
      page,
      id,
      [`${home}/clip.mov`, { token: 'abc' }],
      [{ start: 1 }],
    );
    assert.ok(answer.ok);
    assert.deepEqual(asked[0].params, {
      id,
      files: [{ picked: `${home}/clip.mov` }, { token: 'abc' }],
      asked: [{ start: 1 }],
    });
    for (const files of [[], 'x', ['relative.mov'], [{ path: '/etc' }], [42]]) {
      const refused = await invoke(RECIPES_IPC.run, page, id, files);
      assert.equal(refused.ok, false, JSON.stringify(files));
    }
    const badId = await invoke(RECIPES_IPC.run, page, '../x', ['/a.mov']);
    assert.equal(badId.ok, false);
  });

  test('only a run’s own id is cancelled, undone or shown', async () => {
    const { invoke, revealed } = setup();
    for (const channel of [RECIPES_IPC.cancelRun, RECIPES_IPC.undoRun]) {
      assert.equal((await invoke(channel, page, 'nope')).ok, false);
      assert.equal((await invoke(channel, page, runId)).ok, true);
    }
    const shown = await invoke(RECIPES_IPC.revealRun, page, runId);
    assert.ok(shown.ok);
    assert.deepEqual(revealed, [`${home}/Downloads/clip-compressed.mp4`]);
    const gone = await invoke(
      RECIPES_IPC.revealRun,
      page,
      '11111111-89ab-cdef-0123-456789abcdef',
    );
    assert.equal(gone.ok, false);
  });

  test('Undo’s answer says how many files left are another run’s', async () => {
    const { invoke } = setup();
    const answer = await invoke(RECIPES_IPC.undoRun, page, runId);
    assert.deepEqual(answer.value, { moved: 1, left: 2, theirs: 1 });
  });

  test('Finder’s menu is switched for a recipe by its id alone', async () => {
    const { invoke, asked } = setup();
    const shown = await invoke(RECIPES_IPC.finder, page);
    assert.deepEqual(shown.value, { ids: [id] });
    assert.ok((await invoke(RECIPES_IPC.setFinder, page, id, true)).ok);
    for (const [one, on] of [
      ['../Services', true],
      [id, 'yes'],
      [id, undefined],
      [{ id }, false],
    ]) {
      assert.equal(
        (await invoke(RECIPES_IPC.setFinder, page, one, on)).ok,
        false,
      );
    }
    assert.deepEqual(
      asked.filter(({ name }) => name === 'recipes.setFinder'),
      [{ name: 'recipes.setFinder', params: { id, on: true } }],
    );
  });
});

describe('what a recipe does with its results', () => {
  test('is done once, for a run this page started', async () => {
    const { invoke, tell, revealed, copied, trayed } = setup();
    await invoke(RECIPES_IPC.run, page, id, ['/a.mov']);
    const done = view({ state: 'done', results: ['/out/a.mp4'] });
    tell(done);
    tell(done);
    assert.deepEqual(revealed, ['/out/a.mp4']);
    assert.deepEqual(copied, [['/out/a.mp4']]);
    assert.deepEqual(trayed, []);
  });

  test('is not done for a run another face started', () => {
    const { tell, revealed, copied } = setup();
    tell(view({ state: 'done', results: ['/out/a.mp4'] }));
    assert.deepEqual(revealed, []);
    assert.deepEqual(copied, []);
  });

  test('is done when the end is told before the start is answered', () => {
    const acted: RecipeRunView[] = [];
    const ends = new RunEnds((one) => acted.push(one));
    ends.told(view({ state: 'done', results: ['/out/a.mp4'] }));
    assert.equal(acted.length, 0);
    ends.started(runId);
    assert.equal(acted.length, 1);
    ends.started(runId);
    assert.equal(acted.length, 1);
  });

  test('nothing is done for a run that saved nothing, or was cancelled', () => {
    const acted: RecipeRunView[] = [];
    const ends = new RunEnds((one) => acted.push(one));
    ends.started(runId);
    ends.told(view({ state: 'cancelled' }));
    assert.equal(acted.length, 0);
    ends.started(runId);
    ends.told(view({ state: 'cancelled', results: ['/out/a.mp4'] }));
    assert.equal(acted.length, 0);
  });
});

describe('what the page sends', () => {
  test('a folder token keeps its place as it is held again', () => {
    let made = 0;
    const folders = new PageFolders(() => `t${(made += 1)}`);
    const first = folders.tokenOf(1, '/a');
    for (let at = 0; at < 100; at += 1) folders.tokenOf(1, `/f${at}`);
    assert.equal(folders.folderOf(1, first), null);
    const kept = folders.tokenOf(1, '/b');
    for (let at = 0; at < 100; at += 1) {
      folders.tokenOf(1, `/g${at}`);
      folders.tokenOf(1, '/b');
    }
    assert.equal(folders.folderOf(1, kept), '/b');
    assert.equal(folders.folderOf(2, kept), null);
    assert.equal(folders.folderOf(1, '__proto__'), null);
    folders.forget(1);
    assert.equal(folders.folderOf(1, kept), null);
  });

  test('a recipe too large, or of the wrong shape, is refused', () => {
    const none = () => null;
    assert.throws(() => recipeFromPage('x', none), /Invalid request/);
    assert.throws(
      () => recipeFromPage({ name: 'x'.repeat(70_000) }, none),
      /too large/,
    );
    assert.deepEqual(recipeFromPage({ end: { save: 'beside' } }, none), {
      end: { save: 'beside' },
    });
  });

  test('values asked for are of the right shape, or refused', () => {
    assert.deepEqual(askedParams(undefined), []);
    assert.deepEqual(askedParams([null, { a: 1 }]), [null, { a: 1 }]);
    for (const bad of [
      'x',
      [1],
      [[]],
      Array.from({ length: 13 }, () => null),
    ]) {
      assert.throws(() => askedParams(bad), /Invalid request/);
    }
    assert.throws(() => runFiles(Array.from({ length: 501 }, () => '/a')));
  });

  test('a run’s failures are named, not placed', () => {
    const shown = runForPage(
      view({ failed: [{ file: '/Users/sam/a.mov', step: 1, error: 'x' }] }),
    );
    assert.deepEqual(shown.failed, [{ file: 'a.mov', step: 1, error: 'x' }]);
  });

  test('what a run’s step is doing reaches the page, and is left out when it has no words', () => {
    const doing = 'Getting text recognition ready…';
    assert.equal(runForPage(view({ doing })).doing, doing);
    assert.ok(!('doing' in runForPage(view())));
  });
});

describe('where a recipe’s run would save, asked before it', () => {
  test('the core is asked with the files as a run names them', async () => {
    const { invoke, asked } = setup();
    const answer = await invoke(RECIPES_IPC.saveTargets, page, id, [
      '/Users/sam/Movies/a.mov',
      { token: 'tok' },
    ]);
    assert.ok(answer.ok, JSON.stringify(answer));
    // The core is asked where the run saves first; then, as a capture goes
    // to the save folder, where that is and which folder is in use.
    assert.deepEqual(
      asked.slice(1).map(({ name }) => name),
      ['settings.get', 'folder.state'],
    );
    assert.deepEqual(asked[0], {
      name: 'recipes.saveTargets',
      params: {
        id,
        files: [{ picked: '/Users/sam/Movies/a.mov' }, { token: 'tok' }],
      },
    });
    // Where each goes and why, never the file it was asked of.
    assert.deepEqual(answer.value, {
      items: [
        { to: 'recipe-folder' },
        { to: 'download-folder', why: 'capture' },
      ],
      summary: 'mixed',
    });
    assert.doesNotMatch(JSON.stringify(answer.value), /\/Users\//);
  });

  test('a bad id, or no files, is refused before the core is asked', async () => {
    const { invoke, asked } = setup();
    for (const args of [
      ['../x', ['/a.mov']],
      [id, []],
      [id, 'a.mov'],
      [id, [{ token: 5 }]],
    ]) {
      const answer = await invoke(RECIPES_IPC.saveTargets, page, ...args);
      assert.equal(answer.ok, false, JSON.stringify(args));
    }
    assert.deepEqual(asked, []);
  });
});
