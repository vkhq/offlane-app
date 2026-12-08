// The colour schemes in main: where they are kept, the one owner of them,
// what each page may ask, and a scheme arriving by link.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  fileSchemeStore,
  readTextUpTo,
  Schemes,
  SCHEMES_FILE,
  type SchemeStore,
} from '../../../main/launcher/schemes';
import {
  addSchemeFromLink,
  registerSchemesIpc,
} from '../../../main/launcher/screen/schemesIpc';
import {
  type SchemeBody,
  schemeFileText,
  schemeFromLink,
  schemeLink,
} from '../../../shared/launcher/scheme';
import {
  BUILT_IN_SCHEMES,
  DEFAULT_SCHEME_ID,
} from '../../../shared/launcher/schemeBuiltIns';
import {
  DEFAULT_SCHEME_STATE,
  SCHEMES_IPC,
  type SchemeState,
  schemesView,
  type SchemesView,
} from '../../../shared/launcher/schemeList';

// macOS reaches its temporary folder through a link.
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'schemes-')));
after(() => rmSync(dir, { recursive: true, force: true }));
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

/** A store in memory, which can be made to fail. */
function memoryStore(kept: unknown = null) {
  const store = {
    kept,
    saves: 0,
    failing: false,
    load: async () => store.kept,
    save: async (state: SchemeState) => {
      if (store.failing) throw new Error('The disk is full.');
      store.saves += 1;
      store.kept = JSON.parse(JSON.stringify(state));
    },
  };
  return store satisfies SchemeStore;
}

/** The schemes over a store in memory, with ids that count up. */
async function started(kept: unknown = null, dark = false) {
  const store = memoryStore(kept);
  const system = { dark };
  let ids = 0;
  const schemes = new Schemes({
    store,
    systemDark: () => system.dark,
    newId: () => `custom-${(ids += 1)}`,
  });
  await schemes.start();
  return { schemes, store, system };
}

describe('the file the schemes are kept in', () => {
  test('keeps a state, readable by the person alone, and gives it back', async () => {
    const file = path.join(folder(), SCHEMES_FILE);
    const store = fileSchemeStore(file);
    assert.equal(await store.load(), null);
    const state: SchemeState = {
      chosen: 'custom-1',
      appearance: 'system',
      custom: [{ id: 'custom-1', ...mine() }],
    };
    await store.save(state);
    assert.deepEqual(await store.load(), state);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    // Nothing is left beside it.
    assert.deepEqual(readdirSync(path.dirname(file)), [SCHEMES_FILE]);
    await store.save(DEFAULT_SCHEME_STATE);
    assert.deepEqual(await store.load(), DEFAULT_SCHEME_STATE);
  });

  test('reads nothing from a file that is damaged, too long or a link', async () => {
    const at = folder();
    const file = path.join(at, SCHEMES_FILE);
    writeFileSync(file, '{"chosen": ');
    assert.equal(await fileSchemeStore(file).load(), null);
    writeFileSync(file, `"${'x'.repeat(600 * 1024)}"`);
    assert.equal(await fileSchemeStore(file).load(), null);
    const real = path.join(at, 'elsewhere.json');
    writeFileSync(real, JSON.stringify(DEFAULT_SCHEME_STATE));
    const link = path.join(at, 'link.json');
    symlinkSync(real, link);
    assert.equal(await fileSchemeStore(link).load(), null);
  });

  test('a save that can’t be made rejects', async () => {
    const store = fileSchemeStore(path.join(folder(), 'gone', SCHEMES_FILE));
    await assert.rejects(store.save(DEFAULT_SCHEME_STATE));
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

describe('the schemes’ one owner', () => {
  test('starts from what was kept, however it was kept', async () => {
    const { schemes } = await started({
      chosen: 'custom-7',
      appearance: 'light',
      custom: [{ id: 'custom-7', ...mine() }, { id: 'bad' }],
    });
    const view = schemes.view();
    assert.equal(view.chosen, 'custom-7');
    assert.equal(view.appearance, 'light');
    assert.equal(view.schemes.length, BUILT_IN_SCHEMES.length + 1);
    assert.deepEqual(schemes.inUse(), {
      mode: 'light',
      colours: midnight.light,
    });
  });

  test('starts as a new install does when nothing can be read', async () => {
    const failing: SchemeStore = {
      load: async () => {
        throw new Error('unreadable');
      },
      save: async () => undefined,
    };
    const schemes = new Schemes({ store: failing, systemDark: () => true });
    await schemes.start();
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    assert.deepEqual(schemes.inUse(), { mode: 'dark', colours: null });
  });

  test('each change is kept, then seen, then told', async () => {
    const { schemes, store } = await started();
    const told: string[] = [];
    schemes.onChange(() => told.push(schemes.view().chosen));
    const { id, view } = await schemes.add(mine());
    assert.equal(id, 'custom-1');
    assert.equal(view.schemes.at(-1)?.name, 'Mine');
    await schemes.choose(id);
    await schemes.setAppearance('light');
    await schemes.changeScheme(id, mine('Renamed'));
    assert.deepEqual(store.kept, {
      chosen: 'custom-1',
      appearance: 'light',
      custom: [{ id: 'custom-1', ...mine('Renamed') }],
    });
    assert.deepEqual(told, [
      DEFAULT_SCHEME_ID,
      'custom-1',
      'custom-1',
      'custom-1',
    ]);
    assert.equal(schemes.scheme(id).name, 'Renamed');
    await schemes.remove(id);
    assert.deepEqual(store.kept, {
      ...DEFAULT_SCHEME_STATE,
      appearance: 'light',
    });
    assert.throws(() => schemes.scheme(id), /no such/);
    assert.throws(() => schemes.scheme(7), /no such/);
  });

  test('a change that can’t be kept fails, and nothing changed', async () => {
    const { schemes, store } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    store.failing = true;
    await assert.rejects(schemes.choose('midnight'), /disk is full/);
    await assert.rejects(schemes.add(mine()), /disk is full/);
    assert.deepEqual(schemes.view(), schemesView(DEFAULT_SCHEME_STATE));
    assert.equal(told, 0);
    // And the next change is made from where things really are.
    store.failing = false;
    assert.equal((await schemes.choose('forest')).chosen, 'forest');
  });

  test('a change that is refused is never kept', async () => {
    const { schemes, store } = await started();
    await assert.rejects(schemes.add(dim()), /need at least 4\.5:1/);
    await assert.rejects(schemes.choose('custom-9'), /no such/);
    await assert.rejects(schemes.remove('midnight'), /can’t be removed/);
    await assert.rejects(schemes.setAppearance('sepia'), /Invalid/);
    assert.equal(store.saves, 0);
  });

  test('changes asked together are made one after another', async () => {
    const { schemes } = await started();
    const added = await Promise.all([
      schemes.add(mine('One')),
      schemes.add(mine('Two')),
      schemes.add(mine('Three')),
    ]);
    assert.deepEqual(
      added.map(({ id }) => id),
      ['custom-1', 'custom-2', 'custom-3'],
    );
    assert.deepEqual(
      schemes
        .view()
        .schemes.filter((one) => !one.builtIn)
        .map((one) => one.name),
      ['One', 'Two', 'Three'],
    );
  });

  test('macOS changing is told only while the launcher follows it', async () => {
    const { schemes, system } = await started();
    let told = 0;
    schemes.onChange(() => (told += 1));
    system.dark = true;
    schemes.systemChanged();
    assert.equal(told, 0);
    await schemes.setAppearance('system');
    assert.equal(schemes.mode(), 'dark');
    system.dark = false;
    schemes.systemChanged();
    assert.equal(told, 2);
    assert.deepEqual(schemes.inUse(), { mode: 'light', colours: own.light });
  });
});

describe('what the pages may ask', () => {
  type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
  const from = (url: string) => ({ senderFrame: { url }, sender: { id: 1 } });
  const settings = from('app://bundle/main_window/settings/launcher');
  const panel = from('app://bundle/launcher_window/index.html');
  const elsewhere = from('https://example.com/');

  async function registered() {
    const { schemes, store } = await started();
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
    return { schemes, store, handlers, files, screen, ask, stop };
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
    const { ask, store } = await registered();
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
    assert.equal(store.saves, 0);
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

  test('Settings lists, adds, changes, chooses and removes', async () => {
    const { ask, screen } = await registered();
    const listed = await ask(SCHEMES_IPC.view, settings);
    assert.equal(
      (listed.value as SchemesView).schemes.length,
      BUILT_IN_SCHEMES.length,
    );
    const added = await ask(SCHEMES_IPC.add, settings, mine());
    assert.equal((added.value as { id: string }).id, 'custom-1');
    const changed = await ask(
      SCHEMES_IPC.change,
      settings,
      'custom-1',
      mine('Renamed'),
    );
    assert.equal(
      (changed.value as SchemesView).schemes.at(-1)?.name,
      'Renamed',
    );
    const chosen = await ask(SCHEMES_IPC.choose, settings, 'custom-1');
    assert.equal((chosen.value as SchemesView).chosen, 'custom-1');
    const light = await ask(SCHEMES_IPC.appearance, settings, 'light');
    assert.equal((light.value as SchemesView).appearance, 'light');
    // Both pages are told of each change, each what it shows.
    assert.equal(screen.told.length, 8);
    assert.deepEqual(screen.told.at(-1), [
      'launcher',
      SCHEMES_IPC.inUseChanged,
      { mode: 'light', colours: midnight.light },
    ]);
    assert.equal(screen.told.at(-2)?.[0], 'main');
    assert.equal(screen.told.at(-2)?.[1], SCHEMES_IPC.changed);
    const removed = await ask(SCHEMES_IPC.remove, settings, 'custom-1');
    assert.equal((removed.value as SchemesView).chosen, DEFAULT_SCHEME_ID);
  });

  test('what a page gives is refused when it isn’t a readable scheme', async () => {
    const { ask, store } = await registered();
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
    assert.equal(store.saves, 0);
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

  test('a scheme comes in from a file, checked whole, and isn’t put in use', async () => {
    const { ask, files, screen, schemes } = await registered();
    assert.deepEqual(await ask(SCHEMES_IPC.importFile, settings), {
      ok: true,
      value: null,
    });
    screen.open = '/Users/x/Downloads/mine.json';
    files.set(screen.open, schemeFileText(mine('From a File')));
    const added = await ask(SCHEMES_IPC.importFile, settings);
    assert.equal((added.value as { id: string }).id, 'custom-1');
    assert.equal(schemes.scheme('custom-1').name, 'From a File');
    assert.equal(schemes.view().chosen, DEFAULT_SCHEME_ID);
  });

  test('a file that is no readable scheme is refused, and its place never said', async () => {
    const { ask, files, screen, store } = await registered();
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
    assert.equal(store.saves, 0);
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
    const { schemes, store } = await started();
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
    return { schemes, store, asked, said, add };
  }

  test('is added once the person says so, and not put in use', async () => {
    const { schemes, asked, said, add } = await arriving(true);
    assert.equal(await add(schemeLink(mine('By Link'))), 'custom-1');
    assert.deepEqual(asked, ['By Link']);
    assert.deepEqual(said, []);
    assert.equal(schemes.scheme('custom-1').name, 'By Link');
    assert.equal(schemes.view().chosen, DEFAULT_SCHEME_ID);
  });

  test('is left out when the person says no', async () => {
    const { store, asked, said, add } = await arriving(false);
    assert.equal(await add(schemeLink(mine())), null);
    assert.deepEqual(asked, ['Mine']);
    assert.deepEqual(said, []);
    assert.equal(store.saves, 0);
  });

  test('is refused, without asking, when it holds no readable scheme', async () => {
    const { store, asked, said, add } = await arriving(true);
    assert.equal(await add('offlane://scheme/bm90IGpzb24'), null);
    assert.equal(await add(schemeLink(dim())), null);
    assert.deepEqual(asked, []);
    assert.equal(said.length, 2);
    assert.match(said[0], /This link isn’t a colour scheme/);
    assert.match(said[1], /need at least 4\.5:1/);
    assert.equal(store.saves, 0);
  });

  test('says why when it can’t be kept', async () => {
    const { store, said, add } = await arriving(true);
    store.failing = true;
    assert.equal(await add(schemeLink(mine())), null);
    assert.deepEqual(said, ['The disk is full.']);
  });
});
