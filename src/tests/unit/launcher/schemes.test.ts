// The colour schemes in main, over the core the app is built with: main's
// one way to them, what each page may ask, a scheme arriving by link, and
// the schemes the app once kept itself, moved into the core.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import type { Core } from 'offlane-core/dist/core.js';
import {
  type SchemeBody,
  schemeFileText,
  schemeFromLink,
  schemeLink,
  withAlpha,
} from 'offlane-core/shared/launcher/scheme';
import {
  BUILT_IN_SCHEMES,
  DEFAULT_SCHEME_ID,
} from 'offlane-core/shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  type SchemeState,
  schemesView,
  type SchemesView,
} from 'offlane-core/shared/launcher/schemeList';
import { callForPage } from '../../../main/ipc/adapter';
import {
  forgetOldSchemes,
  readOldSchemes,
  readTextUpTo,
  Schemes,
  SCHEMES_FILE,
} from '../../../main/launcher/schemes';
import {
  addSchemeFromLink,
  registerSchemesIpc,
} from '../../../main/launcher/screen/schemesIpc';
import { LIGHT_DESK_TINT } from '../../../shared/launcher/darkGlass';
import { FIRST_VIEW, SCHEMES_IPC } from '../../../shared/launcher/schemeList';
import { builtCore, fakeElectron, oneTool } from '../builtCore';

// macOS reaches its temporary folder through a link.
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'schemes-')));
const cores: Core[] = [];
after(async () => {
  for (const core of cores) await core.shutdown();
  rmSync(dir, { recursive: true, force: true });
});
/** A new, empty folder of a test's own. */
const folder = () => mkdtempSync(path.join(dir, 'case-'));

const [own, midnight] = BUILT_IN_SCHEMES;
const mine = (name = 'Mine'): SchemeBody => ({
  name,
  light: midnight.light,
  dark: midnight.dark,
});
const dim = (): SchemeBody => ({
  ...mine(),
  dark: { ...midnight.dark, ink: '#444444' },
});

/** The person's own schemes in a list, by name. */
const names = (view: SchemesView) =>
  view.schemes.filter((one) => !one.builtIn).map((one) => one.name);

/**
 * A core of its own, composed as main composes it, and main's way to it:
 * one that can be made to be away, or to refuse what `refuse` picks.
 */
function freshCore() {
  const root = folder();
  const core = builtCore().composeCore({
    dataRoot: path.join(root, 'data'),
    isPackaged: false,
    target: 'mac-arm64',
    electron: fakeElectron(path.join(root, 'home')),
    tools: oneTool(),
    launcher: true,
    pageOpen: () => true,
    tempDir: path.join(root, 'temp'),
    feed: null,
    env: {},
  });
  cores.push(core);
  const direct = (method: string, params?: unknown) =>
    callForPage<unknown>(core.registry, { id: 0 }, method, params);
  const reach = {
    away: false,
    refuse: null as ((method: string, params: unknown) => boolean) | null,
    /** What the core answers instead, for each call while set. */
    answer: undefined as unknown,
    calls: [] as string[],
  };
  const call = async (method: string, params?: unknown) => {
    reach.calls.push(method);
    if (reach.away) throw new Error('The core isn’t reached.');
    if (reach.refuse?.(method, params)) throw new Error('Refused.');
    if (reach.answer !== undefined) return reach.answer;
    return direct(method, params);
  };
  /** The core's own list, asked as anything else would ask it. */
  const kept = async () =>
    (await direct('launcher.schemes.list')) as SchemesView;
  return { direct, reach, call, kept };
}

/** The app's old file, in a folder of its own. */
function oldFile(state?: unknown) {
  const file = path.join(folder(), SCHEMES_FILE);
  if (state !== undefined) writeFileSync(file, JSON.stringify(state));
  return {
    file,
    old: {
      read: () => readOldSchemes(file),
      forget: () => forgetOldSchemes(file),
    },
  };
}

/** Main's schemes over a core of their own, asked for once. */
async function started(
  given: {
    dark?: boolean;
    old?: { read: () => unknown; forget: () => void };
  } = {},
) {
  const fresh = freshCore();
  const system = { dark: given.dark ?? false };
  const logs: string[] = [];
  const schemes = new Schemes({
    call: fresh.call,
    systemDark: () => system.dark,
    old: given.old,
    log: (line) => void logs.push(line),
  });
  await schemes.refresh();
  return { ...fresh, schemes, system, logs };
}

describe('the file the app kept the schemes in', () => {
  test('is read as it was kept, and forgotten with what was left beside it', () => {
    const state: SchemeState = {
      chosen: 'custom-1',
      appearance: 'system',
      custom: [{ id: 'custom-1', ...mine() }],
    };
    const { file } = oldFile(state);
    writeFileSync(`${file}.new`, '{}');
    assert.deepEqual(readOldSchemes(file), state);
    forgetOldSchemes(file);
    assert.deepEqual(readdirSync(path.dirname(file)), []);
    assert.equal(readOldSchemes(file), null);
    // Forgetting what isn't there is nothing.
    forgetOldSchemes(file);
  });

  test('reads as nothing when it is damaged, too long or a link', () => {
    const { file } = oldFile();
    writeFileSync(file, '{"chosen": ');
    assert.equal(readOldSchemes(file), null);
    writeFileSync(file, `"${'x'.repeat(600 * 1024)}"`);
    assert.equal(readOldSchemes(file), null);
    const real = path.join(path.dirname(file), 'elsewhere.json');
    writeFileSync(real, JSON.stringify(DEFAULT_SCHEME_STATE));
    const link = path.join(path.dirname(file), 'link.json');
    symlinkSync(real, link);
    assert.equal(readOldSchemes(link), null);
    // Forgetting a link removes the link, never what it points to.
    forgetOldSchemes(link);
    assert.ok(!existsSync(link));
    assert.ok(existsSync(real));
  });
});

describe('a file the person chose', () => {
  test('is read only if it is a file, and small enough', () => {
    const at = folder();
    const file = path.join(at, 'scheme.json');
    writeFileSync(file, 'twelve bytes');
    assert.equal(readTextUpTo(file, 12), 'twelve bytes');
    assert.throws(() => readTextUpTo(file, 11));
    assert.throws(() => readTextUpTo(at, 1024));
    assert.throws(() => readTextUpTo(path.join(at, 'none.json'), 1024));
  });
});

describe('main’s way to the schemes', () => {
  test('is as a new install has it until the core answers, and if it can’t', async () => {
    const fresh = freshCore();
    fresh.reach.away = true;
    const logs: string[] = [];
    const schemes = new Schemes({
      call: fresh.call,
      systemDark: () => true,
      log: (line) => void logs.push(line),
    });
    assert.deepEqual(schemes.view(), FIRST_VIEW);
    await schemes.refresh();
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    assert.deepEqual(schemes.inUse(), { mode: 'dark', colours: null });
    assert.equal(logs.length, 1);
    assert.match(logs[0], /couldn’t be asked for/);
    // Reached again, it is asked afresh.
    await fresh.direct('launcher.schemes.switch', { appearance: 'light' });
    fresh.reach.away = false;
    await schemes.refresh();
    assert.equal(schemes.view().appearance, 'light');
  });

  test('each change is the core’s, then held, then told', async () => {
    const { schemes, kept } = await started();
    const told: string[] = [];
    schemes.onChange(() => told.push(schemes.view().chosen));
    const { id, view } = await schemes.add(mine());
    assert.match(id, /^custom-/);
    assert.deepEqual(names(view), ['Mine']);
    await schemes.choose(id);
    await schemes.setAppearance('light');
    await schemes.changeScheme(id, mine('Renamed'));
    assert.deepEqual(await kept(), schemes.view());
    assert.deepEqual(names(await kept()), ['Renamed']);
    assert.equal((await kept()).chosen, id);
    assert.equal((await kept()).appearance, 'light');
    assert.deepEqual(told, [DEFAULT_SCHEME_ID, id, id, id]);
    assert.equal(schemes.scheme(id).name, 'Renamed');
    assert.deepEqual(schemes.inUse(), {
      mode: 'light',
      colours: midnight.light,
    });
    await schemes.remove(id);
    assert.equal((await kept()).chosen, DEFAULT_SCHEME_ID);
    assert.deepEqual(names(await kept()), []);
    assert.throws(() => schemes.scheme(id), /no such/);
    assert.throws(() => schemes.scheme(7), /no such/);
  });

  test('a change the core refuses fails, and nothing changed', async () => {
    const { schemes, kept } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    await assert.rejects(schemes.add(dim()), /need at least 4\.5:1/);
    await assert.rejects(schemes.choose('custom-9'), /no such/);
    await assert.rejects(schemes.remove('midnight'), /can’t be/);
    await assert.rejects(schemes.changeScheme('midnight', mine()), /can’t be/);
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    assert.equal(told, 0);
  });

  test('what isn’t a scheme, an id or an appearance never reaches the core', async () => {
    const { schemes, reach } = await started();
    reach.calls.length = 0;
    await assert.rejects(schemes.setAppearance('sepia'), /Invalid/);
    for (const id of [undefined, 7, '../x', { id: 'midnight' }]) {
      await assert.rejects(schemes.choose(id), /no such/);
      await assert.rejects(schemes.remove(id), /no such/);
      await assert.rejects(schemes.changeScheme(id, mine()), /no such/);
    }
    for (const raw of [undefined, null, 'x', {}, { name: 'x' }]) {
      await assert.rejects(schemes.add(raw));
    }
    assert.deepEqual(reach.calls, []);
  });

  test('only what a scheme holds is passed on', async () => {
    const { schemes, kept } = await started();
    const { id } = await schemes.add({ ...mine(), id: 'midnight', more: 1 });
    assert.deepEqual(schemes.scheme(id), { id, ...mine() });
    assert.equal((await kept()).schemes.length, BUILT_IN_SCHEMES.length + 1);
  });

  test('a change while the core is away fails, and nothing changed', async () => {
    const { schemes, reach, kept } = await started();
    reach.away = true;
    await assert.rejects(schemes.choose('forest'), /isn’t reached/);
    await assert.rejects(schemes.add(mine()), /isn’t reached/);
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    // And the next change is made from where things really are.
    reach.away = false;
    assert.equal((await schemes.choose('forest')).chosen, 'forest');
    assert.equal((await kept()).chosen, 'forest');
  });

  test('an answer that isn’t what was asked for is refused, and not held', async () => {
    const { schemes, reach } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    for (const answer of [null, 'x', { view: {}, id: 'x' }, { chosen: 7 }]) {
      reach.answer = answer;
      await assert.rejects(schemes.choose('forest'), /couldn’t be changed/);
      await assert.rejects(schemes.add(mine()), /couldn’t be changed/);
    }
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    assert.equal(told, 0);
  });

  test('changes asked together are made one after another', async () => {
    const { schemes, kept } = await started();
    const added = await Promise.all([
      schemes.add(mine('One')),
      schemes.add(mine('Two')),
      schemes.add(mine('Three')),
    ]);
    assert.equal(new Set(added.map(({ id }) => id)).size, 3);
    assert.deepEqual(names(schemes.view()), ['One', 'Two', 'Three']);
    assert.deepEqual(names(await kept()), ['One', 'Two', 'Three']);
  });

  test('what the core tells of a change is held, and anything else isn’t', async () => {
    const { schemes, direct, logs } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    const changed = await direct('launcher.schemes.switch', { id: 'forest' });
    schemes.heard(changed);
    assert.equal(schemes.view().chosen, 'forest');
    assert.equal(told, 1);
    schemes.heard({ chosen: 'midnight' });
    assert.equal(schemes.view().chosen, 'forest');
    assert.equal(told, 1);
    assert.match(logs.at(-1)!, /couldn’t be read/);
  });

  test('the list is asked afresh, for changes made elsewhere', async () => {
    const { schemes, direct } = await started();
    await direct('launcher.schemes.switch', { id: 'sand' });
    assert.equal(schemes.view().chosen, DEFAULT_SCHEME_ID);
    assert.equal((await schemes.list()).chosen, 'sand');
    assert.equal(schemes.view().chosen, 'sand');
  });

  test('macOS changing is told unless the launcher is set to Light', async () => {
    const { schemes, system } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    await schemes.setAppearance('light');
    system.dark = true;
    schemes.systemChanged();
    assert.equal(told, 1);
    await schemes.setAppearance('system');
    assert.equal(schemes.mode(), 'dark');
    system.dark = false;
    schemes.systemChanged();
    assert.equal(told, 3);
    assert.deepEqual(schemes.inUse(), { mode: 'light', colours: own.light });
    // Set to Dark, its tint follows macOS.
    await schemes.setAppearance('dark');
    system.dark = true;
    schemes.systemChanged();
    assert.equal(told, 5);
    assert.deepEqual(schemes.inUse(), { mode: 'dark', colours: null });
  });

  test('a launcher set to Dark is dark while macOS is light, its tint stronger', async () => {
    // The launcher's windows are made in this mode, so their glass is dark
    // whatever macOS's appearance is; lighter, though, with light windows
    // behind it, so the tint is made stronger.
    const { schemes, system } = await started();
    system.dark = false;
    await schemes.setAppearance('dark');
    assert.equal(schemes.mode(), 'dark');
    assert.deepEqual(schemes.inUse(), {
      mode: 'dark',
      colours: { ...own.dark, tint: withAlpha(own.dark.tint, LIGHT_DESK_TINT) },
    });
    // With macOS dark, the launcher's own colours, as its CSS has them.
    system.dark = true;
    assert.deepEqual(schemes.inUse(), { mode: 'dark', colours: null });
  });
});

describe('the schemes the app kept itself', () => {
  const keptByApp = (): SchemeState => ({
    chosen: 'custom-b',
    appearance: 'system',
    custom: [
      { id: 'custom-a', ...mine('One') },
      { id: 'custom-b', ...mine('Two') },
    ],
  });

  test('are moved into the core once, the one in use with them, and the file goes', async () => {
    const { file, old } = oldFile(keptByApp());
    const { schemes, kept, logs } = await started({ old });
    const now = await kept();
    assert.deepEqual(names(now), ['One', 'Two']);
    const two = now.schemes.find((one) => one.name === 'Two')!;
    assert.equal(now.chosen, two.id);
    assert.equal(now.appearance, 'system');
    assert.deepEqual(schemes.view(), now);
    assert.ok(!existsSync(file));
    assert.match(logs.at(-1)!, /2 moved/);
    // Started again, nothing more is moved.
    await schemes.refresh();
    assert.deepEqual(await kept(), now);
  });

  test('stay in their file while the core is away, and move once it is back', async () => {
    const { file, old } = oldFile(keptByApp());
    const fresh = freshCore();
    fresh.reach.away = true;
    const logs: string[] = [];
    const schemes = new Schemes({
      call: fresh.call,
      systemDark: () => false,
      old,
      log: (line) => void logs.push(line),
    });
    await schemes.refresh();
    assert.ok(existsSync(file));
    assert.match(logs[0], /couldn’t be moved yet/);
    fresh.reach.away = false;
    await schemes.refresh();
    assert.ok(!existsSync(file));
    assert.deepEqual(names(await fresh.kept()), ['One', 'Two']);
  });

  test('a move cut short is finished later, never adding one twice', async () => {
    const { file, old } = oldFile(keptByApp());
    const fresh = freshCore();
    // The core goes as the second scheme is given to it.
    let saves = 0;
    fresh.reach.refuse = (method) => {
      if (method === 'launcher.schemes.save') saves += 1;
      if (saves === 2) fresh.reach.away = true;
      return false;
    };
    const schemes = new Schemes({
      call: fresh.call,
      systemDark: () => false,
      old,
      log: () => {},
    });
    await schemes.refresh();
    assert.ok(existsSync(file));
    fresh.reach.refuse = null;
    fresh.reach.away = false;
    await schemes.refresh();
    assert.ok(!existsSync(file));
    const now = await fresh.kept();
    assert.deepEqual(names(now), ['One', 'Two']);
    assert.equal(now.chosen, now.schemes.at(-1)!.id);
  });

  test('one the core refuses is left out, and the rest are moved', async () => {
    const { file, old } = oldFile(keptByApp());
    const fresh = freshCore();
    fresh.reach.refuse = (method, params) =>
      method === 'launcher.schemes.save' &&
      (params as { scheme: SchemeBody }).scheme.name === 'Two';
    const logs: string[] = [];
    const schemes = new Schemes({
      call: fresh.call,
      systemDark: () => false,
      old,
      log: (line) => void logs.push(line),
    });
    await schemes.refresh();
    assert.ok(!existsSync(file));
    const now = await fresh.kept();
    assert.deepEqual(names(now), ['One']);
    // The one in use was the one left out: Offlane's own stays in use.
    assert.equal(now.chosen, DEFAULT_SCHEME_ID);
    assert.equal(now.appearance, 'system');
    assert.ok(logs.some((line) => /left out: Refused/.test(line)));
  });

  test('a choice made in the core already is left as it is', async () => {
    const { old } = oldFile(keptByApp());
    const fresh = freshCore();
    await fresh.direct('launcher.schemes.switch', { id: 'forest' });
    const schemes = new Schemes({
      call: fresh.call,
      systemDark: () => false,
      old,
      log: () => {},
    });
    await schemes.refresh();
    const now = await fresh.kept();
    assert.deepEqual(names(now), ['One', 'Two']);
    assert.equal(now.chosen, 'forest');
    assert.equal(now.appearance, 'dark');
  });

  test('a file that can’t be read moves nothing, and goes', async () => {
    const { file, old } = oldFile();
    writeFileSync(file, 'not json');
    const { kept } = await started({ old });
    assert.ok(!existsSync(file));
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });
});

describe('what the pages may ask', () => {
  type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
  const settings = from('app://bundle/main_window/settings/launcher');
  const panel = from('app://bundle/launcher_window/index.html');
  const elsewhere = from('https://example.com/');

  async function registered() {
    // macOS dark, so the launcher is drawn by its own colours.
    const { schemes, kept, direct } = await started({ dark: true });
    const handlers = new Map<string, Handler>();
    const files = new Map<string, string>();
    const screen = {
      save: null as string | null,
      open: null as string | null,
      offered: [] as string[],
      copied: [] as string[],
      told: [] as [string, string, unknown][],
    };
    const stop = registerSchemesIpc({
      ipcMain: {
        handle: (channel: string, fn: Handler) =>
          void handlers.set(channel, fn),
      } as never,
      appOrigin: 'app://bundle/main_window',
      launcherOrigin: 'app://bundle/launcher_window',
      schemes,
      chooseSave: async (name) => {
        screen.offered.push(name);
        return screen.save;
      },
      chooseOpen: async () => screen.open,
      readText: (file, most) => {
        const text = files.get(file);
        if (text === undefined) throw new Error(`ENOENT: ${file}`);
        if (text.length > most) throw new Error('too long');
        return text;
      },
      writeText: (file, text) => void files.set(file, text),
      copy: (text) => void screen.copied.push(text),
      tell: (page, channel, data) =>
        void screen.told.push([page, channel, data]),
    });
    const ask = (channel: string, page: unknown, ...args: unknown[]) =>
      handlers.get(channel)!(page, ...args) as Promise<{
        ok: boolean;
        value?: unknown;
        error?: { message: string };
      }>;
    return { schemes, kept, direct, handlers, files, screen, ask, stop };
  }

  test('every message is registered, and none but these', async () => {
    const { handlers } = await registered();
    assert.deepEqual(
      [...handlers.keys()].sort(),
      Object.values(SCHEMES_IPC)
        .filter(
          (channel) =>
            channel !== SCHEMES_IPC.changed &&
            channel !== SCHEMES_IPC.inUseChanged,
        )
        .sort(),
    );
  });

  test('Settings’ messages answer the main window only', async () => {
    const { ask, kept } = await registered();
    for (const page of [panel, elsewhere]) {
      for (const channel of [
        SCHEMES_IPC.view,
        SCHEMES_IPC.choose,
        SCHEMES_IPC.appearance,
        SCHEMES_IPC.add,
        SCHEMES_IPC.change,
        SCHEMES_IPC.remove,
        SCHEMES_IPC.exportFile,
        SCHEMES_IPC.importFile,
        SCHEMES_IPC.copyLink,
      ]) {
        assert.deepEqual(await ask(channel, page, 'midnight', mine()), {
          ok: false,
          error: { message: 'Forbidden' },
        });
      }
    }
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });

  test('the launcher’s page is told what it is drawn by, and no other page', async () => {
    const { ask } = await registered();
    assert.deepEqual(await ask(SCHEMES_IPC.inUse, panel), {
      ok: true,
      value: { mode: 'dark', colours: null },
    });
    for (const page of [settings, elsewhere]) {
      assert.equal((await ask(SCHEMES_IPC.inUse, page)).ok, false);
    }
  });

  test('Settings lists, adds, changes, chooses and removes, in the core', async () => {
    const { ask, screen, kept, direct } = await registered();
    // The list is asked of the core each time: a change made elsewhere
    // shows.
    await direct('launcher.schemes.save', { scheme: mine('Elsewhere') });
    const listed = await ask(SCHEMES_IPC.view, settings);
    assert.deepEqual(names(listed.value as SchemesView), ['Elsewhere']);
    const added = await ask(SCHEMES_IPC.add, settings, mine());
    const { id } = added.value as { id: string };
    const changed = await ask(
      SCHEMES_IPC.change,
      settings,
      id,
      mine('Renamed'),
    );
    assert.deepEqual(names(changed.value as SchemesView), [
      'Elsewhere',
      'Renamed',
    ]);
    const chosen = await ask(SCHEMES_IPC.choose, settings, id);
    assert.equal((chosen.value as SchemesView).chosen, id);
    const light = await ask(SCHEMES_IPC.appearance, settings, 'light');
    assert.equal((light.value as SchemesView).appearance, 'light');
    assert.deepEqual(await kept(), light.value);
    // Both pages are told of each change, each what it shows.
    assert.equal(screen.told.length, 10);
    assert.deepEqual(screen.told.at(-1), [
      'launcher',
      SCHEMES_IPC.inUseChanged,
      { mode: 'light', colours: midnight.light },
    ]);
    assert.equal(screen.told.at(-2)?.[0], 'main');
    assert.equal(screen.told.at(-2)?.[1], SCHEMES_IPC.changed);
    const removed = await ask(SCHEMES_IPC.remove, settings, id);
    assert.equal((removed.value as SchemesView).chosen, DEFAULT_SCHEME_ID);
  });

  test('what a page gives is refused when it isn’t a readable scheme', async () => {
    const { ask, kept } = await registered();
    for (const raw of [undefined, null, 'x', {}, { name: 'x' }, dim()]) {
      assert.equal((await ask(SCHEMES_IPC.add, settings, raw)).ok, false);
    }
    const refused = await ask(SCHEMES_IPC.add, settings, dim());
    assert.match(refused.error!.message, /need at least 4\.5:1/);
    for (const id of [undefined, 7, 'nope', '../x', { id: 'midnight' }]) {
      assert.equal((await ask(SCHEMES_IPC.choose, settings, id)).ok, false);
      assert.equal((await ask(SCHEMES_IPC.remove, settings, id)).ok, false);
      assert.equal((await ask(SCHEMES_IPC.exportFile, settings, id)).ok, false);
      assert.equal((await ask(SCHEMES_IPC.copyLink, settings, id)).ok, false);
    }
    assert.equal((await ask(SCHEMES_IPC.appearance, settings, 'x')).ok, false);
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });

  test('a scheme goes out to the file the person names', async () => {
    const { ask, files, screen } = await registered();
    // Cancelled: nothing is written.
    assert.deepEqual(await ask(SCHEMES_IPC.exportFile, settings, 'sand'), {
      ok: true,
      value: false,
    });
    assert.equal(files.size, 0);
    screen.save = '/Users/x/Documents/Sand.json';
    assert.deepEqual(await ask(SCHEMES_IPC.exportFile, settings, 'sand'), {
      ok: true,
      value: true,
    });
    assert.deepEqual(screen.offered, ['Sand.json', 'Sand.json']);
    const sand = BUILT_IN_SCHEMES.find((one) => one.id === 'sand')!;
    assert.equal(files.get(screen.save), schemeFileText(sand));
  });

  test('a scheme comes in from a file, read by the core, and isn’t put in use', async () => {
    const { ask, files, screen, schemes, kept } = await registered();
    assert.deepEqual(await ask(SCHEMES_IPC.importFile, settings), {
      ok: true,
      value: null,
    });
    screen.open = '/Users/x/Downloads/mine.json';
    files.set(screen.open, schemeFileText(mine('From a File')));
    const added = await ask(SCHEMES_IPC.importFile, settings);
    const { id } = added.value as { id: string };
    assert.equal(schemes.scheme(id).name, 'From a File');
    assert.deepEqual(names(await kept()), ['From a File']);
    assert.equal((await kept()).chosen, DEFAULT_SCHEME_ID);
  });

  test('a file that is no readable scheme is refused, and its place never said', async () => {
    const { ask, files, screen, kept } = await registered();
    screen.open = '/Users/x/Downloads/secret-place/mine.json';
    const refusals: [string, RegExp][] = [
      ['not json', /isn’t a colour scheme/],
      [JSON.stringify(mine()), /isn’t a colour scheme/],
      [schemeFileText(dim()), /need at least 4\.5:1/],
      ['x'.repeat(64 * 1024), /couldn’t be read/],
    ];
    for (const [text, why] of refusals) {
      files.set(screen.open, text);
      const answer = await ask(SCHEMES_IPC.importFile, settings);
      assert.equal(answer.ok, false);
      assert.match(answer.error!.message, why);
      assert.ok(!answer.error!.message.includes('secret-place'));
    }
    // One that can't be read at all.
    files.clear();
    const missing = await ask(SCHEMES_IPC.importFile, settings);
    assert.match(missing.error!.message, /couldn’t be read/);
    assert.ok(!missing.error!.message.includes('secret-place'));
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });

  test('a scheme’s link is put on the clipboard', async () => {
    const { ask, screen } = await registered();
    await ask(SCHEMES_IPC.copyLink, settings, 'forest');
    assert.equal(screen.copied.length, 1);
    assert.equal(schemeFromLink(screen.copied[0]).name, 'Forest');
  });

  test('once stopped, the pages are told nothing more', async () => {
    const { schemes, screen, stop } = await registered();
    stop();
    await schemes.choose('midnight');
    assert.deepEqual(screen.told, []);
  });
});

describe('a scheme arriving by link', () => {
  async function arriving(yes: boolean) {
    const { schemes, kept, reach } = await started();
    const asked: string[] = [];
    const said: string[] = [];
    const add = (raw: string) =>
      addSchemeFromLink(raw, {
        schemes,
        confirm: async (name) => {
          asked.push(name);
          return yes;
        },
        say: (message) => void said.push(message),
      });
    return { schemes, kept, reach, asked, said, add };
  }

  test('is added by the core once the person says so, and not put in use', async () => {
    const { schemes, kept, asked, said, add } = await arriving(true);
    const id = await add(schemeLink(mine('By Link')));
    assert.ok(id);
    assert.deepEqual(asked, ['By Link']);
    assert.deepEqual(said, []);
    assert.equal(schemes.scheme(id).name, 'By Link');
    assert.deepEqual(names(await kept()), ['By Link']);
    assert.equal((await kept()).chosen, DEFAULT_SCHEME_ID);
  });

  test('is left out when the person says no', async () => {
    const { kept, asked, said, add } = await arriving(false);
    assert.equal(await add(schemeLink(mine())), null);
    assert.deepEqual(asked, ['Mine']);
    assert.deepEqual(said, []);
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });

  test('is refused, without asking, when it holds no readable scheme', async () => {
    const { kept, asked, said, add } = await arriving(true);
    assert.equal(await add('offlane://scheme/bm90IGpzb24'), null);
    assert.equal(await add(schemeLink(dim())), null);
    assert.deepEqual(asked, []);
    assert.equal(said.length, 2);
    assert.match(said[0], /This link isn’t a colour scheme/);
    assert.match(said[1], /need at least 4\.5:1/);
    assert.deepEqual(await kept(), schemesView(DEFAULT_SCHEME_STATE));
  });

  test('says why when it can’t be added', async () => {
    const { reach, said, add } = await arriving(true);
    reach.away = true;
    assert.equal(await add(schemeLink(mine())), null);
    assert.deepEqual(said, ['The core isn’t reached.']);
  });
});
