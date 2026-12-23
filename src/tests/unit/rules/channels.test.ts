// Folder rules, as main lets the main window's page reach them: a rule's
// folders are named to the page by tokens it was given, never by path, and
// a token another page was given names nothing; what a rule did reaches the
// page by name only; and only the main window is answered.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type {
  FolderRule,
  RuleAction,
  RulesList,
} from 'offlane-core/shared/rules/types';
import { ipcAdapter, type MethodTable } from '../../../main/ipc/adapter';
import { registerRulesIpc } from '../../../main/rules';
import { RULES_IPC } from '../../../shared/rules/ipc';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
type Answer = { ok: boolean; value?: unknown; error?: { message: string } };

const origin = 'app://bundle/main_window';
const home = '/Users/sam';
const id = '0123456789abcdef0123456789abcdef';

const rule: FolderRule = {
  v: 1,
  id,
  on: true,
  folder: `${home}/Downloads`,
  match: { kinds: ['video'] },
  recipeId: id,
  original: { moveTo: `${home}/Movies/Done` },
};

const action: RuleAction = {
  id,
  ruleId: id,
  at: 1,
  file: `${home}/Downloads/Clip.mov`,
  outcome: 'done',
  results: [`${home}/Downloads/Clip-small.mp4`],
  original: 'moved',
  movedTo: `${home}/Movies/Done/Clip.mov`,
};

function setup() {
  const handlers = new Map<string, Handler>();
  const asked: { name: string; params: unknown }[] = [];
  let folder: string | null = null;
  let tokens = 0;
  const list: RulesList = {
    paused: false,
    rules: [{ rule, state: 'watching', pending: 0, running: 0 }],
  };
  const answers: Record<string, unknown> = {
    'rules.list': list,
    'rules.save': { ok: true, rule },
    'rules.remove': {},
    'rules.pause': {},
    'rules.dryRun': {
      ok: true,
      files: [{ name: 'Clip.mov', will: 'run' }],
      more: 0,
    },
    'rules.runHere': { started: 1 },
    'rules.log': { actions: [action], more: false },
    'rules.undo': {
      moved: 1,
      left: 2,
      theirs: 1,
      restored: true,
      inTrash: false,
    },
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
  const ipc = registerRulesIpc({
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
    chooseFolder: (one: string | null) => {
      folder = one;
    },
  };
}

const page = { id: 7 };
const other = { id: 8 };

describe('the folder rules’ channels', () => {
  test('registers every channel the page sends', () => {
    const { handlers } = setup();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(RULES_IPC)
        .filter((channel) => channel !== RULES_IPC.changed)
        .sort(),
    );
  });

  test('a page that isn’t the main window gets nothing', async () => {
    const { invoke, asked } = setup();
    const launcher = { id: 1, url: 'app://bundle/launcher_window/index.html' };
    for (const channel of [
      RULES_IPC.list,
      RULES_IPC.remove,
      RULES_IPC.pause,
      RULES_IPC.log,
      RULES_IPC.chooseFolder,
    ]) {
      const answer = await invoke(channel, launcher, id);
      assert.equal(answer.ok, false);
    }
    assert.deepEqual(asked, []);
  });

  test('a rule’s folders reach the page as tokens and words', async () => {
    const { invoke } = setup();
    const got = await invoke(RULES_IPC.list, page);
    assert.ok(got.ok);
    assert.doesNotMatch(JSON.stringify(got.value), /\/Users\/sam/);
    const [view] = (got.value as { rules: { rule: unknown }[] }).rules;
    assert.deepEqual(view.rule, {
      ...rule,
      folder: { folder: 'token-1', label: '~/Downloads' },
      original: { moveTo: { folder: 'token-2', label: '~/Movies/Done' } },
    });
  });

  test('tokens are swapped for folders before the core sees the rule', async () => {
    const { invoke, asked } = setup();
    const got = await invoke(RULES_IPC.list, page);
    const [{ rule: held }] = (got.value as { rules: { rule: unknown }[] })
      .rules;
    for (const channel of [RULES_IPC.save, RULES_IPC.dryRun]) {
      const answer = await invoke(channel, page, held);
      assert.ok(answer.ok);
      assert.doesNotMatch(JSON.stringify(answer.value), /\/Users\/sam/);
    }
    assert.deepEqual(
      asked.filter(({ name }) => name !== 'rules.list'),
      [
        { name: 'rules.save', params: { rule } },
        { name: 'rules.dryRun', params: { rule } },
      ],
    );
  });

  test('a token another page was given, or a path, names no folder', async () => {
    const { invoke, asked } = setup();
    const got = await invoke(RULES_IPC.list, page);
    const [{ rule: held }] = (got.value as { rules: { rule: unknown }[] })
      .rules;
    const stolen = await invoke(RULES_IPC.save, other, held);
    assert.equal(stolen.ok, false);
    assert.equal(stolen.error?.message, 'Choose the folder to watch again');
    const pathed = await invoke(RULES_IPC.dryRun, page, {
      ...rule,
      folder: { folder: '/etc', label: 'etc' },
    });
    assert.equal(pathed.ok, false);
    assert.deepEqual(
      asked.map(({ name }) => name),
      ['rules.list'],
    );
  });

  test('a page let go of names no folder again', async () => {
    const { invoke, ipc } = setup();
    const got = await invoke(RULES_IPC.list, page);
    const [{ rule: held }] = (got.value as { rules: { rule: unknown }[] })
      .rules;
    ipc.forgetPage(page.id);
    const answer = await invoke(RULES_IPC.save, page, held);
    assert.equal(answer.ok, false);
  });

  test('a folder is chosen in the dialog alone', async () => {
    const { invoke, chooseFolder } = setup();
    chooseFolder(null);
    assert.deepEqual(await invoke(RULES_IPC.chooseFolder, page, '/etc'), {
      ok: true,
      value: null,
    });
    chooseFolder(`${home}/Desktop`);
    const answer = await invoke(RULES_IPC.chooseFolder, page);
    assert.deepEqual(answer.value, { folder: 'token-1', label: '~/Desktop' });
  });

  test('what a rule did reaches the page by name only', async () => {
    const { invoke, asked } = setup();
    const answer = await invoke(RULES_IPC.log, page, id);
    assert.ok(answer.ok);
    assert.doesNotMatch(JSON.stringify(answer.value), /\/Users/);
    const {
      actions: [one],
    } = answer.value as {
      actions: { file: string; results: string[]; movedTo: string }[];
    };
    assert.equal(one.file, 'Clip.mov');
    assert.deepEqual(one.results, ['Clip-small.mp4']);
    assert.equal(one.movedTo, '~/Movies/Done');
    assert.deepEqual(asked[0].params, { before: id, limit: 50 });
  });

  test('Undo’s answer says how many files left are another run’s', async () => {
    const { invoke } = setup();
    const answer = await invoke(RULES_IPC.undo, page, id);
    assert.deepEqual(answer.value, {
      moved: 1,
      left: 2,
      theirs: 1,
      restored: true,
      inTrash: false,
    });
  });

  test('ids, pauses and names are checked before the core is asked', async () => {
    const { invoke, asked } = setup();
    assert.equal((await invoke(RULES_IPC.remove, page, '../x')).ok, false);
    assert.equal((await invoke(RULES_IPC.pause, page, 'yes')).ok, false);
    assert.equal((await invoke(RULES_IPC.undo, page, 5)).ok, false);
    assert.equal(
      (await invoke(RULES_IPC.runHere, page, id, ['/etc/passwd'])).ok,
      false,
    );
    assert.deepEqual(asked, []);
    assert.ok((await invoke(RULES_IPC.remove, page, id)).ok);
    assert.ok((await invoke(RULES_IPC.pause, page, true)).ok);
    assert.ok((await invoke(RULES_IPC.runHere, page, id, ['Clip.mov'])).ok);
    assert.ok((await invoke(RULES_IPC.undo, page, id)).ok);
    assert.deepEqual(asked, [
      { name: 'rules.remove', params: { id } },
      { name: 'rules.pause', params: { paused: true } },
      { name: 'rules.runHere', params: { id, names: ['Clip.mov'] } },
      { name: 'rules.undo', params: { action: id } },
    ]);
  });
});
