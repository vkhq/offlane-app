// Settings › Connected Apps: what main lets a page ask of the core's grants
// (folders only by the tokens it gave that page, tools only those an AI app
// may run, what a grant may do decided here and never by the page), what a
// key is copied as, and what the page shows and gives to copy.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import { catalog, groups } from 'offlane-core/shared';
import { exposureOf, toolExposure } from 'offlane-core/shared/core/exposure';
import { isKeyShaped } from 'offlane-core/shared/core/grants';
import { grantableScopes } from 'offlane-core/shared/core/scopes';
import {
  ACTIVITY_SHOWN,
  activityOf,
  bridgeProgram,
  concealedItems,
  copyConcealed,
  draftFrom,
  FolderPicks,
  folderLabel,
  MOST_COPIED,
  MOST_PICKS,
  registerConnectedAppsIpc,
  scopesFor,
} from '../../main/connectedApps';
import type { MethodTable } from '../../main/ipc/adapter';
import {
  type AppKey,
  CONNECTED_APPS_IPC,
  type ConnectedApp,
} from '../../shared/connectedApps';
import {
  activityWords,
  filesWords,
  lastUsedWords,
  listWords,
  neverOffered,
  shownApps,
  tickedTools,
  toolChoices,
  whenWords,
} from '../../renderer/settings/connectedApps/choices';
import {
  codeSetup,
  desktopSetup,
  shellWord,
} from '../../renderer/settings/connectedApps/setup';
import { builtCore, fakeElectron, oneTool } from './builtCore';

const home = '/Users/someone';
const key = `olk_${'A'.repeat(43)}`;

describe('folders a page picked', () => {
  test('a token names its folder for the page it was given to', () => {
    const picks = new FolderPicks();
    const token = picks.add(1, `${home}/Movies`);
    assert.match(token, /^[0-9a-f]{32}$/);
    assert.equal(picks.folderOf(1, token), `${home}/Movies`);
  });

  test('another page’s token, a made-up one or a path names nothing', () => {
    const picks = new FolderPicks();
    const token = picks.add(1, `${home}/Movies`);
    assert.equal(picks.folderOf(2, token), null);
    for (const forged of [
      '0'.repeat(32),
      `${home}/Movies`,
      '__proto__',
      'constructor',
      '',
      42,
      null,
      undefined,
      { token },
      [token],
    ]) {
      assert.equal(picks.folderOf(1, forged), null, String(forged));
    }
  });

  test('a page holds only so many; the oldest go first', () => {
    const picks = new FolderPicks();
    const first = picks.add(1, '/a/0');
    const rest = Array.from({ length: MOST_PICKS }, (_, i) =>
      picks.add(1, `/a/${i + 1}`),
    );
    assert.equal(picks.sizeOf(1), MOST_PICKS);
    assert.equal(picks.folderOf(1, first), null);
    assert.equal(picks.folderOf(1, rest[rest.length - 1]), `/a/${MOST_PICKS}`);
  });

  test('a page that goes lets go of what it picked', () => {
    const picks = new FolderPicks();
    const token = picks.add(1, '/a');
    picks.forget(1);
    assert.equal(picks.folderOf(1, token), null);
    assert.equal(picks.sizeOf(1), 0);
  });
});

describe('a folder as the person reads it', () => {
  test('under the home folder, from ~', () => {
    assert.equal(folderLabel(`${home}/Movies`, home), '~/Movies');
    assert.equal(folderLabel(`${home}/Movies`, `${home}/`), '~/Movies');
    assert.equal(folderLabel(home, home), '~');
  });

  test('anywhere else, as it is', () => {
    assert.equal(
      folderLabel('/Volumes/Disk/Films', home),
      '/Volumes/Disk/Films',
    );
    assert.equal(folderLabel(`${home}2/Movies`, home), `${home}2/Movies`);
    assert.equal(folderLabel('/x', '/'), '/x');
  });
});

describe('what a new app may do', () => {
  const picks = new FolderPicks();
  const movies = picks.add(1, `${home}/Movies`);
  const folderOf = (token: unknown) => picks.folderOf(1, token);
  const asked = {
    name: 'Claude Desktop',
    tools: ['compress-video', 'transcribe'],
    folders: [movies],
    outputs: 'subfolder',
  };

  test('its tools and its picked folders, with the default access', () => {
    assert.deepEqual(draftFrom(asked, folderOf), {
      name: 'Claude Desktop',
      scopes: ['catalog.read', 'tools.run', 'jobs.own', 'files.granted'],
      tools: ['compress-video', 'transcribe'],
      folders: [`${home}/Movies`],
      outputs: 'subfolder',
    });
  });

  test('a tool that fetches from the internet brings downloads with it', () => {
    const draft = draftFrom({ ...asked, tools: ['download-video'] }, folderOf);
    assert.ok((draft.scopes as string[]).includes('downloads'));
    assert.ok(
      !(scopesFor(['compress-video']) as string[]).includes('downloads'),
    );
  });

  test('the access it gets is only ever access an AI app may hold', () => {
    const every = Object.keys(toolExposure);
    for (const scope of scopesFor(every)) {
      assert.ok(grantableScopes.includes(scope), scope);
    }
  });

  test('a tool no AI app may run is refused', () => {
    for (const tool of [
      'record-audio',
      'add-password',
      'remove-password',
      'no-such-tool',
      'constructor',
      '__proto__',
    ]) {
      assert.throws(
        () => draftFrom({ ...asked, tools: [tool] }, folderOf),
        /can’t be given that tool/,
        tool,
      );
    }
  });

  test('a folder named by a path, or by another page’s token, is refused', () => {
    const other = new FolderPicks();
    const theirs = other.add(2, '/etc');
    for (const folders of [
      [`${home}/.ssh`],
      ['/'],
      [theirs],
      ['0'.repeat(32)],
      [movies, `${home}/Library`],
    ]) {
      assert.throws(
        () => draftFrom({ ...asked, folders }, folderOf),
        /Choose that folder again/,
      );
    }
  });

  test('the page can’t give access, a hash or anything else of its own', () => {
    for (const extra of [
      { scopes: ['grants.manage'] },
      { scopes: ['launcher'] },
      { keyHash: 'x' },
      { expiresAt: null },
      { id: 'grt_0000000000000000' },
    ]) {
      assert.throws(
        () => draftFrom({ ...asked, ...extra }, folderOf),
        /Invalid request/,
      );
    }
  });

  test('anything not shaped as Settings sends it is refused', () => {
    for (const raw of [
      null,
      'Claude',
      [asked],
      new Map(),
      { ...asked, tools: 'compress-video' },
      { ...asked, tools: [1] },
      { ...asked, tools: Array(201).fill('compress-video') },
      { ...asked, folders: movies },
      { ...asked, folders: Array(MOST_PICKS + 1).fill(movies) },
    ]) {
      assert.throws(() => draftFrom(raw, folderOf), /Invalid request/);
    }
  });

  test('a folder picked twice is given once', () => {
    const draft = draftFrom({ ...asked, folders: [movies, movies] }, folderOf);
    assert.deepEqual(draft.folders, [`${home}/Movies`]);
  });
});

describe('what AI apps did', () => {
  const entry = (at: number) => ({
    at,
    grant: 'grt_0123456789abcdef',
    method: 'tools.run',
    tool: 'compress-video',
    inputs: [`${home}/Movies/Holiday.mov`, '/Volumes/Disk/b.mov'],
    moreInputs: 2,
    outcome: 'done' as const,
  });

  test('names files, never gives their paths', () => {
    const [shown] = activityOf({ entries: [entry(1)] });
    assert.deepEqual(shown, {
      at: 1,
      app: 'grt_0123456789abcdef',
      method: 'tools.run',
      tool: 'compress-video',
      files: ['Holiday.mov', 'b.mov'],
      moreFiles: 2,
      outcome: 'done',
    });
    assert.ok(!JSON.stringify(shown).includes('/'));
  });

  test('only the newest are listed', () => {
    const entries = Array.from({ length: 200 }, (_, i) => entry(200 - i));
    const shown = activityOf({ entries });
    assert.equal(shown.length, ACTIVITY_SHOWN);
    assert.equal(shown[0].at, 200);
  });
});

describe('the program AI apps start', () => {
  const exists = (file: string) => file === '/App/Resources/offlane-mcp';

  test('beside a packaged app’s resources, when it is there', () => {
    assert.equal(
      bridgeProgram({
        packaged: true,
        resourcesPath: '/App/Resources',
        exists,
      }),
      '/App/Resources/offlane-mcp',
    );
    assert.equal(
      bridgeProgram({ packaged: true, resourcesPath: '/Other', exists }),
      null,
    );
  });

  test('none in a development build', () => {
    assert.equal(
      bridgeProgram({
        packaged: false,
        resourcesPath: '/App/Resources',
        exists,
      }),
      null,
    );
  });
});

describe('copying a key', () => {
  test('is marked so clipboard histories don’t keep it', async () => {
    const written: unknown[] = [];
    await copyConcealed(
      {
        writeItems: (items) => {
          written.push(items);
          return 1;
        },
        writeText: async () => assert.fail('copied as plain text'),
      },
      key,
    );
    assert.deepEqual(written, [concealedItems(key)]);
    const [[text, mark]] = concealedItems(key);
    assert.deepEqual(text, ['public.utf8-plain-text', Buffer.from(key)]);
    assert.equal(mark[0], 'org.nspasteboard.ConcealedType');
  });

  test('is plain text where it can’t be marked', async () => {
    const texts: string[] = [];
    const writeText = async (text: string) => void texts.push(text);
    await copyConcealed({ writeItems: null, writeText }, key);
    await copyConcealed({ writeItems: () => null, writeText }, key);
    assert.deepEqual(texts, [key, key]);
  });

  test('only text, and not too much of it', async () => {
    const clipboard = {
      writeItems: () => assert.fail('written'),
      writeText: async () => assert.fail('written'),
    };
    for (const text of [42, null, { key }, 'x'.repeat(MOST_COPIED + 1)]) {
      await assert.rejects(copyConcealed(clipboard, text), /Invalid request/);
    }
  });
});

describe('the channels', () => {
  type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  const origin = 'app://bundle/main_window';

  function setup(registry: MethodTable, homeDir = home) {
    const handlers = new Map<string, Handler>();
    let nextFolder: string | null = null;
    const copied: string[] = [];
    const ipc = registerConnectedAppsIpc({
      ipcMain: {
        handle: (channel: string, handler: Handler) => {
          handlers.set(channel, handler);
        },
      } as never,
      appOrigin: origin,
      registry,
      home: homeDir,
      chooseFolder: async () => nextFolder,
      program: () => '/App/Resources/offlane-mcp',
      clipboard: {
        writeItems: null,
        writeText: async (text) => void copied.push(text),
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
      ) as Promise<{
        ok: boolean;
        value?: unknown;
        error?: { message: string };
      }>;
    return {
      ipc,
      invoke,
      copied,
      handlers,
      pick: (folder: string | null) => {
        nextFolder = folder;
      },
    };
  }

  /** A table that keeps what it was asked and answers a made grant. */
  function fakeRegistry() {
    const asked: { name: string; params: unknown }[] = [];
    const grant = {
      id: 'grt_0123456789abcdef',
      name: 'Claude Desktop',
      createdAt: 1,
      lastUsedAt: null,
      keyHint: 'AAAA',
      scopes: ['catalog.read'],
      tools: [],
      folders: [`${home}/Movies`],
      outputs: 'subfolder',
      expiresAt: null,
      revokedAt: null,
    };
    const registry: MethodTable = {
      has: () => true,
      call: async (name, _ctx, params) => {
        asked.push({ name, params });
        if (name === 'grants.create' || name === 'grants.rotate') {
          return { result: { grant, key } };
        }
        if (name === 'grants.list') return { result: [grant] };
        if (name === 'audit.list') return { result: { entries: [] } };
        return { result: grant };
      },
    };
    return { registry, asked };
  }

  test('registers every channel the page has', () => {
    const { handlers } = setup(fakeRegistry().registry);
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(CONNECTED_APPS_IPC).sort(),
    );
  });

  test('a page that isn’t the main window gets nothing', async () => {
    const { registry, asked } = fakeRegistry();
    const { invoke } = setup(registry);
    for (const channel of Object.values(CONNECTED_APPS_IPC)) {
      const answer = await invoke(channel, {
        id: 1,
        url: 'app://bundle/launcher_window/',
      });
      assert.deepEqual(answer, { ok: false, error: { message: 'Forbidden' } });
    }
    assert.deepEqual(asked, []);
  });

  test('a picked folder reaches the grant by its token, once', async () => {
    const { registry, asked } = fakeRegistry();
    const { invoke, pick } = setup(registry);
    pick(`${home}/Movies`);
    const picked = await invoke(CONNECTED_APPS_IPC.chooseFolder, { id: 7 });
    const { token, label } = picked.value as { token: string; label: string };
    assert.equal(label, '~/Movies');

    // Another page can't use it.
    const stolen = await invoke(
      CONNECTED_APPS_IPC.add,
      { id: 8 },
      {
        name: 'Claude Desktop',
        tools: [],
        folders: [token],
        outputs: 'subfolder',
      },
    );
    assert.equal(stolen.ok, false);
    assert.equal(asked.length, 0);

    const made = await invoke(
      CONNECTED_APPS_IPC.add,
      { id: 7 },
      {
        name: 'Claude Desktop',
        tools: ['transcribe'],
        folders: [token],
        outputs: 'subfolder',
      },
    );
    assert.equal(made.ok, true);
    const { app, key: given, program } = made.value as AppKey;
    assert.equal(given, key);
    assert.equal(program, '/App/Resources/offlane-mcp');
    assert.deepEqual(app.folders, ['~/Movies']);
    assert.deepEqual(asked, [
      {
        name: 'grants.create',
        params: {
          name: 'Claude Desktop',
          scopes: ['catalog.read', 'tools.run', 'jobs.own', 'files.granted'],
          tools: ['transcribe'],
          folders: [`${home}/Movies`],
          outputs: 'subfolder',
        },
      },
    ]);

    // The token was spent.
    const again = await invoke(
      CONNECTED_APPS_IPC.add,
      { id: 7 },
      {
        name: 'Other',
        tools: [],
        folders: [token],
        outputs: 'subfolder',
      },
    );
    assert.equal(again.ok, false);
  });

  test('nothing picked gives nothing to name', async () => {
    const { invoke, pick } = setup(fakeRegistry().registry);
    pick(null);
    const answer = await invoke(CONNECTED_APPS_IPC.chooseFolder, { id: 1 });
    assert.deepEqual(answer, { ok: true, value: null });
  });

  test('a page that goes loses its picks', async () => {
    const { registry } = fakeRegistry();
    const { invoke, pick, ipc } = setup(registry);
    pick(`${home}/Movies`);
    const picked = await invoke(CONNECTED_APPS_IPC.chooseFolder, { id: 3 });
    ipc.forgetPage(3);
    const made = await invoke(
      CONNECTED_APPS_IPC.add,
      { id: 3 },
      {
        name: 'A',
        tools: [],
        folders: [(picked.value as { token: string }).token],
        outputs: 'subfolder',
      },
    );
    assert.equal(made.ok, false);
  });

  test('revoke and a new key name the app by its id alone', async () => {
    const { registry, asked } = fakeRegistry();
    const { invoke } = setup(registry);
    await invoke(CONNECTED_APPS_IPC.revoke, { id: 1 }, 'grt_0123456789abcdef');
    await invoke(CONNECTED_APPS_IPC.rotate, { id: 1 }, 'grt_0123456789abcdef');
    assert.deepEqual(asked, [
      { name: 'grants.revoke', params: { id: 'grt_0123456789abcdef' } },
      { name: 'grants.rotate', params: { id: 'grt_0123456789abcdef' } },
    ]);
  });

  test('copies through main', async () => {
    const { invoke, copied } = setup(fakeRegistry().registry);
    const answer = await invoke(CONNECTED_APPS_IPC.copy, { id: 1 }, key);
    assert.equal(answer.ok, true);
    assert.deepEqual(copied, [key]);
  });

  test('against the core the app ships: add, list, new key, revoke', async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'offlane-')));
    const homeDir = path.join(root, 'home');
    const core = builtCore().composeCore({
      dataRoot: path.join(root, 'data'),
      isPackaged: false,
      target: 'mac-arm64',
      electron: fakeElectron(homeDir),
      tools: oneTool(),
      launcher: false,
      pageOpen: () => true,
      tempDir: path.join(root, 'temp'),
      feed: null,
      env: {},
    });
    try {
      const { invoke, pick } = setup(core.registry, homeDir);
      pick(path.join(homeDir, 'Movies'));
      const picked = await invoke(CONNECTED_APPS_IPC.chooseFolder, { id: 1 });
      const { token } = picked.value as { token: string };

      const made = await invoke(
        CONNECTED_APPS_IPC.add,
        { id: 1 },
        {
          name: 'Claude Code',
          tools: [],
          folders: [token],
          outputs: 'beside',
        },
      );
      assert.equal(made.ok, true, JSON.stringify(made.error));
      const first = made.value as AppKey;
      assert.ok(isKeyShaped(first.key));
      assert.equal(first.app.keyHint, first.key.slice(-4));
      assert.deepEqual(first.app.folders, ['~/Movies']);
      assert.equal(first.app.outputs, 'beside');
      assert.equal(first.app.downloads, false);

      // The list never carries a key or its hash.
      const listed = await invoke(CONNECTED_APPS_IPC.list, { id: 1 });
      const apps = listed.value as ConnectedApp[];
      assert.equal(apps.length, 1);
      assert.ok(!JSON.stringify(apps).includes(first.key));
      assert.ok(!JSON.stringify(apps).includes('keyHash'));

      // A second app may not take the same name.
      pick(path.join(homeDir, 'Movies'));
      const again = await invoke(CONNECTED_APPS_IPC.chooseFolder, { id: 1 });
      const twin = await invoke(
        CONNECTED_APPS_IPC.add,
        { id: 1 },
        {
          name: 'claude code',
          tools: [],
          folders: [(again.value as { token: string }).token],
          outputs: 'subfolder',
        },
      );
      assert.equal(twin.ok, false);
      assert.match(twin.error!.message, /already has that name/);

      const rotated = await invoke(
        CONNECTED_APPS_IPC.rotate,
        { id: 1 },
        first.app.id,
      );
      const second = rotated.value as AppKey;
      assert.ok(isKeyShaped(second.key));
      assert.notEqual(second.key, first.key);

      const revoked = await invoke(
        CONNECTED_APPS_IPC.revoke,
        { id: 1 },
        first.app.id,
      );
      assert.equal(revoked.ok, true);
      const after = (await invoke(CONNECTED_APPS_IPC.list, { id: 1 }))
        .value as ConnectedApp[];
      assert.notEqual(after[0].revokedAt, null);
      assert.deepEqual(shownApps(after), []);

      // A revoked app can't be given a new key, and a made-up id is refused.
      const late = await invoke(
        CONNECTED_APPS_IPC.rotate,
        { id: 1 },
        first.app.id,
      );
      assert.equal(late.ok, false);
      const bogus = await invoke(CONNECTED_APPS_IPC.revoke, { id: 1 }, '../x');
      assert.equal(bogus.ok, false);

      const activity = await invoke(CONNECTED_APPS_IPC.activity, { id: 1 });
      assert.deepEqual(activity, { ok: true, value: [] });
    } finally {
      await core.shutdown();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the tools offered for a new app', () => {
  const choices = toolChoices(catalog, groups);
  const offered = choices.flatMap((group) => group.tools);

  test('every tool is either offered or said never to be', () => {
    const never = neverOffered(catalog);
    assert.equal(offered.length + never.length, catalog.length);
    for (const name of ['Record Audio', 'Add Password', 'Remove Password']) {
      assert.ok(never.includes(name), name);
      assert.ok(!offered.some((tool) => tool.name === name), name);
    }
  });

  test('only those that read files and save new ones start ticked', () => {
    for (const tool of offered) {
      assert.equal(tool.ticked, exposureOf(tool.id).exposure === 'on', tool.id);
    }
    for (const id of ['batch-rename', 'download-video', 'sign-pdf']) {
      assert.ok(!tickedTools(choices).includes(id), id);
    }
    assert.ok(tickedTools(choices).includes('transcribe'));
  });

  test('each says in one line what it allows', () => {
    for (const tool of offered) {
      assert.ok(tool.line.length > 0, tool.id);
      assert.ok(!tool.line.includes('\n'), tool.id);
    }
    const sign = offered.find((tool) => tool.id === 'sign-pdf');
    assert.match(sign!.line, /Never with your saved signatures/);
  });

  test('groups keep the app’s order, tools in alphabetical order', () => {
    const order = groups.map((group) => group.id);
    const shown = choices.map((group) => group.id);
    assert.deepEqual(
      shown,
      order.filter((id) => shown.includes(id)),
    );
    for (const group of choices) {
      const names = group.tools.map((tool) => tool.name);
      assert.deepEqual(
        names,
        [...names].sort((a, b) => a.localeCompare(b)),
      );
    }
  });
});

describe('what Settings says', () => {
  const now = new Date(2026, 11, 4, 15, 0).getTime();

  test('when, today, yesterday or on a date', () => {
    const today = new Date(2026, 11, 4, 10, 42).getTime();
    const yesterday = new Date(2026, 11, 3, 10, 42).getTime();
    const before = new Date(2026, 10, 20, 10, 42).getTime();
    const lastYear = new Date(2025, 10, 20, 10, 42).getTime();
    assert.equal(whenWords(today, now, 'en-GB'), '10:42');
    assert.equal(whenWords(yesterday, now, 'en-GB'), 'Yesterday, 10:42');
    assert.equal(whenWords(before, now, 'en-GB'), '20 Nov, 10:42');
    assert.equal(whenWords(lastYear, now, 'en-GB'), '20 Nov 2025, 10:42');
  });

  test('when an app was last used', () => {
    assert.equal(lastUsedWords({ lastUsedAt: null }, now), 'Not used yet');
    assert.equal(
      lastUsedWords({ lastUsedAt: now }, now, 'en-GB'),
      'Last used 15:00',
    );
  });

  test('what an AI app did', () => {
    const name = (id: string) =>
      id === 'transcribe' ? 'Transcribe' : undefined;
    assert.equal(
      activityWords({ method: 'tools.run', tool: 'transcribe' }, name),
      'Ran Transcribe',
    );
    assert.equal(
      activityWords({ method: 'tools.run', tool: null }, name),
      'Ran a tool',
    );
    assert.equal(
      activityWords({ method: 'jobs.cancel', tool: null }, name),
      'Stopped a job',
    );
    assert.equal(
      activityWords({ method: 'dl.enqueue', tool: null }, name),
      'Downloaded a link',
    );
  });

  test('lists of words and files', () => {
    assert.equal(listWords([]), '');
    assert.equal(listWords(['a']), 'a');
    assert.equal(listWords(['a', 'b', 'c']), 'a, b and c');
    assert.equal(filesWords({ files: ['a.mov'], moreFiles: 0 }), 'a.mov');
    assert.equal(
      filesWords({ files: ['a.mov', 'b.mov'], moreFiles: 3 }),
      'a.mov, b.mov and 3 more',
    );
  });
});

describe('the setup to copy', () => {
  const program = '/Applications/Offlane.app/Contents/Resources/offlane-mcp';

  test('for an app with a file of servers, the key and program in full', () => {
    const setup = JSON.parse(desktopSetup(program, key));
    assert.deepEqual(setup, {
      mcpServers: {
        offlane: { command: program, env: { OFFLANE_KEY: key } },
      },
    });
  });

  test('for one run from the Terminal, as one command', () => {
    assert.equal(
      codeSetup(program, key),
      `claude mcp add offlane --env OFFLANE_KEY=${key} -- ${program}`,
    );
  });

  test('a program in a folder with spaces or quotes is quoted', () => {
    const odd =
      "/Users/someone/My Apps/O'Lane.app/Contents/Resources/offlane-mcp";
    const command = codeSetup(odd, key);
    assert.ok(
      command.endsWith(
        ` -- '/Users/someone/My Apps/O'\\''Lane.app/Contents/Resources/offlane-mcp'`,
      ),
      command,
    );
    assert.equal(shellWord('plain'), 'plain');
    assert.equal(shellWord('a b'), "'a b'");
    assert.equal(shellWord('$(rm -rf ~)'), "'$(rm -rf ~)'");
    assert.equal(shellWord(''), "''");
  });
});
