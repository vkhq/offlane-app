import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effects } from '../../../main/launcher/service/effects';
import {
  createExecutor,
  type ExecutorDeps,
} from '../../../main/launcher/screen/executor';
import type { Effect } from 'offlane-core/shared/launcher/effects';
import { LAUNCHER_IPC } from 'offlane-core/shared/launcher/types';

/** Effects, and the lists they were carried out in. */
function recording(fail?: (effect: Effect) => boolean) {
  const batches: Effect[][] = [];
  const effects = new Effects(
    async (list) => {
      batches.push([...list]);
      if (list.some((effect) => fail?.(effect))) throw new Error('Failed');
      return !list.some((effect) => effect.kind === 'paste');
    },
    () => {},
  );
  return { batches, effects };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('effects a call of the service lists', () => {
  test('come back with its answer, in order, none carried out', async () => {
    const { batches, effects } = recording();
    const acted = await effects.collect(async () => {
      effects.add({ kind: 'copy', text: 'a' });
      await tick();
      effects.add({ kind: 'hide' });
      return 7;
    });
    assert.equal(acted.value, 7);
    assert.deepEqual(acted.effects, [
      { kind: 'copy', text: 'a' },
      { kind: 'hide' },
    ]);
    assert.deepEqual(batches, []);
  });

  test('what the call waits on is carried out with all before it', async () => {
    const { batches, effects } = recording();
    const acted = await effects.collect(async () => {
      effects.add({ kind: 'copy', text: 'a' });
      await effects.now({ kind: 'hide' });
      effects.add({ kind: 'open', url: 'https://example.com/' });
    });
    assert.deepEqual(batches, [
      [{ kind: 'copy', text: 'a' }, { kind: 'hide' }],
    ]);
    assert.deepEqual(acted.effects, [
      { kind: 'open', url: 'https://example.com/' },
    ]);
  });

  test('now answers what the screen said: a paste that wasn’t made', async () => {
    const { effects } = recording();
    const acted = await effects.collect(() =>
      effects.now({ kind: 'paste', content: { text: 'x' } }),
    );
    assert.equal(acted.value, false);
  });

  test('two calls under way at once never mix theirs', async () => {
    const { effects } = recording();
    const one = effects.collect(async () => {
      effects.add({ kind: 'toast', text: 'one' });
      await tick();
      effects.add({ kind: 'toast', text: 'one again' });
    });
    const two = effects.collect(async () => {
      await tick();
      effects.add({ kind: 'toast', text: 'two' });
    });
    const [first, second] = await Promise.all([one, two]);
    assert.deepEqual(first.effects, [
      { kind: 'toast', text: 'one' },
      { kind: 'toast', text: 'one again' },
    ]);
    assert.deepEqual(second.effects, [{ kind: 'toast', text: 'two' }]);
  });

  test('outside a call (a timer, a run ending) they are carried out at once', async () => {
    const { batches, effects } = recording();
    effects.add({ kind: 'beep' }, { kind: 'menuBarNote', text: 'Time’s up' });
    await tick();
    assert.deepEqual(batches, [
      [{ kind: 'beep' }, { kind: 'menuBarNote', text: 'Time’s up' }],
    ]);
  });

  test('work a call started that ends after it answered is never lost', async () => {
    const { batches, effects } = recording();
    let later: () => void = () => {};
    const acted = await effects.collect(() => {
      // A run started now, whose notification is clicked later.
      later = () => effects.add({ kind: 'show' });
    });
    assert.deepEqual(acted.effects, []);
    later();
    await tick();
    assert.deepEqual(batches, [[{ kind: 'show' }]]);
  });

  test('one that fails outside a call is logged, never thrown', async () => {
    const logged: unknown[] = [];
    const effects = new Effects(
      () => Promise.reject(new Error('No panel')),
      (_message, error) => logged.push(error),
    );
    effects.add({ kind: 'hide' });
    await tick();
    assert.equal(logged.length, 1);
  });

  test('a call that throws lists nothing more after it', async () => {
    const { effects } = recording();
    let late: () => void = () => {};
    await assert.rejects(
      effects.collect(() => {
        late = () => effects.add({ kind: 'hide' });
        throw new Error('Refused');
      }),
      /Refused/,
    );
    // Its list is closed: what comes after is carried out at once.
    late();
  });
});

/** An executor whose screen writes down what it was asked. */
function screen(
  overrides: Partial<ExecutorDeps> = {},
  { visible = false }: { visible?: boolean } = {},
) {
  const done: string[] = [];
  let shows = visible;
  const deps: ExecutorDeps = {
    panel: {
      show: () => {
        shows = true;
        done.push('show');
      },
      hide: async () => {
        shows = false;
        done.push('hide');
      },
      isVisible: () => shows,
      keepOpen: (on) => done.push(`keepOpen ${on}`),
      preview: (file) => done.push(`preview ${file}`),
      dragOut: async (files) => void done.push(`drag ${files.join(',')}`),
    },
    publish: (channel, data) =>
      done.push(`publish ${channel} ${JSON.stringify(data)}`),
    openExternal: async (url) => void done.push(`openExternal ${url}`),
    openPath: async (file) => {
      done.push(`openPath ${file}`);
      return '';
    },
    openIn: async (app, target) => void done.push(`openIn ${app} ${target}`),
    reveal: async (paths) => void done.push(`reveal ${paths.join(',')}`),
    writeText: async (text) => void done.push(`writeText ${text}`),
    writeFiles: async (files) =>
      void done.push(`writeFiles ${files.join(',')}`),
    writeImage: async (png) => void done.push(`writeImage ${png.length}`),
    paste: async (content, back) => {
      done.push(`paste ${JSON.stringify(content)} ${back}`);
      return true;
    },
    openPage: async (request) => void done.push(`openPage ${request.path}`),
    beep: () => done.push('beep'),
    menuBarNote: (text) => done.push(`note ${text}`),
    ...overrides,
  };
  return { done, carryOut: createExecutor(deps) };
}

describe('the screen carrying effects out', () => {
  test('each in order, each once the one before is done', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      { kind: 'copy', text: '/Applications/Mail.app' },
      { kind: 'hide' },
      { kind: 'open', path: '/Applications/Mail.app' },
      { kind: 'reveal', paths: ['/a', '/b'] },
      { kind: 'copy', files: ['/a'] },
      { kind: 'copy', png: new Uint8Array(3) },
      { kind: 'quickLook', path: '/a' },
      { kind: 'dragOut', files: ['/a'] },
      { kind: 'openPage', request: { path: '/history' } },
      { kind: 'beep' },
      { kind: 'menuBarNote', text: 'Time’s up: Tea' },
    ]);
    assert.deepEqual(done, [
      'writeText /Applications/Mail.app',
      'hide',
      'openPath /Applications/Mail.app',
      'reveal /a,/b',
      'writeFiles /a',
      'writeImage 3',
      'preview /a',
      'drag /a',
      'openPage /history',
      'beep',
      'note Time’s up: Tea',
    ]);
  });

  test('a link opens as a link, and in the app named, if one is', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      { kind: 'open', url: 'https://example.com/' },
      { kind: 'open', url: 'https://example.com/', app: '/Applications/X.app' },
      { kind: 'open', path: '/f', app: '/Applications/X.app' },
    ]);
    assert.deepEqual(done, [
      'openExternal https://example.com/',
      'openIn /Applications/X.app https://example.com/',
      'openIn /Applications/X.app /f',
    ]);
  });

  test('a file that can’t be opened fails with why, and stops the rest', async () => {
    const { done, carryOut } = screen({
      openPath: async () => 'No application knows how to open it',
    });
    await assert.rejects(
      carryOut([
        { kind: 'hide' },
        { kind: 'open', path: '/f' },
        { kind: 'copy', text: 'never' },
      ]),
      /No application knows/,
    );
    assert.deepEqual(done, ['hide']);
  });

  test('show only when hidden; a toast only while it shows', async () => {
    const hidden = screen();
    await hidden.carryOut([{ kind: 'toast', text: 'Hi' }, { kind: 'show' }]);
    assert.deepEqual(hidden.done, ['show']);
    const showing = screen({}, { visible: true });
    await showing.carryOut([{ kind: 'show' }, { kind: 'toast', text: 'Hi' }]);
    assert.deepEqual(showing.done, [
      `publish ${LAUNCHER_IPC.context} {"note":"Hi"}`,
    ]);
  });

  test('a view pushed for a hotkey shows the panel first', async () => {
    const { done, carryOut } = screen();
    await carryOut([
      {
        kind: 'pushView',
        viewId: 'v1',
        view: { type: 'detail', title: 'T', markdown: '' },
      },
      { kind: 'keepOpen' },
    ]);
    assert.equal(done[0], 'show');
    assert.match(done[1] ?? '', /^publish launcher:push-view /);
    assert.equal(done[2], 'keepOpen true');
  });

  test('a paste answers whether it was made', async () => {
    const { carryOut } = screen({ paste: async () => false });
    assert.equal(
      await carryOut([
        { kind: 'paste', content: { text: 'x' }, cursorBack: 2 },
      ]),
      false,
    );
    const pasted = screen();
    assert.equal(
      await pasted.carryOut([
        { kind: 'paste', content: { text: 'x' }, cursorBack: 2 },
      ]),
      true,
    );
    assert.deepEqual(pasted.done, ['paste {"text":"x"} 2']);
  });

  test('nothing to do is done', async () => {
    const { done, carryOut } = screen();
    assert.equal(await carryOut([]), true);
    assert.deepEqual(done, []);
  });
});
