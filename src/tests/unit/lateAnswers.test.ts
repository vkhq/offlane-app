// SPDX-License-Identifier: GPL-3.0-or-later
// What a page asked for, answered once its tab was left, in the whole
// window with the app's own pages: Download Video's look-up and downloads, a
// tool's run and a PDF tool's.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { readTabValue, writeTabValue } from '../../renderer/tabState';
import { FakeEvent, type FakeElement } from './fakeEventPage';
import { openWindow, rest, withPage } from './tabsShell';
import { answers, buttons, menu, toolPages, view } from './toolPages';

for (const id of ['download-video', 'compress-video', 'pdf-to-images']) {
  withPage(toolPages.find(({ tool }) => tool.id === id)!);
}

type Shell = Awaited<ReturnType<typeof openWindow>>;
let shell: Shell;

/** History, as main keeps it: each session's title and state, by id. */
const kept = new Map<string, { title: string; state: string }>();
const stateOf = (id: string) =>
  JSON.parse(kept.get(id)?.state ?? '{}') as Record<string, unknown>;

/** What was asked of main and not answered yet, oldest first. */
let asked: { name: string; answer: (with_: unknown) => void }[] = [];
const waits = (name: string) => () =>
  new Promise((answer) => asked.push({ name, answer }));
/** Answers what was asked first, or `last`, and lets it land. */
async function answer(name: string, value: unknown, last = false) {
  const found = last
    ? asked.findLast((one) => one.name === name)
    : asked.find((one) => one.name === name);
  assert.ok(found, `nothing asked for ${name}`);
  asked = asked.filter((one) => one !== found);
  found.answer(value);
  await rest();
}

/** Past when a change is saved by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 450));

// A PDF is on disk as it was opened. Not among the answers, as a name that
// starts with "on" is taken for a listener's.
view.pdf = new Proxy(view.pdf as object, {
  get: (target, name) =>
    name === 'onDisk'
      ? async () => 'same'
      : (Reflect.get(target, name) as unknown),
});

const sessions = view.sessions as object;
beforeEach(() => {
  view.sessions = new Proxy(sessions, {
    get: (target, name) => {
      if (name === 'save') {
        return async (session: { id: string; title: string; state: string }) =>
          void kept.set(session.id, session);
      }
      if (name === 'get') return async (id: string) => kept.get(id) ?? null;
      return Reflect.get(target, name) as unknown;
    },
  });
  answers.probe = waits('probe');
  answers.enqueue = waits('enqueue');
  answers.run = waits('run');
  answers.open = async () => ({ state: 'ready', info: pdf });
});
afterEach(async () => {
  await shell.close();
  kept.clear();
  asked = [];
  for (const name of Object.keys(answers)) delete answers[name];
});

const pdf = {
  id: 'pdf',
  name: 'paper.pdf',
  bytes: 10,
  version: 1,
  pages: [{ width: 600, height: 800, turn: 0, label: '1' }],
  limits: { print: true, copy: true, edit: true },
  encrypted: 'no',
};
const file = (name: string) => ({
  kind: 'saved-file',
  token: 'first',
  name,
  size: 10,
  type: '',
});
const video = (title: string) => ({
  ok: true,
  result: {
    kind: 'video',
    id: title,
    title,
    url: `https://example.com/${title}`,
    probeToken: 'token',
    thumbnail: null,
    thumbnailImage: null,
    duration: 10,
    isLive: false,
    aspectRatio: 1.5,
    extractor: 'example',
    uploader: null,
    uploadedAt: null,
    formats: [],
    availableHeights: [720],
    subtitleLanguages: [],
  },
});
const runOf = (toolId: string, input: string) => [
  {
    id: 'the-run',
    toolId,
    input,
    status: 'running',
    progress: 10,
    outputs: [],
    createdAt: 1,
  },
];

/** Opens Trim and the tool, on `values`, with the tool's tab in front. */
async function opened(tool: string, values: Record<string, unknown>) {
  shell = await openWindow(
    [
      { id: 'other', entries: ['/trim'] },
      { id: 'tab', entries: [`/${tool}`] },
    ],
    'other',
  );
  for (const [key, value] of Object.entries(values)) {
    writeTabValue('tab', `/${tool}`, key, value);
  }
  shell.select('tab');
  await rest();
}

/** Goes to the tab `id`. */
async function go(id: string) {
  shell.select(id);
  await rest();
}
/** Chooses `what` in a tab's menu. */
async function choose(id: string, what: string) {
  menu.choose = () => what;
  shell.menuOf(id);
  await rest();
  menu.choose = () => null;
}
async function pressed(what: string | RegExp) {
  const [button] = buttons(shell.box, what);
  assert.ok(button, `no ${String(what)}`);
  await shell.press(button);
}
async function typed(field: FakeElement, text: string) {
  Object.assign(field, { value: text });
  field.dispatch(new FakeEvent('input', field, null));
  await rest();
}

/** Presses Return in the link's field. */
async function submitted() {
  const form = shell.box.querySelector('form')!;
  form.dispatch(new FakeEvent('submit', form, null));
  await rest();
}

/** Every session the tabs name is in History. */
const allKept = () => {
  for (const [tab] of Object.values(shell.tabs())) {
    const id = tab!.split('session_id=')[1];
    if (id) assert.ok(kept.has(id), 'the address names no entry');
  }
};
const holds = (path: string, key: string) => readTabValue('tab', path, key);

/** What is asked, and how each shows on the page, in the tab and in
 *  History. */
const kinds = [
  {
    name: 'Download Video’s look-up',
    path: '/download-video',
    ask: () =>
      opened('download-video', { link: 'https://example.com/v', start: true }),
    asked: 'probe',
    answer: video('Found film'),
    came: () =>
      (holds('/download-video', 'found') as { title?: string })?.title ===
      'Found film',
    under: /Looking up…/,
    shows: /Found film/,
    over: 'Clear',
    /** History has it only once it is found. */
    entries: 0,
    has: (state: Record<string, unknown>) =>
      (state.found as { title?: string })?.title === 'Found film',
  },
  {
    name: 'a tool’s run',
    path: '/compress-video',
    ask: async () => {
      await opened('compress-video', { items: [file('film.mp4')] });
      await shell.press(shell.box.querySelector('[data-run-button]')!);
    },
    asked: 'run',
    answer: runOf('compress-video', 'film.mp4'),
    came: () =>
      (holds('/compress-video', 'jobs') as string[])?.includes('the-run') ??
      false,
    under: /film\.mp4/,
    shows: /film\.mp4/,
    over: 'Start Over',
    entries: 1,
    has: (state: Record<string, unknown>) =>
      (state.jobs as string[]).includes('the-run'),
  },
  {
    name: 'a PDF tool’s run',
    path: '/pdf-to-images',
    ask: async () => {
      await opened('pdf-to-images', { items: [file('paper.pdf')] });
      await pressed(/^Export/);
    },
    asked: 'run',
    answer: runOf('pdf-to-images', 'paper.pdf'),
    came: () =>
      (holds('/pdf-to-images', 'jobs') as string[])?.includes('the-run') ??
      false,
    under: /paper\.pdf/,
    shows: /paper\.pdf/,
    over: null,
    entries: 1,
    has: (state: Record<string, unknown>) =>
      (state.jobs as string[]).includes('the-run'),
  },
];

for (const kind of kinds) {
  describe(kind.name, () => {
    /** It came: held, shown and in History, once. */
    const arrived = async () => {
      assert.ok(kind.came());
      await go('tab');
      assert.match(shell.box.textContent, kind.shows);
      await settled();
      assert.equal(kept.size, 1);
      assert.ok(kind.has(stateOf([...kept.keys()][0]!)));
      allKept();
    };

    test('answered with its tab never left', async () => {
      await kind.ask();
      await answer(kind.asked, kind.answer);
      await arrived();
    });

    test('answered once its tab was left', async () => {
      await kind.ask();
      await go('other');
      await answer(kind.asked, kind.answer);
      assert.equal(shell.active(), 'other');
      await settled();
      assert.equal(kept.size, 1);
      allKept();
      await arrived();
    });

    test('answered once its tab was left and come back to', async () => {
      await kind.ask();
      await go('other');
      await go('tab');
      // What is under way shows, and can't be asked for twice.
      assert.match(shell.box.textContent, kind.under);
      assert.equal(asked.filter(({ name }) => name === kind.asked).length, 1);
      await answer(kind.asked, kind.answer);
      assert.match(shell.box.textContent, kind.shows);
      await arrived();
    });

    test('answered once its tab was closed', async () => {
      await kind.ask();
      await go('other');
      await choose('tab', 'close');
      await answer(kind.asked, kind.answer);
      await settled();
      assert.deepEqual(Object.keys(shell.tabs()), ['other']);
      assert.equal(kind.came(), false);
      assert.equal(kept.size, kind.entries);
    });

    for (const shown of [true, false]) {
      test(`answered once its tab was reloaded, ${shown ? 'shown' : 'left'}`, async () => {
        await kind.ask();
        if (!shown) await go('other');
        await choose('tab', 'reload');
        await answer(kind.asked, kind.answer);
        await go('tab');
        await settled();
        assert.equal(kind.came(), false);
        assert.equal(kept.size, kind.entries);
        allKept();
      });
    }

    test('answered once its page started over', async () => {
      await kind.ask();
      await go('other');
      await go('tab');
      if (kind.over) await pressed(kind.over);
      else {
        menu.choose = (ids) => ids.find((id) => id.startsWith('close')) ?? null;
        await pressed(/: File Menu$/);
        menu.choose = () => null;
      }
      await answer(kind.asked, kind.answer);
      await settled();
      assert.equal(kind.came(), false);
      assert.doesNotMatch(shell.box.textContent, kind.shows);
      assert.equal(holds(kind.path, 'session') ?? null, null);
      // The run was made, so the entry it was made from says so.
      assert.equal(kept.size, kind.entries);
      for (const id of kept.keys()) assert.ok(kind.has(stateOf(id)));
    });
  });
}

for (const kind of kinds) {
  test(`${kind.name}, answered on another page of its tab, is there on going back`, async () => {
    await kind.ask();
    shell.link('/crop');
    await rest();
    await answer(kind.asked, kind.answer);
    await settled();
    assert.equal(kept.size, 1);
    allKept();
    shell.key('BracketLeft');
    await rest();
    assert.ok(kind.came());
    assert.match(shell.box.textContent, kind.shows);
  });
}

test('two tabs of one tool each get their own run', async () => {
  const path = '/compress-video';
  shell = await openWindow([
    { id: 'one', entries: [path] },
    { id: 'two', entries: [path] },
  ]);
  for (const id of ['two', 'one']) {
    writeTabValue(id, path, 'items', [file(`${id}.mp4`)]);
    await go(id);
    await shell.press(shell.box.querySelector('[data-run-button]')!);
  }
  const [run] = runOf('compress-video', 'film.mp4');
  await answer('run', [{ ...run, id: 'run-two' }]);
  assert.deepEqual(readTabValue('one', path, 'jobs'), []);
  await answer('run', [{ ...run, id: 'run-one' }]);
  await settled();
  for (const id of ['one', 'two']) {
    assert.deepEqual(readTabValue(id, path, 'jobs'), [`run-${id}`]);
    const [entry] = [...kept].filter(([, { title }]) => title === `${id}.mp4`);
    assert.deepEqual(stateOf(entry![0]).jobs, [`run-${id}`]);
  }
});

describe('an older answer on Download Video', () => {
  const link = () => shell.box.querySelector('input')!;

  test('never takes the place of a newer link', async () => {
    await kinds[0]!.ask();
    await go('other');
    await go('tab');
    await typed(link(), 'https://example.com/newer');
    assert.doesNotMatch(shell.box.textContent, /Looking up…/);
    await submitted();
    await answer('probe', video('Older film'));
    assert.equal(holds('/download-video', 'found'), null);
    assert.equal(holds('/download-video', 'link'), 'https://example.com/newer');
    assert.match(shell.box.textContent, /Looking up…/);
    await answer('probe', video('Newer film'));
    await settled();
    assert.match(shell.box.textContent, /Newer film/);
    assert.deepEqual(
      [...kept.values()].map(({ title }) => title),
      ['Newer film'],
    );
    allKept();
  });

  test('nor does one that comes after the newer', async () => {
    await kinds[0]!.ask();
    await typed(link(), 'https://example.com/newer');
    await submitted();
    await answer('probe', video('Newer film'), true);
    await answer('probe', video('Older film'));
    await settled();
    assert.match(shell.box.textContent, /Newer film/);
    assert.equal(kept.size, 1);
  });

  test('downloads started for it are in its entry, not the new link’s', async () => {
    await kinds[0]!.ask();
    await answer('probe', video('Older film'));
    await pressed('Download');
    await typed(link(), 'https://example.com/newer');
    await answer('enqueue', [
      { id: 'the-run', url: 'x', status: 'queued', createdAt: 1 },
    ]);
    await settled();
    assert.deepEqual(holds('/download-video', 'jobs'), []);
    assert.equal(holds('/download-video', 'found'), null);
    assert.equal(kept.size, 1);
    const [id] = kept.keys();
    assert.equal(kept.get(id!)!.title, 'Older film');
    assert.deepEqual(stateOf(id!).jobs, ['the-run']);
  });

  test('downloads answered once the tab was left are its own', async () => {
    await kinds[0]!.ask();
    await answer('probe', video('Found film'));
    await pressed('Download');
    await go('other');
    await answer('enqueue', [
      { id: 'the-run', url: 'x', status: 'queued', createdAt: 1 },
    ]);
    await settled();
    assert.deepEqual(holds('/download-video', 'jobs'), ['the-run']);
    const [id] = kept.keys();
    assert.deepEqual(stateOf(id!).jobs, ['the-run']);
  });

  test('downloads of a video found once its page had left the tab are in History', async () => {
    shell = await openWindow(
      [
        { id: 'other', entries: ['/trim'] },
        { id: 'tab', entries: ['/trim', '/download-video'], index: 1 },
      ],
      'other',
    );
    writeTabValue('tab', '/download-video', 'link', 'https://example.com/v');
    writeTabValue('tab', '/download-video', 'start', true);
    await go('tab');
    // Back, and on to another tool: the look-up's page is in no history.
    shell.key('BracketLeft');
    await rest();
    shell.link('/crop');
    await rest();
    await answer('probe', video('Found film'));
    await settled();
    assert.equal(kept.size, 0);
    shell.link('/download-video');
    await rest();
    await pressed('Download');
    await answer('enqueue', [
      { id: 'the-run', url: 'x', status: 'queued', createdAt: 1 },
    ]);
    await settled();
    assert.equal(kept.size, 1);
    const [id] = kept.keys();
    assert.deepEqual(stateOf(id!).jobs, ['the-run']);
    assert.match(shell.tabs().tab!.at(-1)!, new RegExp(`session_id=${id}`));
  });

  test('an entry removed from History meanwhile stays removed', async () => {
    await kinds[1]!.ask();
    await settled();
    await pressed('Start Over');
    kept.clear();
    await answer('run', kinds[1]!.answer);
    await settled();
    assert.equal(kept.size, 0);
  });
});

describe('a tool’s session', () => {
  const run = kinds[1]!;
  const items = () => holds(run.path, 'items') as { name: string }[];

  test('removed from History while its tab isn’t showing stays removed', async () => {
    await run.ask();
    await settled();
    assert.equal(kept.size, 1);
    await go('other');
    kept.clear();
    await answer('run', run.answer);
    await settled();
    assert.ok(run.came());
    assert.equal(kept.size, 0);
  });

  test('saved for the first time while its tab isn’t showing is kept', async () => {
    await run.ask();
    await go('other');
    await settled();
    assert.equal(kept.size, 1);
    allKept();
  });

  test('another file chosen meanwhile waits for its own run', async () => {
    await run.ask();
    writeTabValue('tab', run.path, 'items', [file('other.mp4')]);
    await rest();
    await answer('run', run.answer);
    assert.ok(run.came());
    assert.equal(items()[0]!.name, 'other.mp4');
    // Not shown as what the run was made of: it can be run itself.
    assert.equal(holds(run.path, 'changing'), true);
    assert.ok(shell.box.querySelector('[data-run-button]'));
    await settled();
    assert.equal(kept.size, 1);
    allKept();
  });

  test('is in no address once nothing is left of it to save', async () => {
    await run.ask();
    writeTabValue('tab', run.path, 'items', []);
    await rest();
    await settled();
    await rest();
    assert.equal(kept.size, 0);
    assert.equal(holds(run.path, 'session'), null);
    assert.doesNotMatch(shell.tabs().tab![0]!, /session_id/);
  });

  test('main is told it is being saved until it is', async () => {
    const said: boolean[] = [];
    const app = view.app;
    view.app = new Proxy(app as object, {
      get: (target, name) =>
        name === 'setSaving'
          ? (saving: boolean) => void said.push(saving)
          : (Reflect.get(target, name) as unknown),
    });
    await run.ask();
    await settled();
    await pressed('Start Over');
    said.length = 0;
    await answer('run', run.answer);
    await settled();
    view.app = app;
    assert.deepEqual(said, [true, false]);
  });
});

test('a tab is named after the link typed in it, and not once it is cleared', async () => {
  await opened('download-video', {});
  const field = () => shell.box.querySelector('input')!;
  await typed(field(), 'https://example.com/first');
  await new Promise((resolve) => setTimeout(resolve, 10));
  await rest();
  assert.match(shell.box.textContent, /example\.com\/first · Download/);
  await typed(field(), '');
  await new Promise((resolve) => setTimeout(resolve, 10));
  await rest();
  assert.doesNotMatch(shell.box.textContent, /example\.com\/first · Download/);
});
