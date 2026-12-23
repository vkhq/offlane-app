// SPDX-License-Identifier: GPL-3.0-or-later
// Start Over, on every tool there is: whatever the file before was given is
// gone, and the page is as a new tab shows it. A PDF tool has no Start Over;
// closing its files, or putting another in their place, is the same. A tool
// added later is tested here as it is, with nothing to write for it.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import {
  type ToolPageHere,
  answers,
  buttons,
  fire,
  loadFilm,
  menu,
  open,
  page,
  press,
  saved,
  settle,
  toolPages,
} from './toolPages';
import type { Options, Setting } from 'offlane-core/shared/tools';
import { markOf } from 'offlane-core/tools/pdf/sign-pdf/work';
import type { FakeElement } from './fakeEventPage';

/** A file a session keeps, of a kind `tool` takes. */
const names: Record<string, string> = {
  video: 'film.mp4',
  audio: 'song.mp3',
  image: 'photo.png',
  pdf: 'paper.pdf',
  document: 'letter.docx',
  file: 'thing.bin',
};
const fileFor = ({ tool }: ToolPageHere, token = 'first') => {
  const kind = tool.accepts?.[0] ?? 'file';
  const name = tool.extensions?.[0]
    ? `thing.${tool.extensions[0].replace(/^\./, '')}`
    : names[kind];
  return { kind: 'saved-file', token, name, size: 10, type: '' };
};

/** Something an option can be that isn't what it is now. */
function another(setting: Setting, now: unknown): unknown {
  if (setting.kind === 'select') {
    return setting.options.find((option) => option !== now) ?? now;
  }
  if (typeof now === 'boolean') return !now;
  if (typeof now === 'number') return now + 1;
  return `${String(now ?? '')}x`;
}
const changed = (options: Options, now: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(options).map(([key, setting]) => [
      key,
      another(setting, now[key]),
    ]),
  );

const standard = toolPages.filter(({ config }) => config);
const dropped = standard.filter(({ config }) => config?.input.kind === 'drop');
const desks = toolPages.filter(({ tool }) => tool.group === 'pdf');

let tab = 0;
const newTab = () => `tab-${++tab}`;

/** What a new tab of the tool keeps, holding `values`. */
async function fresh(tool: ToolPageHere, values?: Record<string, unknown>) {
  const shown = await open(tool, newTab(), values);
  const kept = shown.kept();
  await shown.close();
  return kept;
}

afterEach(() => {
  menu.choose = () => null;
  saved.length = 0;
  for (const name of Object.keys(answers)) delete answers[name];
});

test('every tool is of a kind tested here', () => {
  assert.ok(toolPages.length > 30);
  const others = toolPages
    .filter((one) => !standard.includes(one) && !desks.includes(one))
    .map(({ tool }) => tool.id);
  // Download Video has a test of its own below. Record Screen keeps
  // nothing: it has no files, no options with the tab, and no Start Over.
  assert.deepEqual(others, ['download-video', 'record-screen']);
});

describe('Start Over leaves the page as a new tab shows it', () => {
  for (const one of dropped) {
    test(one.tool.name, async () => {
      const as = await fresh(one);
      const { options } = one.config!;
      const values = changed(options, as.values as Record<string, unknown>);
      const shown = await open(one, newTab(), {
        items: [fileFor(one)],
        values,
        edited: true,
        attachments: { picked: fileFor(one, 'picked') },
      });
      // Whatever else a tool or its editor keeps, now or later.
      shown.write('something', 'of the file before');
      shown.write('view:something', 'of the file before');
      const [again] = buttons(shown.box, 'Start Over');
      assert.ok(again, 'no Start Over');
      await press(again);
      assert.deepEqual(shown.kept(), as);
      assert.equal(shown.read('view:something'), undefined);
      assert.equal(buttons(shown.box, 'Start Over').length, 0);
      const [browse] = buttons(shown.box, /^Browse/);
      assert.ok(browse, 'no Browse');
      assert.equal(page.activeElement, browse);
      await shown.close();
    });
  }

  test('Record Audio, whose Record takes the focus', async () => {
    const [one] = standard.filter(
      ({ config }) => config?.input.kind === 'record',
    );
    const as = await fresh(one!);
    const shown = await open(one!, newTab(), {
      values: changed(
        one!.config!.options,
        as.values as Record<string, unknown>,
      ),
      // It has run, so there is something to start over from.
      jobs: ['run'],
    });
    await press(buttons(shown.box, 'Start Over')[0]!);
    assert.deepEqual(shown.kept(), as);
    assert.equal(page.activeElement, buttons(shown.box, 'Record')[0]);
    await shown.close();
  });

  test('Download Video, whose link takes the focus', async () => {
    const one = toolPages.find(({ tool }) => tool.id === 'download-video')!;
    const as = await fresh(one);
    const shown = await open(one, newTab(), {
      link: 'https://example.com/film',
      values: { quality: '720p', subtitles: true },
      unticked: [1],
    });
    await press(buttons(shown.box, 'Clear')[0]!);
    assert.deepEqual(shown.kept(), as);
    assert.equal(page.activeElement, shown.box.querySelector('input'));
    await shown.close();
  });
});

/** Values of the same kinds as `kept`, none of them the same. */
function otherwise(kept: Record<string, unknown>) {
  const other = (value: unknown): unknown => {
    if (typeof value === 'boolean') return !value;
    if (typeof value === 'number') return value + 1;
    if (typeof value === 'string') return `${value}2`;
    if (Array.isArray(value)) return value.map(other);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, each]) => [key, other(each)]),
      );
    }
    return value;
  };
  return Object.fromEntries(
    Object.entries(kept)
      .filter(([key]) => !['session', 'opened', 'unsaved'].includes(key))
      .map(([key, value]) => [key, other(value)]),
  );
}

/** Opens a PDF tool with a file and everything else changed. */
async function worked(one: ToolPageHere, as: Record<string, unknown>) {
  const shown = await open(one, newTab(), {
    ...otherwise(as),
    items: [fileFor(one)],
  });
  shown.write('something', 'of the file before');
  shown.write('view:something', 'of the file before');
  return shown;
}

/** Chooses `what` in the menu on a PDF tool's file. */
async function choose(box: FakeElement, what: string) {
  menu.choose = (ids) => ids.find((id) => id.startsWith(what)) ?? null;
  await press(buttons(box, /: File Menu$/)[0]!);
}

describe('a PDF tool with its file closed is as a new tab shows it', () => {
  for (const one of desks) {
    test(one.tool.name, async () => {
      const as = await fresh(one);
      const shown = await worked(one, as);
      await choose(shown.box, 'close');
      assert.deepEqual(shown.kept(), as);
      assert.equal(shown.read('view:something'), undefined);
      const [browse] = buttons(shown.box, /^Browse/);
      assert.ok(browse, 'no Browse');
      assert.equal(page.activeElement, browse);
      await shown.close();
    });
  }
});

/** What is kept, but for the name each session has of its own. */
const unnamed = (kept: Record<string, unknown>) => ({
  ...kept,
  session: Boolean(kept.session),
});

describe('a PDF tool with another file in its place starts from it', () => {
  for (const one of desks) {
    test(one.tool.name, async () => {
      const second = new File(['second'], fileFor(one).name, { type: '' });
      const as = await fresh(one, { items: [second] });
      const shown = await worked(one, await fresh(one));
      await choose(shown.box, 'replace');
      const [picker] = shown.box
        .querySelectorAll('input')
        .filter((input) => input.getAttribute('type') === 'file');
      Object.assign(picker!, { files: [second] });
      await fire(picker!, 'change');
      assert.deepEqual(unnamed(shown.kept()), unnamed(as));
      assert.equal((shown.kept().items as File[])[0], second);
      // The focus isn't lost with the control that had it.
      assert.equal(page.activeElement, buttons(shown.box, /: File Menu$/)[0]);
      await shown.close();
    });
  }
});

test('a PDF moved and chosen again keeps what was placed on it', async () => {
  const one = desks.find(({ tool }) => tool.id === 'sign-pdf')!;
  const opened = {
    state: 'ready',
    info: {
      id: 'pdf',
      name: 'paper.pdf',
      bytes: 10,
      version: 1,
      pages: [{ width: 600, height: 800, turn: 0, label: '1' }],
      limits: { print: true, copy: true, edit: true },
      encrypted: 'no',
    },
  };
  answers.open = async () => opened;
  const tick = { id: 'tick', page: 0, box: [100, 100, 20, 20], kind: 'tick' };
  const shown = await open(one, newTab(), {
    items: [fileFor(one)],
    placed: { mark: markOf('paper.pdf', 10, 1), things: [tick] },
    name: 'signed',
  });
  assert.equal(shown.kept().unsaved, 'paper.pdf');
  const { placed } = shown.kept();
  const again = async (file: File) => {
    await choose(shown.box, 'replace');
    const [picker] = shown.box
      .querySelectorAll('input')
      .filter((input) => input.getAttribute('type') === 'file');
    Object.assign(picker!, { files: [file] });
    await fire(picker!, 'change');
    assert.equal((shown.kept().items as File[])[0], file);
  };
  await again(new File(['0123456789'], 'paper.pdf'));
  assert.deepEqual(shown.kept().placed, placed);
  assert.equal(shown.kept().name, 'signed');
  assert.equal(shown.kept().unsaved, 'paper.pdf');
  // One of the same name that isn't the same file starts over.
  await again(new File(['another'], 'paper.pdf'));
  assert.equal(shown.kept().placed, null);
  assert.equal(shown.kept().name, '');
  await shown.close();
});

/** Opens a tool already given a file, as a drop anywhere on it does. */
const drop = (files: File[]) =>
  fire(page.body, 'drop', {
    dataTransfer: {
      types: ['Files'],
      items: files.map((file) => ({
        kind: 'file',
        getAsFile: () => file,
        webkitGetAsEntry: () => null,
      })),
    },
  });

describe('a second file dropped on a PDF tool that takes one', () => {
  const SEVERAL = [
    'compress-pdf',
    'images-to-pdf',
    'merge-pdfs',
    'organize-pdf',
    'remove-password',
    'remove-pdf-metadata',
  ];
  for (const one of desks) {
    test(one.tool.name, async () => {
      const second = new File(['second'], fileFor(one).name, { type: '' });
      const shown = await worked(one, await fresh(one));
      const before = shown.kept();
      await drop([second]);
      const items = shown.kept().items as unknown[];
      if (before.unsaved) {
        // Work not saved yet is never replaced: the file is offered a tab of
        // its own.
        assert.deepEqual(shown.kept(), before);
      } else if (SEVERAL.includes(one.tool.id)) {
        // Added beside the first, whose work stays.
        assert.equal(items.length, 2);
        assert.equal(shown.kept().something, 'of the file before');
      } else {
        assert.deepEqual(items, [second]);
        assert.deepEqual(shown.kept(), await fresh(one, { items: [second] }));
      }
      await shown.close();
    });
  }

  test('says what it left out once it has started over', async () => {
    const one = desks.find(({ tool }) => tool.id === 'split-pdf')!;
    const shown = await worked(one, await fresh(one));
    await drop([new File(['x'], 'photo.png'), new File(['y'], 'second.pdf')]);
    assert.equal((shown.kept().items as File[])[0]!.name, 'second.pdf');
    assert.match(shown.box.textContent, /photo\.png/);
    await shown.close();
  });
});

describe('the files taken out one by one, and others added', () => {
  // A tool with an editor keeps its one file until Start Over.
  for (const one of dropped.filter(({ config }) => !config?.editor)) {
    test(one.tool.name, async () => {
      const as = await fresh(one);
      const shown = await open(one, newTab(), {
        items: [fileFor(one)],
        values: changed(
          one.config!.options,
          as.values as Record<string, unknown>,
        ),
        edited: true,
        attachments: { picked: fileFor(one, 'picked') },
      });
      const [remove] = buttons(shown.box, /^Remove (?!All)/);
      assert.ok(remove, 'nothing to take the file out with');
      await press(remove);
      const { items, values, attachments, edited } = shown.kept();
      assert.deepEqual(
        { items, values, attachments, edited },
        { items: [], values: as.values, attachments: {}, edited: false },
      );
      await shown.close();
    });
  }
});

test('files put in place of ones already run are fitted as a new tab’s', async () => {
  const one = dropped.find(({ tool }) => tool.id === 'convert-spreadsheet')!;
  const file = () => [new File(['x'], 'sheet.xlsx')];
  const format = (shown: { kept(): Record<string, unknown> }) =>
    (shown.kept().values as Record<string, unknown>).format;
  const as = await open(one, newTab());
  const start = format(as);
  await drop(file());
  const fitted = format(as);
  assert.notEqual(fitted, start);
  await as.close();
  // It has run, and what it ran on is being changed.
  const shown = await open(one, newTab(), {
    items: [fileFor(one)],
    jobs: ['run'],
    changing: true,
  });
  await press(buttons(shown.box, /^Remove (?!All)/)[0]!);
  await drop(file());
  assert.equal(format(shown), fitted);
  await shown.close();
});

describe('a file dropped on a tool whose editor has one', () => {
  for (const one of dropped.filter(({ config }) => config?.editor)) {
    test(`${one.tool.name} keeps the one it has, and its options`, async () => {
      const as = await fresh(one);
      const shown = await open(one, newTab(), { items: [fileFor(one)] });
      const before = shown.kept();
      assert.deepEqual(before.values, as.values);
      await drop([new File(['second'], fileFor(one).name)]);
      assert.deepEqual(shown.kept(), before);
      assert.ok(buttons(shown.box, 'Start a New One with This File')[0]);
      await shown.close();
    });
  }
});

test('a recording left from before is still offered after Start Over', async () => {
  const one = standard.find(({ config }) => config?.input.kind === 'record')!;
  // Main tells of it once, and then has nothing more to tell.
  const told = [{ id: 'left', when: Date.now() }];
  answers.leftover = async () => told.pop() ?? null;
  // It has run, and what it ran on is being changed, so the offer shows.
  const shown = await open(one, newTab(), { jobs: ['run'], changing: true });
  const offers = () => buttons(shown.box, 'Keep').length;
  assert.equal(offers(), 1);
  assert.equal(told.length, 0);
  await press(buttons(shown.box, 'Start Over')[0]!);
  assert.equal(offers(), 1);
  await press(buttons(shown.box, 'Delete')[0]!);
  assert.equal(offers(), 0);
  await shown.close();
});

test('a link found after Clear isn’t given to the page there now', async () => {
  const one = toolPages.find(({ tool }) => tool.id === 'download-video')!;
  let answer = (_: unknown) => {};
  answers.probe = () => new Promise((resolve) => (answer = resolve));
  const as = await fresh(one);
  const shown = await open(one, newTab(), { link: 'https://example.com/a' });
  await fire(shown.box.querySelector('form')!, 'submit');
  await press(buttons(shown.box, 'Clear')[0]!);
  answer({
    ok: true,
    result: { kind: 'video', url: 'https://example.com/a', title: 'A' },
  });
  await settle();
  assert.deepEqual(shown.kept(), as);
  await shown.close();
});

test('a longer film after a short one has a new tab’s part chosen', async () => {
  const one = dropped.find(({ tool }) => tool.id === 'video-to-gif')!;
  const film = (name: string) => [new File([name], name)];
  const part = (shown: { kept(): Record<string, unknown> }) => {
    const { start, end } = shown.kept().values as Record<string, number>;
    return [start, end];
  };
  const shown = await open(one, newTab());
  await drop(film('short.mp4'));
  assert.ok(await loadFilm(shown.box, 1));
  assert.deepEqual(part(shown), [0, 1]);
  await press(buttons(shown.box, 'Start Over')[0]!);
  await drop(film('long.mp4'));
  assert.ok(await loadFilm(shown.box, 8));
  assert.deepEqual(part(shown), [1.5, 6.5]);
  await shown.close();
});

test('what History holds of the file before stays as it was', async () => {
  const one = desks.find(({ tool }) => tool.id === 'pdf-to-images')!;
  const shown = await open(one, newTab(), { items: [fileFor(one)] });
  // A change, so there is a session; it isn't saved yet when the next file
  // comes.
  shown.write('unused', null);
  const pages = shown.box
    .querySelectorAll('button')
    .filter((button) => button.getAttribute('role') === 'radio');
  const other = pages.find(
    (button) => button.getAttribute('aria-checked') === 'false',
  );
  assert.ok(other, 'no other choice');
  await press(other);
  await drop([new File(['second'], 'second.pdf')]);
  await settle();
  assert.equal(saved.length, 1);
  const [{ state }] = saved as [(typeof saved)[number]];
  assert.equal((state.items as { name: string }[])[0]!.name, 'paper.pdf');
  assert.equal(shown.kept().session, null);
  await shown.close();
});
